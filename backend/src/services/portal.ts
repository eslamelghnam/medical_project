import type { FastifyRequest } from 'fastify'
import type { PoolClient } from 'pg'
import { loadAuthenticatedUser } from '../auth/guards.js'
import { getPortalAccessForUser } from '../auth/service.js'
import type { AuthContext } from '../auth/context.js'
import { withTenantTransaction } from '../db/client.js'
import { AppError } from '../lib/errors.js'
import type { PortalMessageInput } from '../schemas/portal.js'

type Queryable = Pick<PoolClient, 'query'>
type PortalAccess = { patientId: string; tenantId: string; relationshipCode: string }

function fail(status: number, code: string, message: string): never {
  throw new AppError({ status, code, message })
}

function asText(value: unknown): string {
  return value === null || value === undefined ? '' : String(value)
}

function iso(value: unknown): string | null {
  if (value === null || value === undefined) return null
  if (value instanceof Date) return value.toISOString()
  if (typeof value === 'string') return new Date(value).toISOString()
  return null
}

async function portalActor(context: AuthContext, request: FastifyRequest, patientId: string) {
  const auth = await loadAuthenticatedUser(request, context)
  if (auth.session.scope !== 'patient_portal') {
    fail(403, 'PORTAL_SCOPE_FORBIDDEN', 'هذه الواجهة مخصصة بوابة المريض فقط.')
  }
  const records = await getPortalAccessForUser(context, auth.userId)
  const access = records.find((record) => record.patientId === patientId)
  if (!access) fail(404, 'PORTAL_PATIENT_NOT_FOUND', 'سجل المريض غير متاح لحساب البوابة هذا.')
  return { userId: auth.userId, access: access as PortalAccess }
}

async function logPortalRead(
  client: Queryable,
  input: {
    tenantId: string
    userId: string
    patientId: string
    endpoint: string
    purpose: string
    requestId?: string | null
  },
): Promise<void> {
  await client.query(
    `INSERT INTO access_logs (tenant_id, user_id, patient_id, endpoint, purpose_code, request_id, created_at)
     VALUES ($1, $2, $3, $4, $5, $6, now())`,
    [input.tenantId, input.userId, input.patientId, input.endpoint, input.purpose, input.requestId ?? null],
  )
}

export function createPortalService(context: AuthContext) {
  const { pools } = context
  const recordLimit = 50

  async function summary(request: FastifyRequest, patientId: string) {
    const actor = await portalActor(context, request, patientId)
    return withTenantTransaction(pools.tenant, actor.access.tenantId, async (client) => {
      const patient = await client.query<{ fullName: string; mrn: string; registeredAt: Date }>(
        `SELECT full_name AS "fullName", mrn, registered_at AS "registeredAt"
           FROM patients WHERE tenant_id = $1 AND patient_id = $2`,
        [actor.access.tenantId, patientId],
      )
      const visits = await client.query<{ total: number }>(
        `SELECT count(*)::int AS total FROM encounters
          WHERE tenant_id = $1 AND patient_id = $2 AND status = 'signed'`,
        [actor.access.tenantId, patientId],
      )
      await logPortalRead(client, {
        tenantId: actor.access.tenantId,
        userId: actor.userId,
        patientId,
        endpoint: '/portal/patients/:patientId/summary',
        purpose: 'portal_summary',
        requestId: request.requestId,
      })
      const row = patient.rows[0]
      if (!row) fail(404, 'PORTAL_PATIENT_NOT_FOUND', 'سجل المريض غير متاح لحساب البوابة هذا.')
      return {
        patient: {
          patientId,
          fullName: asText(row.fullName),
          mrn: asText(row.mrn),
          registeredAt: iso(row.registeredAt),
        },
        relationshipCode: actor.access.relationshipCode,
        signedVisitCount: visits.rows[0]?.total ?? 0,
      }
    })
  }

  /** Instructions are exposed only when their encounter is signed and the note is current. */
  async function instructions(request: FastifyRequest, patientId: string) {
    const actor = await portalActor(context, request, patientId)
    return withTenantTransaction(pools.tenant, actor.access.tenantId, async (client) => {
      const result = await client.query<{
        noteId: string
        noteType: string
        body: string
        signedAt: Date
        visitAt: Date
      }>(
        `SELECT n.note_id AS "noteId", n.note_type AS "noteType", n.body,
                n.signed_at AS "signedAt", e.started_at AS "visitAt"
           FROM encounter_notes n
           JOIN encounters e ON e.tenant_id = n.tenant_id AND e.encounter_id = n.encounter_id
          WHERE n.tenant_id = $1 AND n.patient_id = $2 AND e.status = 'signed'
            AND n.signed_at IS NOT NULL
            AND n.note_type IN ('plan', 'assessment', 'note', 'correction')
            AND NOT EXISTS (
              SELECT 1 FROM encounter_notes newer
               WHERE newer.tenant_id = n.tenant_id AND newer.supersedes_id = n.note_id
            )
          ORDER BY n.signed_at DESC LIMIT $3`,
        [actor.access.tenantId, patientId, recordLimit],
      )
      await logPortalRead(client, {
        tenantId: actor.access.tenantId,
        userId: actor.userId,
        patientId,
        endpoint: '/portal/patients/:patientId/instructions',
        purpose: 'portal_instructions',
        requestId: request.requestId,
      })
      return {
        items: result.rows.map((row) => ({
          id: asText(row.noteId),
          noteType: asText(row.noteType),
          body: asText(row.body),
          signedAt: iso(row.signedAt),
          visitAt: iso(row.visitAt),
        })),
      }
    })
  }

  async function prescriptions(request: FastifyRequest, patientId: string) {
    const actor = await portalActor(context, request, patientId)
    return withTenantTransaction(pools.tenant, actor.access.tenantId, async (client) => {
      const headers = await client.query<{
        prescriptionId: string
        status: string
        prescribedAt: Date
        signedAt: Date
        notes: string | null
      }>(
        `SELECT prescription_id AS "prescriptionId", status, prescribed_at AS "prescribedAt",
                signed_at AS "signedAt", notes
           FROM prescriptions
          WHERE tenant_id = $1 AND patient_id = $2 AND signed_at IS NOT NULL
            AND status IN ('active', 'completed')
          ORDER BY signed_at DESC LIMIT $3`,
        [actor.access.tenantId, patientId, recordLimit],
      )
      const ids = headers.rows.map((row) => row.prescriptionId)
      const items = ids.length
        ? await client.query<{
            prescriptionId: string
            medicationName: string
            strength: string | null
            dose: string
            routeCode: string
            frequencyCode: string
            durationDays: number | null
            instructions: string | null
          }>(
            `SELECT prescription_id AS "prescriptionId", medication_name AS "medicationName", strength, dose,
                    route_code AS "routeCode", frequency_code AS "frequencyCode",
                    duration_days AS "durationDays", instructions
               FROM prescription_items WHERE tenant_id = $1 AND prescription_id = ANY($2::uuid[])
              ORDER BY created_at`,
            [actor.access.tenantId, ids],
          )
        : { rows: [] }
      const grouped = new Map<string, typeof items.rows>()
      for (const item of items.rows) {
        const list = grouped.get(item.prescriptionId) ?? []
        list.push(item)
        grouped.set(item.prescriptionId, list)
      }
      await logPortalRead(client, {
        tenantId: actor.access.tenantId,
        userId: actor.userId,
        patientId,
        endpoint: '/portal/patients/:patientId/prescriptions',
        purpose: 'portal_prescriptions',
        requestId: request.requestId,
      })
      return {
        items: headers.rows.map((row) => ({
          id: asText(row.prescriptionId),
          status: asText(row.status),
          prescribedAt: iso(row.prescribedAt),
          signedAt: iso(row.signedAt),
          notes: row.notes ?? null,
          items: (grouped.get(row.prescriptionId) ?? []).map((item) => ({
            medicationName: asText(item.medicationName),
            strength: item.strength ?? null,
            dose: asText(item.dose),
            routeCode: asText(item.routeCode),
            frequencyCode: asText(item.frequencyCode),
            durationDays: item.durationDays ?? null,
            instructions: item.instructions ?? null,
          })),
        })),
      }
    })
  }

  /** Only verified laboratory results are visible to the patient portal. */
  async function labs(request: FastifyRequest, patientId: string) {
    const actor = await portalActor(context, request, patientId)
    return withTenantTransaction(pools.tenant, actor.access.tenantId, async (client) => {
      const result = await client.query<{
        resultId: string
        testName: string
        testCode: string | null
        valueText: string
        unit: string | null
        referenceRange: string | null
        flagCode: string
        verifiedAt: Date
      }>(
        `SELECT r.result_id AS "resultId", l.test_name AS "testName", l.test_code AS "testCode",
                r.value_text AS "valueText", r.unit, r.reference_range AS "referenceRange",
                r.flag_code AS "flagCode", r.verified_at AS "verifiedAt"
           FROM lab_results r
           JOIN lab_orders l ON l.tenant_id = r.tenant_id AND l.lab_order_id = r.lab_order_id
          WHERE r.tenant_id = $1 AND r.patient_id = $2 AND r.status = 'verified'
            AND NOT EXISTS (
              SELECT 1 FROM lab_results correction
               WHERE correction.tenant_id = r.tenant_id
                 AND correction.supersedes_id = r.result_id
            )
          ORDER BY r.verified_at DESC LIMIT $3`,
        [actor.access.tenantId, patientId, recordLimit],
      )
      await logPortalRead(client, {
        tenantId: actor.access.tenantId,
        userId: actor.userId,
        patientId,
        endpoint: '/portal/patients/:patientId/labs',
        purpose: 'portal_labs',
        requestId: request.requestId,
      })
      return {
        items: result.rows.map((row) => ({
          id: asText(row.resultId),
          testName: asText(row.testName),
          testCode: row.testCode ?? null,
          valueText: asText(row.valueText),
          unit: row.unit ?? null,
          referenceRange: row.referenceRange ?? null,
          flagCode: asText(row.flagCode),
          verifiedAt: iso(row.verifiedAt),
        })),
      }
    })
  }

  async function messages(request: FastifyRequest, patientId: string) {
    const actor = await portalActor(context, request, patientId)
    return withTenantTransaction(pools.tenant, actor.access.tenantId, async (client) => {
      const result = await client.query<{
        messageId: string
        senderRole: string
        subject: string | null
        body: string
        sentAt: Date
      }>(
        `SELECT message_id AS "messageId", sender_role AS "senderRole", subject, body, sent_at AS "sentAt"
           FROM portal_messages WHERE tenant_id = $1 AND patient_id = $2
          ORDER BY sent_at DESC LIMIT $3`,
        [actor.access.tenantId, patientId, recordLimit],
      )
      await logPortalRead(client, {
        tenantId: actor.access.tenantId,
        userId: actor.userId,
        patientId,
        endpoint: '/portal/patients/:patientId/messages',
        purpose: 'portal_messages',
        requestId: request.requestId,
      })
      return {
        items: result.rows.map((row) => ({
          id: asText(row.messageId),
          senderRole: asText(row.senderRole),
          subject: row.subject ?? null,
          body: asText(row.body),
          sentAt: iso(row.sentAt),
        })),
      }
    })
  }

  async function sendMessage(request: FastifyRequest, patientId: string, input: PortalMessageInput) {
    const actor = await portalActor(context, request, patientId)
    return withTenantTransaction(pools.tenant, actor.access.tenantId, async (client) => {
      const row = await client.query<{ messageId: string; sentAt: Date }>(
        `INSERT INTO portal_messages (tenant_id, patient_id, sender_role, sender_user_id, subject, body)
         VALUES ($1, $2, 'patient', $3, $4, $5)
         RETURNING message_id AS "messageId", sent_at AS "sentAt"`,
        [actor.access.tenantId, patientId, actor.userId, input.subject ?? null, input.body],
      )
      await logPortalRead(client, {
        tenantId: actor.access.tenantId,
        userId: actor.userId,
        patientId,
        endpoint: '/portal/patients/:patientId/messages',
        purpose: 'portal_message_send',
        requestId: request.requestId,
      })
      return {
        id: asText(row.rows[0]!.messageId),
        senderRole: 'patient',
        subject: input.subject ?? null,
        body: input.body,
        sentAt: iso(row.rows[0]!.sentAt),
      }
    })
  }

  /**
   * Billing stays deliberately empty until the billing phase. Returning a real
   * empty state is more honest than exposing demo invoices or a false balance.
   */
  async function billing(request: FastifyRequest, patientId: string) {
    const actor = await portalActor(context, request, patientId)
    return withTenantTransaction(pools.tenant, actor.access.tenantId, async (client) => {
      await logPortalRead(client, {
        tenantId: actor.access.tenantId,
        userId: actor.userId,
        patientId,
        endpoint: '/portal/patients/:patientId/billing',
        purpose: 'portal_billing',
        requestId: request.requestId,
      })
      return {
        status: 'not_available',
        items: [],
        message: 'الفوترة الإلكترونية للبوابة ستُفعّل في مرحلة لاحقة؛ لا توجد فواتير متاحة حالياً.',
      }
    })
  }

  return { summary, instructions, prescriptions, labs, messages, sendMessage, billing }
}

export type PortalService = ReturnType<typeof createPortalService>

import type { Pool } from 'pg'
import { getTableConfig } from 'drizzle-orm/pg-core'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { withTenantTransaction } from '../../src/db/client.js'
import {
  allergies,
  appointments,
  billingInvoices,
  billingIntegrityTriggers,
  billingNotificationOutbox,
  billingRefunds,
  clinicalIntegrityTriggers,
  contraindicationChecks,
  diagnoses,
  encounterNotes,
  encounters,
  fileObjects,
  labResults,
  medications,
  observations,
  patientDocuments,
  patients,
  paymentAttempts,
  paymentWebhookEvents,
  portalMessages,
  prescriptionItems,
} from '../../src/db/schema.js'
import { startTestDatabase, type TestDatabase } from './pg.js'

type IdRow = { id: string }
type ColumnRow = { dataType: string }
type ConstraintRow = {
  name: string
  definition: string
  columns: string[]
  foreignColumns: string[]
  setNullColumns: string[]
  onDelete: string
}
type IndexRow = { indexName: string; indexDef: string; isUnique: boolean; hasWhere: boolean }
type TriggerRow = { tableName: string; triggerName: string; event: string; functionName: string; functionSchema: string }
type PrivilegeRow = { canDelete: boolean; canInsert: boolean; canSelect: boolean; canUpdate: boolean }

/** pg may surface COALESCE(array_agg(...), ARRAY[]::text[]) as either text[] or its literal. */
function textArray(value: unknown): string[] {
  if (Array.isArray(value)) return value as string[]
  if (typeof value !== 'string') return []
  const body = value.replace(/^\{/, '').replace(/\}$/, '')
  return body === '' ? [] : body.split(',')
}

type ProtectedTable =
  | 'appointments'
  | 'encounters'
  | 'prescriptions'
  | 'lab_orders'
  | 'encounter_notes'
  | 'diagnoses'
  | 'prescription_items'
  | 'appointment_status_events'
  | 'lab_order_events'
  | 'access_logs'
  | 'allergies'
  | 'observations'
  | 'file_objects'
  | 'patient_documents'
  | 'medications'
  | 'contraindication_checks'
  | 'lab_results'
  | 'portal_messages'

let db: TestDatabase
let tenantId: string
let otherTenantId: string
let doctorId: string
let otherDoctorId: string
let patientId: string
let appointmentId: string
let encounterId: string
let prescriptionId: string
let labOrderId: string
let appointmentEventId: string
let labOrderEventId: string
let accessLogId: string
let allergyId: string
let observationId: string
let fileId: string
let documentId: string
let medicationId: string
let contraindicationCheckId: string
let labResultId: string
let portalMessageId: string
let billingPlanId: string
let billingSubscriptionId: string
let billingInvoiceId: string

async function insertScalar(sql: string, params: unknown[]): Promise<string> {
  const result = await db.pools.migration.query<IdRow>(sql, params)
  const row = result.rows[0]
  if (!row) throw new Error('Fixture insert returned no row')
  return row.id
}

async function attemptDelete(
  pool: Pool,
  tenant: string,
  table: ProtectedTable,
  idColumn: string,
  id: string,
): Promise<void> {
  await withTenantTransaction(pool, tenant, async (client) => {
    await client.query(`DELETE FROM public.${table} WHERE tenant_id = $1 AND ${idColumn} = $2`, [tenant, id])
  })
}

async function attemptUpdate(
  pool: Pool,
  tenant: string,
  table: ProtectedTable,
  idColumn: string,
  id: string,
  assignment: string,
): Promise<void> {
  await withTenantTransaction(pool, tenant, async (client) => {
    await client.query(`UPDATE public.${table} SET ${assignment} WHERE tenant_id = $1 AND ${idColumn} = $2`, [tenant, id])
  })
}

beforeAll(async () => {
  db = await startTestDatabase()

  tenantId = await insertScalar(
    `INSERT INTO tenants (display_name, slug, status) VALUES ($1, $2, 'active')
     RETURNING tenant_id::text AS id`,
    ['Synthetic 0008 tenant', `phase6-0008-${Date.now()}`],
  )
  otherTenantId = await insertScalar(
    `INSERT INTO tenants (display_name, slug, status) VALUES ($1, $2, 'active')
     RETURNING tenant_id::text AS id`,
    ['Synthetic 0008 other tenant', `phase6-0008-other-${Date.now()}`],
  )
  doctorId = await insertScalar(
    `INSERT INTO doctors (tenant_id, display_name, license_number, status)
     VALUES ($1, $2, $3, 'active') RETURNING doctor_id::text AS id`,
    [tenantId, 'Synthetic doctor', 'HARDEN-001'],
  )
  otherDoctorId = await insertScalar(
    `INSERT INTO doctors (tenant_id, display_name, license_number, status)
     VALUES ($1, $2, $3, 'active') RETURNING doctor_id::text AS id`,
    [otherTenantId, 'Synthetic other doctor', 'HARDEN-002'],
  )
  patientId = await insertScalar(
    `INSERT INTO patients (tenant_id, mrn, full_name, primary_physician_id)
     VALUES ($1, $2, $3, $4) RETURNING patient_id::text AS id`,
    [tenantId, 'MRN-800001', 'Synthetic patient', doctorId],
  )
  appointmentId = await insertScalar(
    `INSERT INTO appointments (tenant_id, patient_id, start_at, end_at, duration_minutes, status)
     VALUES ($1, $2, now() + interval '1 day', now() + interval '1 day 30 minutes', 30, 'scheduled')
     RETURNING appointment_id::text AS id`,
    [tenantId, patientId],
  )
  // No doctor reference here: the M-1 doctor is deleted later and encounters
  // use ON DELETE RESTRICT for their treating doctor.
  encounterId = await insertScalar(
    `INSERT INTO encounters (tenant_id, patient_id, appointment_id, status, signed_by, signed_at)
     VALUES ($1, $2, $3, 'signed', gen_random_uuid(), now()) RETURNING encounter_id::text AS id`,
    [tenantId, patientId, appointmentId],
  )
  prescriptionId = await insertScalar(
    `INSERT INTO prescriptions (tenant_id, patient_id, encounter_id, status, signed_by, signed_at)
     VALUES ($1, $2, $3, 'active', gen_random_uuid(), now()) RETURNING prescription_id::text AS id`,
    [tenantId, patientId, encounterId],
  )
  labOrderId = await insertScalar(
    `INSERT INTO lab_orders (tenant_id, patient_id, status, completed_at, test_name)
     VALUES ($1, $2, 'completed', now(), $3) RETURNING lab_order_id::text AS id`,
    [tenantId, patientId, 'Synthetic completed panel'],
  )
  appointmentEventId = await insertScalar(
    `INSERT INTO appointment_status_events (tenant_id, appointment_id, to_status)
     VALUES ($1, $2, 'scheduled') RETURNING event_id::text AS id`,
    [tenantId, appointmentId],
  )
  labOrderEventId = await insertScalar(
    `INSERT INTO lab_order_events (tenant_id, lab_order_id, to_status)
     VALUES ($1, $2, 'completed') RETURNING event_id::text AS id`,
    [tenantId, labOrderId],
  )
  accessLogId = await insertScalar(
    `INSERT INTO access_logs (tenant_id, patient_id, endpoint, purpose_code)
     VALUES ($1, $2, $3, $4) RETURNING access_id::text AS id`,
    [tenantId, patientId, '/tenant/patients/:id', 'clinical_fixture'],
  )
  allergyId = await insertScalar(
    `INSERT INTO allergies (tenant_id, patient_id, substance, severity_code)
     VALUES ($1, $2, $3, 'moderate') RETURNING allergy_id::text AS id`,
    [tenantId, patientId, 'Synthetic latex'],
  )
  observationId = await insertScalar(
    `INSERT INTO observations (tenant_id, patient_id, code, value_text, source_code)
     VALUES ($1, $2, $3, $4, 'demo') RETURNING observation_id::text AS id`,
    [tenantId, patientId, 'heart_rate', '72'],
  )
  fileId = await insertScalar(
    `INSERT INTO file_objects (
       tenant_id, storage_bucket, storage_key, mime_type, size_bytes, checksum_sha256
     ) VALUES ($1, $2, $3, $4, $5, $6) RETURNING file_id::text AS id`,
    [tenantId, 'synthetic-private', `phase7-migration-${tenantId}`, 'text/plain', 64, 'b'.repeat(64)],
  )
  documentId = await insertScalar(
    `INSERT INTO patient_documents (tenant_id, patient_id, file_id, category_code, title)
     VALUES ($1, $2, $3, 'other', $4) RETURNING document_id::text AS id`,
    [tenantId, patientId, fileId, 'Synthetic report'],
  )
  medicationId = await insertScalar(
    `INSERT INTO medications (tenant_id, code, display_name, generic_name)
     VALUES ($1, $2, $3, $4) RETURNING medication_id::text AS id`,
    [tenantId, 'SYNTH-001', 'Synthetic tablet', 'synthetic substance'],
  )
  contraindicationCheckId = await insertScalar(
    `INSERT INTO contraindication_checks (
       tenant_id, patient_id, prescription_id, medication_id, medication_name, result_code, detail_code
     ) VALUES ($1, $2, $3, $4, $5, 'clear', 'no_verified_allergies_recorded') RETURNING check_id::text AS id`,
    [tenantId, patientId, prescriptionId, medicationId, 'Synthetic tablet'],
  )
  labResultId = await insertScalar(
    `INSERT INTO lab_results (tenant_id, patient_id, lab_order_id, value_text)
     VALUES ($1, $2, $3, $4) RETURNING result_id::text AS id`,
    [tenantId, patientId, labOrderId, '7.2'],
  )
  portalMessageId = await insertScalar(
    `INSERT INTO portal_messages (tenant_id, patient_id, sender_role, body)
     VALUES ($1, $2, 'clinic', $3) RETURNING message_id::text AS id`,
    [tenantId, patientId, 'Synthetic portal message'],
  )
  billingPlanId = await insertScalar(
    `INSERT INTO subscription_plans (code, name, billing_interval, price_minor, currency_code, status)
      VALUES ($1, $2, 'monthly', 10000, 'EGP', 'active') RETURNING plan_id::text AS id`,
    [`phase9-${Date.now()}`, 'Synthetic Phase 9 plan'],
  )
  billingSubscriptionId = await insertScalar(
    `INSERT INTO tenant_subscriptions (tenant_id, plan_id, status, expires_at, reason)
      VALUES ($1, $2, 'active', now() + interval '30 days', $3) RETURNING subscription_id::text AS id`,
    [tenantId, billingPlanId, 'Synthetic Phase 9 subscription'],
  )
  billingInvoiceId = await insertScalar(
    `INSERT INTO billing_invoices (
       tenant_id, subscription_id, plan_id, status, currency_code, amount_minor,
       period_start, period_end, issued_at
     ) VALUES ($1, $2, $3, 'open', 'EGP', 10000, now(), now() + interval '30 days', now())
     RETURNING invoice_id::text AS id`,
    [tenantId, billingSubscriptionId, billingPlanId],
  )
})

afterAll(async () => {
  if (db) await db.stop()
})

describe('0008 clinical hardening migration', () => {
  it('applies 0008 only after the full 0001-0007 chain on a clean database', async () => {
    const result = await db.pools.migration.query<{ name: string }>(
      'SELECT name FROM schema_migrations ORDER BY name',
    )
    expect(result.rows.map((row) => row.name)).toEqual([
      '0001_foundation.sql',
      '0002_rls.sql',
      '0003_identity_access.sql',
      '0004_platform_management.sql',
      '0005_clinic_management.sql',
      '0006_owner_clinician.sql',
      '0007_clinical_core.sql',
      '0008_clinical_hardening.sql',
      '0009_phase7_records.sql',
      '0010_phase8_clinical_portal.sql',
      '0011_phase9_billing_foundation.sql',
      '0012_phase10_hardening.sql',
      '0013_actor_context_hardening.sql',
    ])
  })

  it('schemaMirrorVerification: column types, composite FKs, partial indexes, grants and triggers match', async () => {
    const patientMirror = getTableConfig(patients)
    const encryptedColumn = patientMirror.columns.find((column) => column.name === 'national_id_encrypted')
    expect(encryptedColumn?.getSQLType()).toBe('bytea')

    const dbColumn = await db.pools.migration.query<ColumnRow>(
      `SELECT format_type(a.atttypid, a.atttypmod) AS "dataType"
         FROM pg_attribute a
        WHERE a.attrelid = 'public.patients'::regclass
          AND a.attname = 'national_id_encrypted'
          AND NOT a.attisdropped`,
    )
    expect(dbColumn.rows[0]?.dataType).toBe('bytea')

    const physicianFk = patientMirror.foreignKeys.find((fk) => fk.getName() === 'patients_primary_physician_fk')
    expect(physicianFk).toBeDefined()
    const reference = physicianFk!.reference()
    expect(reference.columns.map((column) => column.name)).toEqual(['tenant_id', 'primary_physician_id'])
    expect(reference.foreignColumns.map((column) => column.name)).toEqual(['tenant_id', 'doctor_id'])
    expect(getTableConfig(reference.foreignTable).name).toBe('doctors')
    expect(physicianFk!.onDelete).toBe('set null')
    expect(
      patientMirror.foreignKeys.some(
        (fk) =>
          fk.getName() === 'patients_primary_physician_id_fkey' ||
          fk.reference().columns.some((column) => column.name === 'primary_physician_id' && fk.reference().columns.length === 1),
      ),
    ).toBe(false)

    const fkResult = await db.pools.migration.query<ConstraintRow>(
      `SELECT c.conname AS name, pg_get_constraintdef(c.oid) AS definition,
              COALESCE((
                SELECT array_agg(a.attname ORDER BY k.ord)
                  FROM unnest(c.conkey) WITH ORDINALITY AS k(attnum, ord)
                  JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = k.attnum
              ), ARRAY[]::text[]) AS columns,
              COALESCE((
                SELECT array_agg(a.attname ORDER BY k.ord)
                  FROM unnest(c.confkey) WITH ORDINALITY AS k(attnum, ord)
                  JOIN pg_attribute a ON a.attrelid = c.confrelid AND a.attnum = k.attnum
              ), ARRAY[]::text[]) AS "foreignColumns",
              COALESCE((
                SELECT array_agg(a.attname ORDER BY k.ord)
                  FROM unnest(c.confdelsetcols) WITH ORDINALITY AS k(attnum, ord)
                  JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = k.attnum
              ), ARRAY[]::text[]) AS "setNullColumns",
              c.confdeltype AS "onDelete"
         FROM pg_constraint c
        WHERE c.conrelid = 'public.patients'::regclass
          AND c.contype = 'f'
          AND c.conname = 'patients_primary_physician_fk'`,
    )
    const fkRow = fkResult.rows[0]
    expect(fkRow).toBeDefined()
    expect(textArray(fkRow!.columns)).toEqual(['tenant_id', 'primary_physician_id'])
    expect(textArray(fkRow!.foreignColumns)).toEqual(['tenant_id', 'doctor_id'])
    expect(textArray(fkRow!.setNullColumns)).toEqual(['primary_physician_id'])
    expect(fkRow!.onDelete).toBe('n')
    expect(fkRow!.definition).toContain('ON DELETE SET NULL (primary_physician_id)')

    const oldFk = await db.pools.migration.query<{ count: string }>(
      `SELECT count(*)::text AS count
         FROM pg_constraint
        WHERE conrelid = 'public.patients'::regclass
          AND contype = 'f'
          AND conname = 'patients_primary_physician_id_fkey'`,
    )
    expect(oldFk.rows[0]?.count).toBe('0')

    const partialIndexes: Array<{ table: 'patients' | 'appointments' | 'encounters'; name: string; unique: boolean }> = [
      { table: 'patients', name: 'patients_tenant_mrn_uq', unique: true },
      { table: 'patients', name: 'patients_tenant_national_id_uq', unique: true },
      { table: 'patients', name: 'patients_tenant_primary_physician_idx', unique: false },
      { table: 'appointments', name: 'appointments_doctor_start_uq', unique: true },
      { table: 'encounters', name: 'encounters_tenant_appointment_uq', unique: true },
    ]
    const mirrorTables = {
      patients: patientMirror,
      appointments: getTableConfig(appointments),
      encounters: getTableConfig(encounters),
    }
    for (const expected of partialIndexes) {
      const index = mirrorTables[expected.table].indexes.find((item) => item.config.name === expected.name)
      expect(index, `mirror index ${expected.name}`).toBeDefined()
      expect(index!.config.unique).toBe(expected.unique)
      expect(index!.config.where, `mirror partial predicate ${expected.name}`).toBeDefined()

      const result = await db.pools.migration.query<IndexRow>(
        `SELECT c.relname AS "indexName", pg_get_indexdef(i.indexrelid) AS "indexDef",
                i.indisunique AS "isUnique", i.indpred IS NOT NULL AS "hasWhere"
           FROM pg_index i
           JOIN pg_class c ON c.oid = i.indexrelid
          WHERE i.indrelid = $1::regclass AND c.relname = $2`,
        [`public.${expected.table}`, expected.name],
      )
      expect(result.rows[0]?.indexName).toBe(expected.name)
      expect(result.rows[0]?.isUnique).toBe(expected.unique)
      expect(result.rows[0]?.hasWhere).toBe(true)
      expect(result.rows[0]?.indexDef).toContain('WHERE')
    }

    const privileges = await db.pools.migration.query<PrivilegeRow>(
      `SELECT has_table_privilege('eyadaty_tenant_role', 'public.appointments', 'DELETE') AS "canDelete",
              has_table_privilege('eyadaty_tenant_role', 'public.appointments', 'INSERT') AS "canInsert",
              has_table_privilege('eyadaty_tenant_role', 'public.appointments', 'SELECT') AS "canSelect",
              has_table_privilege('eyadaty_tenant_role', 'public.appointments', 'UPDATE') AS "canUpdate"`,
    )
    expect(privileges.rows[0]).toEqual({ canDelete: false, canInsert: true, canSelect: true, canUpdate: true })

    const triggerResult = await db.pools.migration.query<TriggerRow>(
      `SELECT c.relname AS "tableName", t.tgname AS "triggerName",
              CASE WHEN (t.tgtype::integer & 16) <> 0 THEN 'UPDATE'
                   WHEN (t.tgtype::integer & 8) <> 0 THEN 'DELETE' END AS event,
              p.proname AS "functionName", n.nspname AS "functionSchema"
         FROM pg_trigger t
         JOIN pg_class c ON c.oid = t.tgrelid
         JOIN pg_proc p ON p.oid = t.tgfoid
         JOIN pg_namespace n ON n.oid = p.pronamespace
        WHERE NOT t.tgisinternal
          AND c.relnamespace = 'public'::regnamespace
          AND t.tgname = ANY($1::text[])`,
      [clinicalIntegrityTriggers.map((trigger) => trigger.name)],
    )
    const expectedTriggers = clinicalIntegrityTriggers.map((trigger) => ({
      tableName: trigger.table,
      triggerName: trigger.name,
      event: trigger.event,
      functionName: trigger.functionName,
      functionSchema: 'app',
    }))
    expect(new Set(triggerResult.rows.map((row) => JSON.stringify(row)))).toEqual(new Set(expectedTriggers.map((row) => JSON.stringify(row))))
  })

  it('M-1: rejects a cross-tenant primary physician and clears only the physician column on doctor deletion', async () => {
    await expect(
      db.pools.migration.query(
        `INSERT INTO patients (tenant_id, mrn, full_name, primary_physician_id)
         VALUES ($1, $2, $3, $4)`,
        [tenantId, 'MRN-800002', 'Cross-tenant should fail', otherDoctorId],
      ),
    ).rejects.toThrow(/foreign key|violates/i)

    await withTenantTransaction(db.pools.migration, tenantId, async (client) => {
      await client.query('DELETE FROM public.doctors WHERE tenant_id = $1 AND doctor_id = $2', [tenantId, doctorId])
      const result = await client.query<{ tenantId: string; primaryPhysicianId: string | null }>(
        `SELECT tenant_id::text AS "tenantId", primary_physician_id::text AS "primaryPhysicianId"
           FROM public.patients WHERE patient_id = $1`,
        [patientId],
      )
      expect(result.rows[0]?.tenantId).toBe(tenantId)
      expect(result.rows[0]?.primaryPhysicianId).toBeNull()
    })
  })

  it('M-2: the tenant runtime role can insert/update appointments but cannot delete them', async () => {
    await expect(attemptDelete(db.pools.tenant, tenantId, 'appointments', 'appointment_id', appointmentId)).rejects.toThrow(
      /permission denied/i,
    )
    await withTenantTransaction(db.pools.tenant, tenantId, async (client) => {
      const result = await client.query<{ version: number }>(
        'UPDATE public.appointments SET version = version + 1 WHERE appointment_id = $1 RETURNING version',
        [appointmentId],
      )
      expect(result.rows[0]?.version).toBe(2)
    })
  })

  it('M-3: direct DELETE of a signed encounter fails for the runtime role and the trigger rejects it even for the owner', async () => {
    await expect(attemptDelete(db.pools.tenant, tenantId, 'encounters', 'encounter_id', encounterId)).rejects.toThrow()
    await expect(attemptDelete(db.pools.migration, tenantId, 'encounters', 'encounter_id', encounterId)).rejects.toThrow(
      /DELETE is not permitted/i,
    )
    await expect(
      attemptUpdate(db.pools.tenant, tenantId, 'encounters', 'encounter_id', encounterId, "reason = 'tampered'"),
    ).rejects.toThrow(/Signed encounter is immutable/i)
  })

  it('M-3: direct DELETE of a signed prescription fails for the runtime role and the trigger rejects it even for the owner', async () => {
    await expect(attemptDelete(db.pools.tenant, tenantId, 'prescriptions', 'prescription_id', prescriptionId)).rejects.toThrow()
    await expect(
      attemptDelete(db.pools.migration, tenantId, 'prescriptions', 'prescription_id', prescriptionId),
    ).rejects.toThrow(/DELETE is not permitted/i)
    await expect(
      attemptUpdate(db.pools.tenant, tenantId, 'prescriptions', 'prescription_id', prescriptionId, "notes = 'tampered'"),
    ).rejects.toThrow(/Signed prescription is immutable/i)
  })

  it('M-3: direct DELETE of a final lab order fails for the runtime role and the trigger rejects it even for the owner', async () => {
    await expect(attemptDelete(db.pools.tenant, tenantId, 'lab_orders', 'lab_order_id', labOrderId)).rejects.toThrow()
    await expect(attemptDelete(db.pools.migration, tenantId, 'lab_orders', 'lab_order_id', labOrderId)).rejects.toThrow(
      /DELETE is not permitted/i,
    )
  })

  it('M-3: append-only events and notes reject DELETE and UPDATE', async () => {
    const cases: Array<{ table: ProtectedTable; idColumn: string; id: string }> = [
      { table: 'appointment_status_events', idColumn: 'event_id', id: appointmentEventId },
      { table: 'lab_order_events', idColumn: 'event_id', id: labOrderEventId },
      { table: 'access_logs', idColumn: 'access_id', id: accessLogId },
    ]
    for (const item of cases) {
      await expect(attemptDelete(db.pools.tenant, tenantId, item.table, item.idColumn, item.id)).rejects.toThrow()
    }

    await expect(
      attemptDelete(db.pools.migration, tenantId, 'appointment_status_events', 'event_id', appointmentEventId),
    ).rejects.toThrow(/DELETE is not permitted/i)
    await expect(
      attemptDelete(db.pools.migration, tenantId, 'lab_order_events', 'event_id', labOrderEventId),
    ).rejects.toThrow(/DELETE is not permitted/i)
    await expect(
      attemptUpdate(
        db.pools.migration,
        tenantId,
        'appointment_status_events',
        'event_id',
        appointmentEventId,
        "reason = 'tampered'",
      ),
    ).rejects.toThrow(/Clinical history is append-only/i)
    await expect(
      attemptUpdate(db.pools.tenant, tenantId, 'encounter_notes', 'note_id', '00000000-0000-0000-0000-000000000000', "SET body = 'tampered'"),
    ).rejects.toThrow()

    // Mirror-side sanity for the remaining append-only tables.
    expect(getTableConfig(encounterNotes).name).toBe('encounter_notes')
    expect(getTableConfig(diagnoses).name).toBe('diagnoses')
    expect(getTableConfig(prescriptionItems).name).toBe('prescription_items')
  })

  it('0009 adds RLS-protected, append-only Phase 7 tables with matching Drizzle mirrors', async () => {
    expect(getTableConfig(allergies).name).toBe('allergies')
    expect(getTableConfig(observations).name).toBe('observations')
    expect(getTableConfig(fileObjects).name).toBe('file_objects')
    expect(getTableConfig(patientDocuments).name).toBe('patient_documents')

    const mirrorFks = [
      ...getTableConfig(allergies).foreignKeys,
      ...getTableConfig(observations).foreignKeys,
      ...getTableConfig(patientDocuments).foreignKeys,
    ]
    for (const name of [
      'allergies_patient_fk',
      'allergies_supersedes_fk',
      'observations_patient_fk',
      'observations_supersedes_fk',
      'observations_encounter_fk',
      'patient_documents_patient_fk',
      'patient_documents_file_fk',
    ]) {
      expect(mirrorFks.some((fk) => fk.getName() === name), `mirror FK ${name}`).toBe(true)
    }

    const rls = await db.pools.migration.query<{
      tableName: string
      rowSecurity: boolean
      forceRowSecurity: boolean
      canDelete: boolean
      canInsert: boolean
      canSelect: boolean
      canUpdate: boolean
    }>(
      `SELECT c.relname AS "tableName", c.relrowsecurity AS "rowSecurity",
              c.relforcerowsecurity AS "forceRowSecurity",
              has_table_privilege('eyadaty_tenant_role', c.oid, 'DELETE') AS "canDelete",
              has_table_privilege('eyadaty_tenant_role', c.oid, 'INSERT') AS "canInsert",
              has_table_privilege('eyadaty_tenant_role', c.oid, 'SELECT') AS "canSelect",
              has_table_privilege('eyadaty_tenant_role', c.oid, 'UPDATE') AS "canUpdate"
         FROM pg_class c
        WHERE c.oid IN (
          'public.allergies'::regclass, 'public.observations'::regclass,
          'public.file_objects'::regclass, 'public.patient_documents'::regclass
        ) ORDER BY c.relname`,
    )
    expect(rls.rows).toHaveLength(4)
    for (const row of rls.rows) {
      expect(row.rowSecurity).toBe(true)
      expect(row.forceRowSecurity).toBe(true)
      expect(row.canSelect).toBe(true)
      expect(row.canInsert).toBe(true)
      expect(row.canDelete).toBe(false)
      expect(row.canUpdate).toBe(row.tableName === 'allergies')
    }

    await expect(
      attemptUpdate(db.pools.migration, tenantId, 'allergies', 'allergy_id', allergyId, "substance = 'tampered'"),
    ).rejects.toThrow(/append-only/i)
    await expect(
      attemptUpdate(db.pools.migration, tenantId, 'observations', 'observation_id', observationId, "value_text = '999'"),
    ).rejects.toThrow(/append-only/i)
    await expect(
      attemptUpdate(db.pools.migration, tenantId, 'patient_documents', 'document_id', documentId, "title = 'tampered'"),
    ).rejects.toThrow(/append-only/i)
    for (const item of [
      { table: 'allergies' as const, idColumn: 'allergy_id', id: allergyId },
      { table: 'observations' as const, idColumn: 'observation_id', id: observationId },
      { table: 'file_objects' as const, idColumn: 'file_id', id: fileId },
      { table: 'patient_documents' as const, idColumn: 'document_id', id: documentId },
    ]) {
      await expect(attemptDelete(db.pools.tenant, tenantId, item.table, item.idColumn, item.id)).rejects.toThrow()
    }
  })

  it('0010 adds RLS-protected, append-only Phase 8 tables with matching Drizzle mirrors', async () => {
    expect(getTableConfig(medications).name).toBe('medications')
    expect(getTableConfig(contraindicationChecks).name).toBe('contraindication_checks')
    expect(getTableConfig(labResults).name).toBe('lab_results')
    expect(getTableConfig(portalMessages).name).toBe('portal_messages')

    const mirrorFks = [
      ...getTableConfig(prescriptionItems).foreignKeys,
      ...getTableConfig(contraindicationChecks).foreignKeys,
      ...getTableConfig(labResults).foreignKeys,
      ...getTableConfig(portalMessages).foreignKeys,
    ]
    for (const name of [
      'prescription_items_medication_fk',
      'contraindication_checks_patient_fk',
      'contraindication_checks_prescription_fk',
      'contraindication_checks_medication_fk',
      'lab_results_patient_fk',
      'lab_results_order_fk',
      'lab_results_supersedes_fk',
      'portal_messages_patient_fk',
    ]) {
      expect(mirrorFks.some((fk) => fk.getName() === name), `mirror FK ${name}`).toBe(true)
    }
    expect(getTableConfig(prescriptionItems).indexes.some((index) => index.config.name === 'prescription_items_tenant_medication_idx')).toBe(true)
    expect(getTableConfig(labResults).indexes.some((index) => index.config.name === 'lab_results_tenant_supersedes_idx')).toBe(true)

    const rls = await db.pools.migration.query<{
      tableName: string
      rowSecurity: boolean
      forceRowSecurity: boolean
      canDelete: boolean
      canInsert: boolean
      canSelect: boolean
      canUpdate: boolean
    }>(
      `SELECT c.relname AS "tableName", c.relrowsecurity AS "rowSecurity",
              c.relforcerowsecurity AS "forceRowSecurity",
              has_table_privilege('eyadaty_tenant_role', c.oid, 'DELETE') AS "canDelete",
              has_table_privilege('eyadaty_tenant_role', c.oid, 'INSERT') AS "canInsert",
              has_table_privilege('eyadaty_tenant_role', c.oid, 'SELECT') AS "canSelect",
              has_table_privilege('eyadaty_tenant_role', c.oid, 'UPDATE') AS "canUpdate"
         FROM pg_class c
        WHERE c.oid IN (
          'public.medications'::regclass, 'public.contraindication_checks'::regclass,
          'public.lab_results'::regclass, 'public.portal_messages'::regclass
        ) ORDER BY c.relname`,
    )
    expect(rls.rows).toHaveLength(4)
    for (const row of rls.rows) {
      expect(row.rowSecurity).toBe(true)
      expect(row.forceRowSecurity).toBe(true)
      expect(row.canSelect).toBe(true)
      expect(row.canDelete).toBe(false)
      expect(row.canInsert).toBe(row.tableName !== 'medications')
      expect(row.canUpdate).toBe(row.tableName === 'lab_results')
    }

    await expect(
      attemptUpdate(
        db.pools.migration,
        tenantId,
        'lab_results',
        'result_id',
        labResultId,
        "status = 'verified', verified_by = gen_random_uuid(), verified_at = now()",
      ),
    ).rejects.toThrow(/requires the verification workflow/i)
    await expect(
      attemptUpdate(
        db.pools.migration,
        tenantId,
        'contraindication_checks',
        'check_id',
        contraindicationCheckId,
        "reason = 'tampered'",
      ),
    ).rejects.toThrow(/append-only/i)
    await expect(
      attemptUpdate(
        db.pools.migration,
        tenantId,
        'portal_messages',
        'message_id',
        portalMessageId,
        "body = 'tampered'",
      ),
    ).rejects.toThrow(/append-only/i)
    for (const item of [
      { table: 'medications' as const, idColumn: 'medication_id', id: medicationId },
      { table: 'contraindication_checks' as const, idColumn: 'check_id', id: contraindicationCheckId },
      { table: 'lab_results' as const, idColumn: 'result_id', id: labResultId },
      { table: 'portal_messages' as const, idColumn: 'message_id', id: portalMessageId },
    ]) {
      await expect(attemptDelete(db.pools.tenant, tenantId, item.table, item.idColumn, item.id)).rejects.toThrow()
    }

    const isolated = await withTenantTransaction(db.pools.tenant, otherTenantId, (client) =>
      client.query('SELECT result_id FROM lab_results WHERE tenant_id = $1 AND result_id = $2', [tenantId, labResultId]),
    )
    expect(isolated.rows).toHaveLength(0)
  })

  it('0011 adds RLS-protected, provider-neutral billing tables with matching mirrors and no card columns', async () => {
    expect(getTableConfig(billingInvoices).name).toBe('billing_invoices')
    expect(getTableConfig(paymentAttempts).name).toBe('payment_attempts')
    expect(getTableConfig(paymentWebhookEvents).name).toBe('payment_webhook_events')
    expect(getTableConfig(billingRefunds).name).toBe('billing_refunds')
    expect(getTableConfig(billingNotificationOutbox).name).toBe('billing_notification_outbox')

    const mirrorFks = [
      ...getTableConfig(paymentAttempts).foreignKeys,
      ...getTableConfig(paymentWebhookEvents).foreignKeys,
      ...getTableConfig(billingRefunds).foreignKeys,
      ...getTableConfig(billingNotificationOutbox).foreignKeys,
    ]
    for (const name of [
      'payment_attempts_invoice_fk',
      'payment_webhook_events_invoice_fk',
      'billing_refunds_invoice_fk',
      'billing_refunds_attempt_fk',
      'billing_notification_outbox_invoice_fk',
      'billing_notification_outbox_subscription_fk',
    ]) {
      expect(mirrorFks.some((fk) => fk.getName() === name), `mirror FK ${name}`).toBe(true)
    }
    for (const [config, name] of [
      [getTableConfig(billingInvoices), 'billing_invoices_tenant_status_idx'],
      [getTableConfig(paymentAttempts), 'payment_attempts_tenant_invoice_idx'],
      [getTableConfig(billingRefunds), 'billing_refunds_tenant_invoice_idx'],
      [getTableConfig(billingNotificationOutbox), 'billing_notification_outbox_pending_idx'],
    ] as const) {
      expect(config.indexes.some((index) => index.config.name === name), `mirror index ${name}`).toBe(true)
    }

    const expectedTriggers = [...clinicalIntegrityTriggers, ...billingIntegrityTriggers]
    const triggerResult = await db.pools.migration.query<TriggerRow>(
      `SELECT c.relname AS "tableName", t.tgname AS "triggerName",
              CASE WHEN (t.tgtype::integer & 16) <> 0 THEN 'UPDATE'
                   WHEN (t.tgtype::integer & 8) <> 0 THEN 'DELETE'
                   WHEN (t.tgtype::integer & 4) <> 0 THEN 'INSERT' END AS event,
              p.proname AS "functionName", n.nspname AS "functionSchema"
         FROM pg_trigger t
         JOIN pg_class c ON c.oid = t.tgrelid
         JOIN pg_proc p ON p.oid = t.tgfoid
         JOIN pg_namespace n ON n.oid = p.pronamespace
        WHERE NOT t.tgisinternal
          AND c.relnamespace = 'public'::regnamespace
          AND t.tgname = ANY($1::text[])`,
      [expectedTriggers.map((trigger) => trigger.name)],
    )
    const expectedSet = new Set(
      expectedTriggers.map((trigger) =>
        JSON.stringify({
          tableName: trigger.table,
          triggerName: trigger.name,
          event: trigger.event,
          functionName: trigger.functionName,
          functionSchema: 'app',
        }),
      ),
    )
    expect(new Set(triggerResult.rows.map((row) => JSON.stringify(row)))).toEqual(expectedSet)

    const forbiddenColumns = await db.pools.migration.query<{ tableName: string; columnName: string }>(
      `SELECT table_name AS "tableName", column_name AS "columnName"
         FROM information_schema.columns
        WHERE table_schema = 'public'
          AND table_name = ANY($1::text[])
          AND column_name ~* '(card|cvv|pan|iban|bank_account|raw_pan)'`,
      [['billing_invoices', 'payment_attempts', 'payment_webhook_events', 'billing_refunds', 'billing_notification_outbox']],
    )
    expect(forbiddenColumns.rows).toEqual([])

    const rls = await db.pools.migration.query<{
      tableName: string
      rowSecurity: boolean
      forceRowSecurity: boolean
      tenantSelect: boolean
      tenantInsert: boolean
      tenantUpdate: boolean
      tenantDelete: boolean
      platformSelect: boolean
      platformInsert: boolean
      platformUpdate: boolean
      platformDelete: boolean
    }>(
      `SELECT c.relname AS "tableName", c.relrowsecurity AS "rowSecurity",
              c.relforcerowsecurity AS "forceRowSecurity",
              has_table_privilege('eyadaty_tenant_role', c.oid, 'SELECT') AS "tenantSelect",
              has_table_privilege('eyadaty_tenant_role', c.oid, 'INSERT') AS "tenantInsert",
              has_table_privilege('eyadaty_tenant_role', c.oid, 'UPDATE') AS "tenantUpdate",
              has_table_privilege('eyadaty_tenant_role', c.oid, 'DELETE') AS "tenantDelete",
              has_table_privilege('eyadaty_platform_role', c.oid, 'SELECT') AS "platformSelect",
              has_table_privilege('eyadaty_platform_role', c.oid, 'INSERT') AS "platformInsert",
              has_table_privilege('eyadaty_platform_role', c.oid, 'UPDATE') AS "platformUpdate",
              has_table_privilege('eyadaty_platform_role', c.oid, 'DELETE') AS "platformDelete"
         FROM pg_class c
        WHERE c.oid IN (
          'public.billing_invoices'::regclass, 'public.payment_attempts'::regclass,
          'public.payment_webhook_events'::regclass, 'public.billing_refunds'::regclass,
          'public.billing_notification_outbox'::regclass
        ) ORDER BY c.relname`,
    )
    expect(rls.rows).toHaveLength(5)
    for (const row of rls.rows) {
      expect(row.rowSecurity).toBe(true)
      expect(row.forceRowSecurity).toBe(true)
      expect(row.platformSelect).toBe(true)
      expect(row.platformInsert).toBe(true)
      expect(row.platformUpdate).toBe(true)
      expect(row.platformDelete).toBe(false)
      expect(row.tenantInsert).toBe(false)
      expect(row.tenantUpdate).toBe(false)
      expect(row.tenantDelete).toBe(false)
      expect(row.tenantSelect).toBe(
        ['billing_invoices', 'billing_refunds', 'payment_attempts'].includes(row.tableName),
      )
    }

    const isolated = await withTenantTransaction(db.pools.tenant, otherTenantId, (client) =>
      client.query('SELECT invoice_id FROM billing_invoices WHERE tenant_id = $1 AND invoice_id = $2', [
        tenantId,
        billingInvoiceId,
      ]),
    )
    expect(isolated.rows).toHaveLength(0)
  })

  it('0011 keeps issued invoices immutable and rejects refunds beyond the paid amount', async () => {
    await expect(
      db.pools.migration.query('UPDATE billing_invoices SET amount_minor = 20000 WHERE invoice_id = $1', [billingInvoiceId]),
    ).rejects.toThrow(/Issued invoice is immutable/)

    await db.pools.migration.query(
      `UPDATE billing_invoices
          SET status = 'paid', provider_code = 'synthetic', provider_payment_ref = 'synthetic-payment-1',
              paid_at = now()
        WHERE invoice_id = $1`,
      [billingInvoiceId],
    )

    await db.pools.migration.query(
      `INSERT INTO billing_refunds (
         tenant_id, invoice_id, amount_minor, currency_code, status, reason,
         provider_code, provider_refund_ref, idempotency_key, processed_at
       ) VALUES ($1, $2, 6000, 'EGP', 'succeeded', $3, 'synthetic', 'synthetic-refund-1', $4, now())`,
      [tenantId, billingInvoiceId, 'Synthetic partial refund', `phase9-refund-1-${Date.now()}`],
    )
    const afterRefund = await db.pools.migration.query<{ status: string }>(
      'SELECT status FROM billing_invoices WHERE invoice_id = $1',
      [billingInvoiceId],
    )
    expect(afterRefund.rows[0]?.status).toBe('partially_refunded')

    await expect(
      db.pools.migration.query(
        `INSERT INTO billing_refunds (
           tenant_id, invoice_id, amount_minor, currency_code, status, reason,
           provider_code, provider_refund_ref, idempotency_key, processed_at
         ) VALUES ($1, $2, 5000, 'EGP', 'succeeded', $3, 'synthetic', 'synthetic-refund-2', $4, now())`,
        [tenantId, billingInvoiceId, 'Synthetic excessive refund', `phase9-refund-2-${Date.now()}`],
      ),
    ).rejects.toThrow(/Refund exceeds paid invoice amount/)
  })
})

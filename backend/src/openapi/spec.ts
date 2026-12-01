import { z } from 'zod'
import { healthResponseSchema, problemSchema, readyResponseSchema } from '../schemas/common.js'
import {
  loginBodySchema,
  mfaVerifyBodySchema,
  otpRequestBodySchema,
  otpVerifyBodySchema,
  tenantSelectBodySchema,
  totpActivateBodySchema,
} from '../schemas/auth.js'
import {
  activateOwnerBodySchema,
  changeSubscriptionStatusBodySchema,
  changeTenantStatusBodySchema,
  changeUserStatusBodySchema,
  createOwnerBodySchema,
  createPlanBodySchema,
  createSubscriptionBodySchema,
  createTenantBodySchema,
  setOwnerClinicianBodySchema,
  updatePlanBodySchema,
  updateTenantBodySchema,
} from '../schemas/platform.js'
import {
  addDiagnosisBodySchema,
  addNoteBodySchema,
  addPrescriptionItemBodySchema,
  allergyDtoSchema,
  allergyListResponseSchema,
  allergyListQuerySchema,
  amendPrescriptionBodySchema,
  appointmentDetailSchema,
  appointmentListResponseSchema,
  appointmentStatusBodySchema,
  appointmentStatusEventSchema,
  changeLabOrderStatusBodySchema,
  changePatientStatusBodySchema,
  checkInBodySchema,
  clinicalTimelineEntrySchema,
  contraindicationCheckBodySchema,
  createAllergyBodySchema,
  createAppointmentBodySchema,
  createDocumentBodySchema,
  createEncounterBodySchema,
  createLabOrderBodySchema,
  createLabResultBodySchema,
  createObservationBodySchema,
  createPatientBodySchema,
  createPrescriptionBodySchema,
  documentListQuerySchema,
  documentListResponseSchema,
  encounterDetailSchema,
  encounterListResponseSchema,
  labOrderDetailSchema,
  labOrderListResponseSchema,
  observationDtoSchema,
  observationListQuerySchema,
  observationListResponseSchema,
  patientDocumentDtoSchema,
  patientListResponseSchema,
  patientRecordSchema,
  patientSummarySchema,
  patientStatusResponseSchema,
  prescriptionDetailSchema,
  prescriptionListResponseSchema,
  signBodySchema,
  timelineResponseSchema,
  updateAppointmentBodySchema,
  updateEncounterBodySchema,
  updatePatientBodySchema,
  verifyAllergyBodySchema,
  verifyLabResultBodySchema,
} from '../schemas/clinical.js'
import {
  billingListQuerySchema,
  checkoutBodySchema,
  createInvoiceBodySchema,
  refundBodySchema,
  revenueQuerySchema,
  transitionSubscriptionBodySchema,
} from '../schemas/billing.js'
import { portalMessageBodySchema } from '../schemas/portal.js'
import {
  activateStaffBodySchema,
  assignBodySchema,
  changeBranchStatusBodySchema,
  changeDepartmentStatusBodySchema,
  changeStaffStatusBodySchema,
  createBranchBodySchema,
  createDepartmentBodySchema,
  createDoctorBodySchema,
  createInvitationBodySchema,
  permissionOverrideBodySchema,
  removePermissionOverrideBodySchema,
  revokeStaffBodySchema,
  updateBranchBodySchema,
  updateDepartmentBodySchema,
  updateDoctorBodySchema,
  updateSettingsBodySchema,
  updateStaffBodySchema,
} from '../schemas/tenant.js'

const asJsonSchema = (schema: z.ZodType): Record<string, unknown> => z.toJSONSchema(schema) as Record<string, unknown>

const loginResponseSchema = z.object({
  status: z.enum(['ok', 'mfa_required']),
  scope: z.enum(['platform', 'tenant_staff']).optional(),
  landing: z.enum(['owner', 'dashboard']).optional(),
  challengeId: z.string().optional(),
  expiresAt: z.string().optional(),
})
const meResponseSchema = z.object({
  scope: z.enum(['platform', 'tenant_staff', 'patient_portal']),
  user: z.object({ id: z.string(), fullName: z.string() }),
  memberships: z.array(z.object({ tenantId: z.string(), roleName: z.string(), membershipStatus: z.string() })),
  activeTenantId: z.string().nullable(),
  mfa: z.object({ enabled: z.boolean(), verifiedInSession: z.boolean(), enrollmentRequired: z.boolean() }),
})
const sessionListSchema = z.object({
  items: z.array(
    z.object({
      id: z.string(),
      status: z.string(),
      scope: z.string(),
      activeTenantId: z.string().nullable(),
      mfaVerifiedAt: z.string().nullable(),
      lastSeenAt: z.string(),
      expiresAt: z.string(),
      createdAt: z.string(),
    }),
  ),
})

const planResponseSchema = z.object({
  id: z.string(),
  code: z.string(),
  name: z.string(),
  description: z.string().nullable(),
  billingInterval: z.enum(['monthly', 'yearly']),
  priceMinor: z.number().int(),
  currencyCode: z.string(),
  trialDays: z.number().int(),
  features: z.array(z.string()),
  limits: z.record(z.string(), z.unknown()),
  status: z.enum(['active', 'archived']),
  createdAt: z.string(),
})
const tenantResponseSchema = z.object({
  id: z.string(),
  name: z.string(),
  slug: z.string(),
  status: z.string(),
  timezone: z.string(),
  currencyCode: z.string(),
  countryCode: z.string().nullable(),
  ownerClinician: z.boolean(),
  createdAt: z.string(),
  updatedAt: z.string(),
  subscriptionStatus: z.string().nullable(),
  subscriptionExpiresAt: z.string().nullable(),
  planName: z.string().nullable(),
  branchCount: z.number().int(),
  ownerCount: z.number().int(),
  userCount: z.number().int(),
  owners: z.array(
    z.object({
      id: z.string(),
      fullName: z.string(),
      email: z.string().nullable(),
      membershipStatus: z.string(),
      mfaEnabled: z.boolean(),
    }),
  ),
})
const subscriptionResponseSchema = z.object({
  id: z.string(),
  tenantId: z.string(),
  planId: z.string(),
  planName: z.string().nullable(),
  status: z.string(),
  storedStatus: z.string(),
  startsAt: z.string(),
  expiresAt: z.string(),
  reason: z.string().nullable(),
  createdAt: z.string(),
})
const userResponseSchema = z.object({
  id: z.string(),
  fullName: z.string(),
  email: z.string().nullable(),
  phone: z.string().nullable(),
  status: z.string(),
  scope: z.string(),
  roleName: z.string().nullable(),
  tenantCount: z.number().int(),
  mfaEnabled: z.boolean(),
  createdAt: z.string(),
})
const paginatedSchema = (item: z.ZodType) =>
  z.object({ items: z.array(item), total: z.number().int() })

const medicationDtoSchema = z.object({
  id: z.string(),
  code: z.string(),
  displayName: z.string(),
  genericName: z.string(),
  strength: z.string().nullable(),
  formCode: z.string().nullable(),
  isActive: z.boolean(),
})
const medicationListResponseSchema = z.object({
  items: z.array(medicationDtoSchema),
  page: z.number().int(),
  pageSize: z.number().int(),
  total: z.number().int(),
})
const contraindicationCheckResponseSchema = z.object({
  checkId: z.string(),
  medicationId: z.string().nullable(),
  medicationName: z.string(),
  resultCode: z.enum(['clear', 'conflict', 'unknown']),
  detailCode: z.string(),
  reason: z.string(),
  checkedAt: z.string(),
})
const contraindicationCheckListResponseSchema = z.object({
  items: z.array(contraindicationCheckResponseSchema),
})
const labResultDtoSchema = z.object({
  id: z.string(),
  patientId: z.string(),
  labOrderId: z.string(),
  testCode: z.string().nullable(),
  valueText: z.string(),
  unit: z.string().nullable(),
  referenceRange: z.string().nullable(),
  flagCode: z.enum(['normal', 'abnormal', 'critical']),
  status: z.enum(['preliminary', 'verified']),
  recordedBy: z.string().nullable(),
  recordedAt: z.string().nullable(),
  verifiedBy: z.string().nullable(),
  verifiedAt: z.string().nullable(),
  supersedesId: z.string().nullable(),
  createdAt: z.string().nullable(),
})
const labResultListResponseSchema = z.object({
  items: z.array(labResultDtoSchema),
  page: z.number().int(),
  pageSize: z.number().int(),
  total: z.number().int(),
})
const portalSummaryResponseSchema = z.object({
  patient: z.object({
    patientId: z.string(),
    fullName: z.string(),
    mrn: z.string(),
    registeredAt: z.string().nullable(),
  }),
  relationshipCode: z.string(),
  signedVisitCount: z.number().int(),
})
const portalInstructionSchema = z.object({
  id: z.string(),
  noteType: z.string(),
  body: z.string(),
  signedAt: z.string().nullable(),
  visitAt: z.string().nullable(),
})
const portalPrescriptionSchema = z.object({
  id: z.string(),
  status: z.string(),
  prescribedAt: z.string().nullable(),
  signedAt: z.string().nullable(),
  notes: z.string().nullable(),
  items: z.array(
    z.object({
      medicationName: z.string(),
      strength: z.string().nullable(),
      dose: z.string(),
      routeCode: z.string(),
      frequencyCode: z.string(),
      durationDays: z.number().int().nullable(),
      instructions: z.string().nullable(),
    }),
  ),
})
const portalLabResultSchema = z.object({
  id: z.string(),
  testName: z.string(),
  testCode: z.string().nullable(),
  valueText: z.string(),
  unit: z.string().nullable(),
  referenceRange: z.string().nullable(),
  flagCode: z.string(),
  verifiedAt: z.string().nullable(),
})
const portalMessageSchema = z.object({
  id: z.string(),
  senderRole: z.enum(['clinic', 'patient']),
  subject: z.string().nullable(),
  body: z.string(),
  sentAt: z.string().nullable(),
})
const portalBillingResponseSchema = z.object({
  status: z.enum(['not_available']),
  items: z.array(z.never()),
  message: z.string(),
})

const billingInvoiceSchema = z.object({
  id: z.string(),
  invoiceNo: z.string(),
  tenantId: z.string(),
  tenantName: z.string().nullable(),
  subscriptionId: z.string(),
  planId: z.string(),
  planName: z.string().nullable(),
  status: z.enum(['draft', 'open', 'paid', 'failed', 'cancelled', 'refunded', 'partially_refunded']),
  currencyCode: z.string(),
  amountMinor: z.number().int(),
  refundedMinor: z.number().int(),
  attemptCount: z.number().int(),
  periodStart: z.string(),
  periodEnd: z.string(),
  issuedAt: z.string(),
  dueAt: z.string().nullable(),
  paidAt: z.string().nullable(),
  cancelledAt: z.string().nullable(),
  cancellationReason: z.string().nullable(),
  providerCode: z.string().nullable(),
  providerPaymentRef: z.string().nullable(),
  notes: z.string().nullable(),
  createdAt: z.string(),
})
const billingAttemptSchema = z.object({
  id: z.string(),
  attemptNo: z.number().int(),
  status: z.enum(['pending', 'succeeded', 'failed', 'abandoned']),
  providerCode: z.string(),
  providerPaymentRef: z.string().nullable(),
  failureCode: z.string().nullable(),
  attemptedAt: z.string(),
  completedAt: z.string().nullable(),
})
const billingRefundSchema = z.object({
  id: z.string(),
  invoiceId: z.string(),
  amountMinor: z.number().int(),
  currencyCode: z.string(),
  status: z.enum(['requested', 'succeeded', 'failed']),
  reason: z.string(),
  providerCode: z.string(),
  providerRefundRef: z.string().nullable(),
  requestedAt: z.string(),
  processedAt: z.string().nullable(),
})
const billingInvoiceDetailSchema = z.object({
  invoice: billingInvoiceSchema,
  attempts: z.array(billingAttemptSchema),
  refunds: z.array(billingRefundSchema),
})
const billingInvoiceListSchema = z.object({
  items: z.array(billingInvoiceSchema),
  total: z.number().int(),
  page: z.number().int(),
  pageSize: z.number().int(),
})
const billingSummarySchema = z.object({
  scope: z.enum(['platform', 'tenant']),
  subscription: z
    .object({
      id: z.string(),
      planId: z.string(),
      planCode: z.string(),
      planName: z.string(),
      status: z.string(),
      startsAt: z.string(),
      expiresAt: z.string(),
      priceMinor: z.number().int(),
      currencyCode: z.string(),
      billingInterval: z.string(),
    })
    .nullable(),
  invoiceCounts: z.object({
    open: z.number().int(),
    paid: z.number().int(),
    failed: z.number().int(),
    refunded: z.number().int(),
  }),
  providerConfigured: z.boolean(),
  providerCode: z.string(),
})
const billingRevenueSchema = z.array(
  z.object({
    currencyCode: z.string(),
    grossMinor: z.number().int(),
    refundedMinor: z.number().int(),
    netMinor: z.number().int(),
    paidInvoiceCount: z.number().int(),
    refundCount: z.number().int(),
  }),
)
const billingWebhookResultSchema = z.object({
  status: z.enum(['processed', 'duplicate', 'ignored']),
  invoiceId: z.string().nullable().optional(),
  reason: z.string().optional(),
})

const uuidParam = (name: string) => ({
  in: 'path' as const,
  name,
  required: true as const,
  schema: { type: 'string', format: 'uuid' },
})
const stringParam = (name: string) => ({
  in: 'path' as const,
  name,
  required: true as const,
  schema: { type: 'string' },
})
const listParameters = (includeSort = false) => [
  { in: 'query' as const, name: 'page', schema: { type: 'integer', minimum: 1, default: 1 } },
  { in: 'query' as const, name: 'pageSize', schema: { type: 'integer', minimum: 1, maximum: 100, default: 10 } },
  { in: 'query' as const, name: 'search', schema: { type: 'string', maxLength: 120 } },
  { in: 'query' as const, name: 'status', schema: { type: 'string', maxLength: 32 } },
  ...(includeSort
    ? [{ in: 'query' as const, name: 'sort', schema: { type: 'string', enum: ['name', 'created', 'status', 'expiry'] } }]
    : []),
]

const recordPagingParameters = [
  { in: 'query' as const, name: 'page', schema: { type: 'integer', minimum: 1, default: 1 } },
  { in: 'query' as const, name: 'pageSize', schema: { type: 'integer', minimum: 1, maximum: 100, default: 10 } },
]

const tenantListParameters = (includeSort = false) => [
  ...listParameters(includeSort),
  {
    in: 'query' as const,
    name: 'role',
    schema: { type: 'string', enum: ['tenant_owner', 'doctor', 'receptionist', 'nurse', 'accountant'] },
  },
  { in: 'query' as const, name: 'branchId', schema: { type: 'string', format: 'uuid' } },
  { in: 'query' as const, name: 'departmentId', schema: { type: 'string', format: 'uuid' } },
]

function problemResponses(problem: Record<string, unknown>) {
  return {
    '400': { description: 'Validation failed', content: { 'application/problem+json': { schema: problem } } },
    '401': { description: 'Authentication failed', content: { 'application/problem+json': { schema: problem } } },
    '403': { description: 'Forbidden', content: { 'application/problem+json': { schema: problem } } },
    '404': { description: 'Not found', content: { 'application/problem+json': { schema: problem } } },
    '409': { description: 'Conflict', content: { 'application/problem+json': { schema: problem } } },
    '429': { description: 'Rate limit exceeded', content: { 'application/problem+json': { schema: problem } } },
  }
}

function body(schema: z.ZodType, required = true) {
  return { required, content: { 'application/json': { schema: asJsonSchema(schema) } } }
}

function secured(summary: string, tags: string[], extra: Record<string, unknown> = {}) {
  return {
    summary,
    tags,
    security: [{ SessionCookie: [] }, { CsrfToken: [] }],
    ...extra,
  }
}

export function buildOpenApiSpec() {
  const problem = asJsonSchema(problemSchema)
  const health = asJsonSchema(healthResponseSchema)
  const ready = asJsonSchema(readyResponseSchema)
  const okResponse = (schema?: z.ZodType) => ({
    description: 'Successful operation',
    ...(schema ? { content: { 'application/json': { schema: asJsonSchema(schema) } } } : {}),
  })
  const errors = problemResponses(problem)

  return {
    openapi: '3.1.0',
    info: {
      title: 'Eyadaty Pro API',
      version: 'v1',
      description:
        'Phase 3 identity foundation, Phase 4 platform management, Phase 5 tenant clinic administration, Phase 6 clinical core, Phase 7 medical records, and Phase 8 prescriptions, verified lab results and patient portal. Tenant lifecycle, subscriptions, staff/doctor administration, patient registration, appointments, encounters, diagnoses, allergies, real/demo observations, metadata-only document links, prescriptions, lab orders/results, the patient medical file, and patient-portal reads are tenant-scoped and server-enforced. History is append-only and clinical records are immutable after sign/verify. Contraindication checks are narrow allergy-name checks and report clear/conflict/unknown honestly. Document links expose no download URL because no private storage provider is configured. Portal billing is an explicit empty state. Phase 9 adds a provider-neutral billing foundation: subscription invoices, verified-event idempotency, refund ledger, expiry/renewal jobs and a notification outbox. No concrete payment provider, checkout, live charge, card data or delivery transport is exposed before D-19. No impersonation, SMS/email integration, or external drug database is exposed.',
    },
    servers: [{ url: '/api/v1', description: 'Version 1' }],
    paths: {
      '/health': {
        get: {
          operationId: 'getHealth',
          summary: 'Liveness probe',
          description: 'Reports process liveness without checking dependencies or exposing configuration.',
          tags: ['system'],
          responses: {
            '200': { description: 'Service is live', content: { 'application/json': { schema: health } } },
            '429': { description: 'Rate limit exceeded', content: { 'application/problem+json': { schema: problem } } },
            '500': { description: 'Internal error', content: { 'application/problem+json': { schema: problem } } },
          },
        },
      },
      '/ready': {
        get: {
          operationId: 'getReadiness',
          summary: 'Readiness probe',
          description: 'Checks required dependencies with safe, non-sensitive status values.',
          tags: ['system'],
          responses: {
            '200': { description: 'Service is ready', content: { 'application/json': { schema: ready } } },
            '503': { description: 'Service is degraded', content: { 'application/json': { schema: ready } } },
            '429': { description: 'Rate limit exceeded', content: { 'application/problem+json': { schema: problem } } },
          },
        },
      },
      '/openapi.json': {
        get: { operationId: 'getOpenApi', summary: 'OpenAPI document', tags: ['system'], responses: { '200': okResponse() } },
      },
      '/auth/csrf': {
        get: {
          operationId: 'getCsrfToken',
          summary: 'Issue CSRF cookie for browser clients',
          tags: ['auth'],
          responses: { '200': okResponse() },
        },
      },
      '/auth/login': {
        post: {
          operationId: 'login',
          summary: 'Authenticate with password',
          description:
            'Generic errors are returned for unknown identifiers and wrong passwords. Enrolled MFA accounts receive a challenge instead of a session cookie.',
          tags: ['auth'],
          requestBody: body(loginBodySchema),
          responses: {
            '200': {
              description: 'Authenticated or MFA challenge issued',
              content: { 'application/json': { schema: asJsonSchema(loginResponseSchema) } },
            },
            ...errors,
          },
        },
      },
      '/auth/mfa/verify': {
        post: {
          operationId: 'verifyMfa',
          summary: 'Complete an MFA challenge',
          tags: ['auth'],
          requestBody: body(mfaVerifyBodySchema),
          responses: { '200': okResponse(), ...errors },
        },
      },
      '/auth/mfa/totp/enroll': {
        post: {
          ...secured('Start TOTP enrollment', ['auth', 'mfa']),
          operationId: 'enrollTotp',
          responses: { '200': okResponse(), ...errors },
        },
      },
      '/auth/mfa/totp/activate': {
        post: {
          ...secured('Activate TOTP after verifying a code', ['auth', 'mfa']),
          operationId: 'activateTotp',
          requestBody: body(totpActivateBodySchema),
          responses: { '200': okResponse(), ...errors },
        },
      },
      '/auth/mfa/recovery-codes': {
        post: {
          ...secured('Regenerate one-time recovery codes', ['auth', 'mfa']),
          operationId: 'regenerateRecoveryCodes',
          responses: { '200': okResponse(), ...errors },
        },
      },
      '/auth/logout': {
        post: {
          operationId: 'logout',
          summary: 'Revoke the current session',
          tags: ['auth'],
          responses: { '200': okResponse(), ...errors },
        },
      },
      '/auth/logout-all': {
        post: {
          ...secured('Revoke every session for the current user', ['auth']),
          operationId: 'logoutAll',
          responses: { '200': okResponse(), ...errors },
        },
      },
      '/auth/me': {
        get: {
          ...secured('Read the authenticated identity', ['auth']),
          operationId: 'getMe',
          responses: {
            '200': { description: 'Current identity', content: { 'application/json': { schema: asJsonSchema(meResponseSchema) } } },
            ...errors,
          },
        },
      },
      '/auth/me/tenants': {
        get: {
          ...secured('List server-derived tenant memberships', ['auth']),
          operationId: 'getMyTenants',
          responses: { '200': okResponse(), ...errors },
        },
      },
      '/auth/me/permissions': {
        get: {
          ...secured('List effective permissions', ['auth']),
          operationId: 'getMyPermissions',
          responses: { '200': okResponse(), ...errors },
        },
      },
      '/auth/tenant': {
        post: {
          ...secured('Select an active tenant from verified memberships', ['auth', 'tenancy']),
          operationId: 'selectTenant',
          requestBody: body(tenantSelectBodySchema, false),
          responses: { '200': okResponse(), ...errors },
        },
      },
      '/auth/sessions': {
        get: {
          ...secured('List current user sessions', ['auth', 'sessions']),
          operationId: 'listSessions',
          responses: {
            '200': { description: 'Sessions', content: { 'application/json': { schema: asJsonSchema(sessionListSchema) } } },
            ...errors,
          },
        },
      },
      '/auth/sessions/{sessionId}': {
        delete: {
          ...secured('Revoke one session', ['auth', 'sessions']),
          operationId: 'revokeSession',
          parameters: [
            { in: 'path', name: 'sessionId', required: true, schema: { type: 'string', format: 'uuid' } },
          ],
          responses: { '200': okResponse(), ...errors },
        },
      },
      '/portal/auth/otp/request': {
        post: {
          operationId: 'requestPortalOtp',
          summary: 'Request a patient-portal OTP (requires a configured delivery provider)',
          tags: ['portal'],
          requestBody: body(otpRequestBodySchema),
          responses: { '202': okResponse(), '503': { description: 'OTP delivery not configured', content: { 'application/problem+json': { schema: problem } } }, ...errors },
        },
      },
      '/portal/auth/otp/verify': {
        post: {
          operationId: 'verifyPortalOtp',
          summary: 'Verify a patient-portal OTP',
          tags: ['portal'],
          requestBody: body(otpVerifyBodySchema),
          responses: { '200': okResponse(), ...errors },
        },
      },
      '/portal/me': {
        get: {
          ...secured('Read verified patient-portal access only', ['portal']),
          operationId: 'getPortalMe',
          responses: { '200': okResponse(), ...errors },
        },
      },
      '/portal/patients/{patientId}/summary': {
        get: {
          ...secured('Read the portal patient summary from server-verified access', ['portal']),
          operationId: 'getPortalSummary',
          parameters: [uuidParam('patientId')],
          responses: { '200': okResponse(portalSummaryResponseSchema), ...errors },
        },
      },
      '/portal/patients/{patientId}/instructions': {
        get: {
          ...secured('Read current instructions from signed encounters only', ['portal']),
          operationId: 'listPortalInstructions',
          parameters: [uuidParam('patientId')],
          responses: {
            '200': okResponse(z.object({ items: z.array(portalInstructionSchema) })),
            ...errors,
          },
        },
      },
      '/portal/patients/{patientId}/prescriptions': {
        get: {
          ...secured('Read signed, non-void prescriptions only', ['portal']),
          operationId: 'listPortalPrescriptions',
          parameters: [uuidParam('patientId')],
          responses: {
            '200': okResponse(z.object({ items: z.array(portalPrescriptionSchema) })),
            ...errors,
          },
        },
      },
      '/portal/patients/{patientId}/labs': {
        get: {
          ...secured('Read verified laboratory results only', ['portal']),
          operationId: 'listPortalLabResults',
          parameters: [uuidParam('patientId')],
          responses: {
            '200': okResponse(z.object({ items: z.array(portalLabResultSchema) })),
            ...errors,
          },
        },
      },
      '/portal/patients/{patientId}/messages': {
        get: {
          ...secured('Read portal messages for the authorized patient', ['portal']),
          operationId: 'listPortalMessages',
          parameters: [uuidParam('patientId')],
          responses: {
            '200': okResponse(z.object({ items: z.array(portalMessageSchema) })),
            ...errors,
          },
        },
        post: {
          ...secured('Send a patient message to the clinic', ['portal']),
          operationId: 'sendPortalMessage',
          parameters: [uuidParam('patientId')],
          requestBody: body(portalMessageBodySchema),
          responses: { '201': okResponse(portalMessageSchema), ...errors },
        },
      },
      '/portal/patients/{patientId}/billing': {
        get: {
          ...secured('Read the honest empty portal billing state', ['portal']),
          operationId: 'getPortalBilling',
          parameters: [uuidParam('patientId')],
          responses: { '200': okResponse(portalBillingResponseSchema), ...errors },
        },
      },
      '/platform/context': {
        get: {
          ...secured('Platform-only context', ['platform']),
          operationId: 'getPlatformContext',
          responses: { '200': okResponse(), ...errors },
        },
      },
      '/platform/dashboard': {
        get: {
          ...secured('Platform metrics derived from database state', ['platform']),
          operationId: 'getPlatformDashboard',
          description: 'Counts clinics and subscriptions only. No tenant clinical or patient data is included.',
          responses: { '200': okResponse(), ...errors },
        },
      },
      '/platform/plans': {
        get: {
          ...secured('List subscription plans', ['platform', 'plans']),
          operationId: 'listPlans',
          parameters: listParameters(),
          responses: {
            '200': {
              description: 'Plans',
              content: { 'application/json': { schema: asJsonSchema(paginatedSchema(planResponseSchema)) } },
            },
            ...errors,
          },
        },
        post: {
          ...secured('Create a subscription plan', ['platform', 'plans']),
          operationId: 'createPlan',
          requestBody: body(createPlanBodySchema),
          responses: { '201': okResponse(), ...errors },
        },
      },
      '/platform/plans/{id}': {
        patch: {
          ...secured('Update plan fields or archive a plan', ['platform', 'plans']),
          operationId: 'updatePlan',
          parameters: [uuidParam('id')],
          requestBody: body(updatePlanBodySchema),
          responses: { '200': okResponse(), ...errors },
        },
      },
      '/platform/tenants': {
        get: {
          ...secured('List tenants with server-side search, filter, and pagination', ['platform', 'tenants']),
          operationId: 'listTenants',
          parameters: listParameters(true),
          responses: {
            '200': {
              description: 'Tenants',
              content: { 'application/json': { schema: asJsonSchema(paginatedSchema(tenantResponseSchema)) } },
            },
            ...errors,
          },
        },
        post: {
          ...secured('Create and provision a tenant atomically', ['platform', 'tenants']),
          operationId: 'createTenant',
          description: 'Creates the tenant, main branch, default settings, and a trial subscription in one transaction. A duplicate slug is rejected.',
          requestBody: body(createTenantBodySchema),
          responses: { '201': okResponse(), ...errors },
        },
      },
      '/platform/tenants/{tenantId}': {
        get: {
          ...secured('Read tenant details', ['platform', 'tenants']),
          operationId: 'getTenant',
          parameters: [uuidParam('tenantId')],
          responses: {
            '200': {
              description: 'Tenant detail',
              content: { 'application/json': { schema: asJsonSchema(tenantResponseSchema) } },
            },
            ...errors,
          },
        },
        patch: {
          ...secured('Update permitted tenant information', ['platform', 'tenants']),
          operationId: 'updateTenant',
          parameters: [uuidParam('tenantId')],
          requestBody: body(updateTenantBodySchema),
          responses: { '200': okResponse(), ...errors },
        },
      },
      '/platform/tenants/{tenantId}/status': {
        post: {
          ...secured('Activate or suspend a tenant with an audited reason', ['platform', 'tenants']),
          operationId: 'changeTenantStatus',
          parameters: [uuidParam('tenantId')],
          requestBody: body(changeTenantStatusBodySchema),
          responses: { '200': okResponse(), ...errors },
        },
      },
      '/platform/tenants/{tenantId}/owner-clinician': {
        post: {
          ...secured('Enable or disable the platform-controlled owner-clinician capability', ['platform', 'tenants']),
          operationId: 'setOwnerClinician',
          description:
            'Changes tenants.owner_clinician_enabled only. An active tenant_owner then resolves clinical permissions through the shared resolver; role_permissions are not changed. Requires an audited reason and records the actor, timestamp, and previous/new values.',
          parameters: [uuidParam('tenantId')],
          requestBody: body(setOwnerClinicianBodySchema),
          responses: { '200': okResponse(), ...errors },
        },
      },
      '/platform/owners': {
        post: {
          ...secured('Provision a clinic owner without a temporary password', ['platform', 'tenants']),
          operationId: 'provisionOwner',
          description: 'Returns a single-use activation token to the authenticated platform admin. The token hash is stored; the plaintext token is never stored or logged. Delivery to the invitee must use an approved out-of-band channel.',
          requestBody: body(createOwnerBodySchema),
          responses: { '201': okResponse(), ...errors },
        },
      },
      '/platform/owners/activate': {
        post: {
          operationId: 'activateOwner',
          summary: 'Redeem a one-time clinic-owner activation token and set a password',
          description: 'Public token redemption. The token is a body field, never a URL or session token. No password or token is logged.',
          tags: ['platform', 'tenants'],
          requestBody: body(activateOwnerBodySchema),
          responses: { '200': okResponse(), ...errors },
        },
      },
      '/platform/subscriptions': {
        get: {
          ...secured('List tenant subscriptions', ['platform', 'subscriptions']),
          operationId: 'listSubscriptions',
          parameters: listParameters(),
          responses: {
            '200': {
              description: 'Subscriptions',
              content: { 'application/json': { schema: asJsonSchema(paginatedSchema(subscriptionResponseSchema)) } },
            },
            ...errors,
          },
        },
      },
      '/platform/tenants/{tenantId}/subscriptions': {
        get: {
          ...secured('List subscriptions for one tenant', ['platform', 'subscriptions']),
          operationId: 'listTenantSubscriptions',
          parameters: [uuidParam('tenantId'), ...listParameters()],
          responses: {
            '200': {
              description: 'Tenant subscriptions',
              content: { 'application/json': { schema: asJsonSchema(paginatedSchema(subscriptionResponseSchema)) } },
            },
            ...errors,
          },
        },
        post: {
          ...secured('Assign or replace a tenant subscription plan', ['platform', 'subscriptions']),
          operationId: 'createSubscription',
          description: 'No payment is recorded or implied. Replacing the current subscription cancels the old one and appends history.',
          parameters: [uuidParam('tenantId')],
          requestBody: body(createSubscriptionBodySchema),
          responses: { '201': okResponse(), ...errors },
        },
      },
      '/platform/tenants/{tenantId}/subscriptions/history': {
        get: {
          ...secured('Read append-only subscription history for a tenant', ['platform', 'subscriptions']),
          operationId: 'listTenantSubscriptionHistory',
          parameters: [uuidParam('tenantId')],
          responses: { '200': okResponse(), ...errors },
        },
      },
      '/platform/subscriptions/{subscriptionId}/status': {
        post: {
          ...secured('Apply a validated subscription state transition', ['platform', 'subscriptions']),
          operationId: 'changeSubscriptionStatus',
          parameters: [uuidParam('subscriptionId')],
          requestBody: body(changeSubscriptionStatusBodySchema),
          responses: { '200': okResponse(), ...errors },
        },
      },
      '/platform/subscriptions/{subscriptionId}/history': {
        get: {
          ...secured('Read the append-only subscription history', ['platform', 'subscriptions']),
          operationId: 'getSubscriptionHistory',
          parameters: [uuidParam('subscriptionId')],
          responses: { '200': okResponse(), ...errors },
        },
      },
      '/platform/users': {
        get: {
          ...secured('List platform and tenant accounts without secrets', ['platform', 'users']),
          operationId: 'listPlatformUsers',
          parameters: [
            ...listParameters(),
            { in: 'query', name: 'scope', schema: { type: 'string', enum: ['all', 'platform', 'tenant'] } },
            { in: 'query', name: 'tenantId', schema: { type: 'string', format: 'uuid' } },
          ],
          responses: {
            '200': {
              description: 'Accounts',
              content: { 'application/json': { schema: asJsonSchema(paginatedSchema(userResponseSchema)) } },
            },
            ...errors,
          },
        },
      },
      '/platform/users/{id}': {
        get: {
          ...secured('Read permitted account information', ['platform', 'users']),
          operationId: 'getPlatformUser',
          parameters: [uuidParam('id')],
          responses: {
            '200': {
              description: 'Account detail',
              content: { 'application/json': { schema: asJsonSchema(userResponseSchema) } },
            },
            ...errors,
          },
        },
      },
      '/platform/users/{id}/status': {
        post: {
          ...secured('Activate or suspend an account and revoke sessions on suspension', ['platform', 'users']),
          operationId: 'changePlatformUserStatus',
          parameters: [uuidParam('id')],
          requestBody: body(changeUserStatusBodySchema),
          responses: { '200': okResponse(), ...errors },
        },
      },
      '/platform/audit': {
        get: {
          ...secured('Read platform audit records', ['platform', 'audit']),
          operationId: 'listPlatformAudit',
          parameters: listParameters(),
          responses: { '200': okResponse(), ...errors },
        },
      },
      '/tenant/context': {
        get: {
          ...secured('Tenant context for an active selected membership', ['tenancy']),
          operationId: 'getTenantContext',
          responses: { '200': okResponse(), ...errors },
        },
      },
      '/tenant/settings': {
        get: {
          ...secured('View the clinic profile and editable settings', ['tenant', 'settings']),
          operationId: 'getClinicSettings',
          responses: { '200': okResponse(), ...errors },
        },
        patch: {
          ...secured('Edit permitted clinic profile, contact, branding, hours, and preferences', [
            'tenant',
            'settings',
          ]),
          operationId: 'updateClinicSettings',
          requestBody: body(updateSettingsBodySchema),
          responses: { '200': okResponse(), ...errors },
        },
      },
      '/tenant/branches': {
        get: {
          ...secured('List and search tenant branches', ['tenant', 'branches']),
          operationId: 'listBranches',
          parameters: tenantListParameters(true),
          responses: { '200': okResponse(), ...errors },
        },
        post: {
          ...secured('Create a branch with a tenant-unique identifier', ['tenant', 'branches']),
          operationId: 'createBranch',
          requestBody: body(createBranchBodySchema),
          responses: { '201': okResponse(), ...errors },
        },
      },
      '/tenant/branches/{id}': {
        get: {
          ...secured('Read branch detail with departments and staff count', ['tenant', 'branches']),
          operationId: 'getBranch',
          parameters: [uuidParam('id')],
          responses: { '200': okResponse(), ...errors },
        },
        patch: {
          ...secured('Edit branch information', ['tenant', 'branches']),
          operationId: 'updateBranch',
          parameters: [uuidParam('id')],
          requestBody: body(updateBranchBodySchema),
          responses: { '200': okResponse(), ...errors },
        },
      },
      '/tenant/branches/{id}/status': {
        post: {
          ...secured('Activate or deactivate a branch; the main branch cannot be closed', ['tenant', 'branches']),
          operationId: 'changeBranchStatus',
          parameters: [uuidParam('id')],
          requestBody: body(changeBranchStatusBodySchema),
          responses: { '200': okResponse(), ...errors },
        },
      },
      '/tenant/branches/{branchId}/departments': {
        post: {
          ...secured('Assign an active department to a branch', ['tenant', 'branches', 'departments']),
          operationId: 'assignDepartmentToBranch',
          parameters: [uuidParam('branchId')],
          requestBody: body(assignBodySchema),
          responses: { '200': okResponse(), ...errors },
        },
      },
      '/tenant/branches/{branchId}/staff': {
        post: {
          ...secured('Assign an active staff membership to a branch', ['tenant', 'branches', 'staff']),
          operationId: 'assignStaffToBranch',
          parameters: [uuidParam('branchId')],
          requestBody: body(assignBodySchema),
          responses: { '200': okResponse(), ...errors },
        },
      },
      '/tenant/departments': {
        get: {
          ...secured('List and search departments', ['tenant', 'departments']),
          operationId: 'listDepartments',
          parameters: tenantListParameters(true),
          responses: { '200': okResponse(), ...errors },
        },
        post: {
          ...secured('Create a department in the tenant and optional branch', ['tenant', 'departments']),
          operationId: 'createDepartment',
          requestBody: body(createDepartmentBodySchema),
          responses: { '201': okResponse(), ...errors },
        },
      },
      '/tenant/departments/{id}': {
        get: {
          ...secured('Read department detail', ['tenant', 'departments']),
          operationId: 'getDepartment',
          parameters: [uuidParam('id')],
          responses: { '200': okResponse(), ...errors },
        },
        patch: {
          ...secured('Edit department information and branch association', ['tenant', 'departments']),
          operationId: 'updateDepartment',
          parameters: [uuidParam('id')],
          requestBody: body(updateDepartmentBodySchema),
          responses: { '200': okResponse(), ...errors },
        },
      },
      '/tenant/departments/{id}/status': {
        post: {
          ...secured('Activate or deactivate a department without deleting historical references', [
            'tenant',
            'departments',
          ]),
          operationId: 'changeDepartmentStatus',
          parameters: [uuidParam('id')],
          requestBody: body(changeDepartmentStatusBodySchema),
          responses: { '200': okResponse(), ...errors },
        },
      },
      '/tenant/staff': {
        get: {
          ...secured('Paginated staff directory with role, status, branch, and department filters', [
            'tenant',
            'staff',
          ]),
          operationId: 'listStaff',
          parameters: tenantListParameters(true),
          responses: { '200': okResponse(), ...errors },
        },
      },
      '/tenant/staff/invitations': {
        post: {
          ...secured('Invite an approved tenant role and return a one-time activation token', [
            'tenant',
            'staff',
          ]),
          operationId: 'inviteStaff',
          requestBody: body(createInvitationBodySchema),
          responses: { '201': okResponse(), ...errors },
        },
      },
      '/tenant/staff/invitations/activate': {
        post: {
          operationId: 'activateStaffInvitation',
          summary: 'Redeem a one-time staff activation token and set an initial password',
          description: 'The token is hashed at rest and is never stored or returned again. No temporary password is issued.',
          tags: ['tenant', 'staff'],
          requestBody: body(activateStaffBodySchema),
          responses: { '200': okResponse(), ...errors },
        },
      },
      '/tenant/staff/{membershipId}': {
        get: {
          ...secured('Read permitted staff detail including permission overrides', ['tenant', 'staff']),
          operationId: 'getStaffMember',
          parameters: [uuidParam('membershipId')],
          responses: { '200': okResponse(), ...errors },
        },
        patch: {
          ...secured('Edit staff role, branch, department, job title, or status without escalation', [
            'tenant',
            'staff',
          ]),
          operationId: 'updateStaffMember',
          parameters: [uuidParam('membershipId')],
          requestBody: body(updateStaffBodySchema),
          responses: { '200': okResponse(), ...errors },
        },
      },
      '/tenant/staff/{membershipId}/status': {
        post: {
          ...secured('Activate or suspend a staff membership', ['tenant', 'staff']),
          operationId: 'changeStaffStatus',
          parameters: [uuidParam('membershipId')],
          requestBody: body(changeStaffStatusBodySchema),
          responses: { '200': okResponse(), ...errors },
        },
      },
      '/tenant/staff/{membershipId}/revoke': {
        post: {
          ...secured('Revoke clinic access and tenant-scoped sessions', ['tenant', 'staff']),
          operationId: 'revokeStaffAccess',
          parameters: [uuidParam('membershipId')],
          requestBody: body(revokeStaffBodySchema),
          responses: { '200': okResponse(), ...errors },
        },
      },
      '/tenant/roles': {
        get: {
          ...secured('List system tenant roles and their permission codes', ['tenant', 'roles']),
          operationId: 'listTenantRoles',
          responses: { '200': okResponse(), ...errors },
        },
      },
      '/tenant/permissions': {
        get: {
          ...secured('List tenant-scoped permission codes', ['tenant', 'roles']),
          operationId: 'listTenantPermissions',
          responses: { '200': okResponse(), ...errors },
        },
      },
      '/tenant/staff/{membershipId}/permission-overrides': {
        post: {
          ...secured('Grant or deny a tenant permission only when the caller possesses it for grants', [
            'tenant',
            'roles',
          ]),
          operationId: 'setPermissionOverride',
          parameters: [uuidParam('membershipId')],
          requestBody: body(permissionOverrideBodySchema),
          responses: { '200': okResponse(), ...errors },
        },
      },
      '/tenant/staff/{membershipId}/permission-overrides/{permissionCode}': {
        delete: {
          ...secured('Remove a tenant permission override', ['tenant', 'roles']),
          operationId: 'removePermissionOverride',
          parameters: [uuidParam('membershipId'), stringParam('permissionCode')],
          requestBody: body(removePermissionOverrideBodySchema),
          responses: { '200': okResponse(), ...errors },
        },
      },
      '/tenant/doctors': {
        get: {
          ...secured('List and search the tenant doctor directory', ['tenant', 'doctors']),
          operationId: 'listDoctors',
          parameters: tenantListParameters(true),
          responses: { '200': okResponse(), ...errors },
        },
        post: {
          ...secured('Create a tenant doctor profile', ['tenant', 'doctors']),
          operationId: 'createDoctor',
          requestBody: body(createDoctorBodySchema),
          responses: { '201': okResponse(), ...errors },
        },
      },
      '/tenant/doctors/{id}': {
        get: {
          ...secured('Read doctor detail', ['tenant', 'doctors']),
          operationId: 'getDoctor',
          parameters: [uuidParam('id')],
          responses: { '200': okResponse(), ...errors },
        },
        patch: {
          ...secured('Edit doctor information', ['tenant', 'doctors']),
          operationId: 'updateDoctor',
          parameters: [uuidParam('id')],
          requestBody: body(updateDoctorBodySchema),
          responses: { '200': okResponse(), ...errors },
        },
      },
      '/tenant/audit': {
        get: {
          ...secured('Read tenant-scoped clinic management audit records', ['tenant', 'audit']),
          operationId: 'listTenantAudit',
          parameters: tenantListParameters(),
          responses: { '200': okResponse(), ...errors },
        },
      },
      '/tenant/patients': {
        get: {
          ...secured('Search tenant patients by name, MRN, or phone', ['tenant', 'patients']),
          operationId: 'listPatients',
          parameters: listParameters(),
          responses: { '200': okResponse(patientListResponseSchema), ...errors },
        },
        post: {
          ...secured('Register a patient with a server-issued MRN and duplicate safety checks', ['tenant', 'patients']),
          operationId: 'createPatient',
          requestBody: body(createPatientBodySchema),
          responses: { '201': okResponse(patientSummarySchema), ...errors },
        },
      },
      '/tenant/patients/{id}': {
        get: {
          ...secured('Read patient demographics without exposing raw national ID or encrypted payloads', [
            'tenant',
            'patients',
          ]),
          operationId: 'getPatient',
          parameters: [uuidParam('id')],
          responses: { '200': okResponse(patientSummarySchema), ...errors },
        },
        patch: {
          ...secured('Update mutable patient demographics; MRN and identifier fields are ignored', [
            'tenant',
            'patients',
          ]),
          operationId: 'updatePatient',
          parameters: [uuidParam('id')],
          requestBody: body(updatePatientBodySchema),
          responses: { '200': okResponse(patientSummarySchema), ...errors },
        },
      },
      '/tenant/patients/{id}/status': {
        post: {
          ...secured('Activate or disable a patient without deleting history', ['tenant', 'patients']),
          operationId: 'changePatientStatus',
          parameters: [uuidParam('id')],
          requestBody: body(changePatientStatusBodySchema),
          responses: { '200': okResponse(patientStatusResponseSchema), ...errors },
        },
      },
      '/tenant/patients/{id}/timeline': {
        get: {
          ...secured('Read the permission-filtered clinical timeline for one patient', ['tenant', 'patients']),
          operationId: 'getPatientTimeline',
          parameters: [uuidParam('id')],
          responses: { '200': okResponse(timelineResponseSchema), ...errors },
        },
      },
      '/tenant/patients/{id}/record': {
        get: {
          ...secured('Read the assembled medical file with permission-filtered sections', ['tenant', 'patients']),
          operationId: 'getPatientRecord',
          parameters: [uuidParam('id')],
          responses: { '200': okResponse(patientRecordSchema), ...errors },
        },
      },
      '/tenant/patients/{id}/allergies': {
        get: {
          ...secured('Read allergy history with superseding versions', ['tenant', 'patients', 'allergies']),
          operationId: 'listAllergies',
          parameters: [uuidParam('id'), ...recordPagingParameters],
          responses: { '200': okResponse(allergyListResponseSchema), ...errors },
        },
        post: {
          ...secured('Record an allergy or an append-only correcting version', ['tenant', 'patients', 'allergies']),
          operationId: 'createAllergy',
          parameters: [uuidParam('id')],
          requestBody: body(createAllergyBodySchema),
          responses: { '201': okResponse(allergyDtoSchema), ...errors },
        },
      },
      '/tenant/allergies/{id}/verify': {
        post: {
          ...secured('Verify an allergy with a server timestamp and a recent authenticated session', [
            'tenant',
            'allergies',
          ]),
          operationId: 'verifyAllergy',
          parameters: [uuidParam('id')],
          requestBody: body(verifyAllergyBodySchema),
          responses: { '200': okResponse(allergyDtoSchema), ...errors },
        },
      },
      '/tenant/patients/{id}/observations': {
        get: {
          ...secured('Read recorded observations; sourceCode distinguishes real measurements from demo values', [
            'tenant',
            'patients',
            'vitals',
          ]),
          operationId: 'listObservations',
          parameters: [
            uuidParam('id'),
            ...recordPagingParameters,
            { in: 'query', name: 'encounterId', schema: { type: 'string', format: 'uuid' } },
            { in: 'query', name: 'sourceCode', schema: { type: 'string', enum: ['real', 'demo'] } },
          ],
          responses: { '200': okResponse(observationListResponseSchema), ...errors },
        },
      },
      '/tenant/observations': {
        post: {
          ...secured('Record a real or explicitly labelled demo observation', ['tenant', 'vitals']),
          operationId: 'createObservation',
          requestBody: body(createObservationBodySchema),
          responses: { '201': okResponse(observationDtoSchema), ...errors },
        },
      },
      '/tenant/patients/{id}/documents': {
        get: {
          ...secured('Read private document metadata; no download URL is returned', ['tenant', 'patients', 'documents']),
          operationId: 'listDocuments',
          parameters: [uuidParam('id'), ...recordPagingParameters],
          responses: { '200': okResponse(documentListResponseSchema), ...errors },
        },
        post: {
          ...secured('Register metadata-only private file storage and link it to a patient', [
            'tenant',
            'patients',
            'documents',
          ]),
          operationId: 'createDocument',
          parameters: [uuidParam('id')],
          requestBody: body(createDocumentBodySchema),
          responses: { '201': okResponse(patientDocumentDtoSchema), ...errors },
        },
      },
      '/tenant/appointments': {
        get: {
          ...secured('List appointments with date, patient, doctor, and status filters', ['tenant', 'appointments']),
          operationId: 'listAppointments',
          parameters: [
            ...listParameters(),
            { in: 'query', name: 'date', schema: { type: 'string', format: 'date' } },
            { in: 'query', name: 'patientId', schema: { type: 'string', format: 'uuid' } },
            { in: 'query', name: 'doctorId', schema: { type: 'string', format: 'uuid' } },
          ],
          responses: { '200': okResponse(appointmentListResponseSchema), ...errors },
        },
        post: {
          ...secured('Book an appointment with tenant-local time conversion and doctor conflict checks', [
            'tenant',
            'appointments',
          ]),
          operationId: 'createAppointment',
          requestBody: body(createAppointmentBodySchema),
          responses: { '201': okResponse(appointmentDetailSchema), ...errors },
        },
      },
      '/tenant/appointments/queue': {
        get: {
          ...secured('Read the daily appointment queue and status counts', ['tenant', 'appointments', 'queue']),
          operationId: 'getAppointmentQueue',
          parameters: [
            { in: 'query', name: 'date', schema: { type: 'string', format: 'date' } },
            { in: 'query', name: 'doctorId', schema: { type: 'string', format: 'uuid' } },
          ],
          responses: { '200': okResponse(appointmentListResponseSchema), ...errors },
        },
      },
      '/tenant/appointments/{id}': {
        get: {
          ...secured('Read appointment detail and status events; doctor access is object-scoped', [
            'tenant',
            'appointments',
          ]),
          operationId: 'getAppointment',
          parameters: [uuidParam('id')],
          responses: { '200': okResponse(appointmentDetailSchema), ...errors },
        },
        patch: {
          ...secured('Reschedule or reassign an appointment with optimistic version locking', [
            'tenant',
            'appointments',
          ]),
          operationId: 'updateAppointment',
          parameters: [uuidParam('id')],
          requestBody: body(updateAppointmentBodySchema),
          responses: { '200': okResponse(appointmentDetailSchema), ...errors },
        },
      },
      '/tenant/appointments/{id}/status': {
        post: {
          ...secured('Advance an appointment through its allowed workflow states', ['tenant', 'appointments']),
          operationId: 'changeAppointmentStatus',
          parameters: [uuidParam('id')],
          requestBody: body(appointmentStatusBodySchema),
          responses: { '200': okResponse(appointmentDetailSchema), ...errors },
        },
      },
      '/tenant/appointments/{id}/check-in': {
        post: {
          ...secured('Check in a patient and assign a tenant-scoped daily queue number', [
            'tenant',
            'appointments',
            'queue',
          ]),
          operationId: 'checkInAppointment',
          parameters: [uuidParam('id')],
          requestBody: body(checkInBodySchema),
          responses: { '200': okResponse(appointmentDetailSchema), ...errors },
        },
      },
      '/tenant/appointments/{id}/events': {
        get: {
          ...secured('Read the append-only appointment status event history', ['tenant', 'appointments']),
          operationId: 'listAppointmentEvents',
          parameters: [uuidParam('id')],
          responses: { '200': okResponse(z.array(appointmentStatusEventSchema)), ...errors },
        },
      },
      '/tenant/encounters': {
        get: {
          ...secured('List encounters with patient, doctor, date, and status filters', ['tenant', 'encounters']),
          operationId: 'listEncounters',
          parameters: [
            ...listParameters(),
            { in: 'query', name: 'patientId', schema: { type: 'string', format: 'uuid' } },
            { in: 'query', name: 'doctorId', schema: { type: 'string', format: 'uuid' } },
            { in: 'query', name: 'dateFrom', schema: { type: 'string', format: 'date' } },
            { in: 'query', name: 'dateTo', schema: { type: 'string', format: 'date' } },
          ],
          responses: { '200': okResponse(encounterListResponseSchema), ...errors },
        },
        post: {
          ...secured('Start an encounter from an appointment or directly for a patient', ['tenant', 'encounters']),
          operationId: 'createEncounter',
          requestBody: body(createEncounterBodySchema),
          responses: { '201': okResponse(encounterDetailSchema), ...errors },
        },
      },
      '/tenant/encounters/{id}': {
        get: {
          ...secured('Read an encounter with its current notes and diagnoses', ['tenant', 'encounters']),
          operationId: 'getEncounter',
          parameters: [uuidParam('id')],
          responses: { '200': okResponse(encounterDetailSchema), ...errors },
        },
      },
      '/tenant/encounters/{id}/draft': {
        patch: {
          ...secured('Edit an unsigned encounter draft', ['tenant', 'encounters']),
          operationId: 'updateEncounterDraft',
          parameters: [uuidParam('id')],
          requestBody: body(updateEncounterBodySchema),
          responses: { '200': okResponse(encounterDetailSchema), ...errors },
        },
      },
      '/tenant/encounters/{id}/sign': {
        post: {
          ...secured('Sign an encounter; signed encounters cannot be edited directly', ['tenant', 'encounters']),
          operationId: 'signEncounter',
          parameters: [uuidParam('id')],
          requestBody: body(signBodySchema),
          responses: { '200': okResponse(encounterDetailSchema), ...errors },
        },
      },
      '/tenant/encounters/{id}/notes': {
        post: {
          ...secured('Add a note or an explicit linked correction to a signed encounter', ['tenant', 'encounters']),
          operationId: 'addEncounterNote',
          parameters: [uuidParam('id')],
          requestBody: body(addNoteBodySchema),
          responses: { '200': okResponse(encounterDetailSchema), ...errors },
        },
      },
      '/tenant/encounters/{id}/diagnoses': {
        post: {
          ...secured('Record an ICD-10-formatted diagnosis or an explicit linked correction', [
            'tenant',
            'encounters',
            'diagnoses',
          ]),
          operationId: 'addDiagnosis',
          parameters: [uuidParam('id')],
          requestBody: body(addDiagnosisBodySchema),
          responses: { '200': okResponse(encounterDetailSchema), ...errors },
        },
      },
      '/tenant/medications': {
        get: {
          ...secured('List the tenant medication catalog used for catalog-linked prescriptions', [
            'tenant',
            'prescriptions',
          ]),
          operationId: 'listMedications',
          parameters: [
            ...recordPagingParameters,
            { in: 'query', name: 'search', schema: { type: 'string', maxLength: 120 } },
            { in: 'query', name: 'active', schema: { type: 'string', enum: ['all', 'active'], default: 'active' } },
          ],
          responses: { '200': okResponse(medicationListResponseSchema), ...errors },
        },
      },
      '/tenant/prescriptions': {
        get: {
          ...secured('List prescriptions with patient, prescriber, and status filters', ['tenant', 'prescriptions']),
          operationId: 'listPrescriptions',
          parameters: [
            ...listParameters(),
            { in: 'query', name: 'patientId', schema: { type: 'string', format: 'uuid' } },
            { in: 'query', name: 'encounterId', schema: { type: 'string', format: 'uuid' } },
          ],
          responses: { '200': okResponse(prescriptionListResponseSchema), ...errors },
        },
        post: {
          ...secured('Create a prescription draft from a signed encounter', ['tenant', 'prescriptions']),
          operationId: 'createPrescription',
          requestBody: body(createPrescriptionBodySchema),
          responses: { '201': okResponse(prescriptionDetailSchema), ...errors },
        },
      },
      '/tenant/prescriptions/{id}': {
        get: {
          ...secured('Read a prescription and its clinician-entered medication items', ['tenant', 'prescriptions']),
          operationId: 'getPrescription',
          parameters: [uuidParam('id')],
          responses: { '200': okResponse(prescriptionDetailSchema), ...errors },
        },
      },
      '/tenant/prescriptions/{id}/items': {
        post: {
          ...secured('Add a medication item to an unsigned prescription draft', ['tenant', 'prescriptions']),
          operationId: 'addPrescriptionItem',
          parameters: [uuidParam('id')],
          requestBody: body(addPrescriptionItemBodySchema),
          responses: { '200': okResponse(prescriptionDetailSchema), ...errors },
        },
      },
      '/tenant/prescriptions/{id}/contraindication-checks': {
        post: {
          ...secured(
            'Record a narrow allergy-conflict check (clear/conflict/unknown) for a draft prescription',
            ['tenant', 'prescriptions'],
          ),
          operationId: 'checkContraindication',
          parameters: [uuidParam('id')],
          requestBody: body(contraindicationCheckBodySchema),
          responses: { '201': okResponse(contraindicationCheckResponseSchema), ...errors },
        },
        get: {
          ...secured('List append-only contraindication decisions for a prescription', ['tenant', 'prescriptions']),
          operationId: 'listContraindicationChecks',
          parameters: [uuidParam('id')],
          responses: { '200': okResponse(contraindicationCheckListResponseSchema), ...errors },
        },
      },
      '/tenant/prescriptions/{id}/sign': {
        post: {
          ...secured(
            'Sign a prescription; signed prescriptions are immutable and a recorded allergy conflict blocks signing',
            ['tenant', 'prescriptions'],
          ),
          operationId: 'signPrescription',
          parameters: [uuidParam('id')],
          requestBody: body(signBodySchema),
          responses: { '200': okResponse(prescriptionDetailSchema), ...errors },
        },
      },
      '/tenant/prescriptions/{id}/amend': {
        post: {
          ...secured('Create a linked void, correction, completion, or discontinuation version', [
            'tenant',
            'prescriptions',
          ]),
          operationId: 'amendPrescription',
          parameters: [uuidParam('id')],
          requestBody: body(amendPrescriptionBodySchema),
          responses: { '200': okResponse(prescriptionDetailSchema), ...errors },
        },
      },
      '/tenant/lab-orders': {
        get: {
          ...secured('List lab orders with patient, encounter, and status filters', ['tenant', 'labs']),
          operationId: 'listLabOrders',
          parameters: [
            ...listParameters(),
            { in: 'query', name: 'patientId', schema: { type: 'string', format: 'uuid' } },
            { in: 'query', name: 'encounterId', schema: { type: 'string', format: 'uuid' } },
          ],
          responses: { '200': okResponse(labOrderListResponseSchema), ...errors },
        },
        post: {
          ...secured('Place a lab order without recording results', ['tenant', 'labs']),
          operationId: 'createLabOrder',
          requestBody: body(createLabOrderBodySchema),
          responses: { '201': okResponse(labOrderDetailSchema), ...errors },
        },
      },
      '/tenant/lab-orders/{id}': {
        get: {
          ...secured('Read a lab order and its append-only status events', ['tenant', 'labs']),
          operationId: 'getLabOrder',
          parameters: [uuidParam('id')],
          responses: { '200': okResponse(labOrderDetailSchema), ...errors },
        },
      },
      '/tenant/lab-orders/{id}/status': {
        post: {
          ...secured('Advance a lab order through allowed workflow states', ['tenant', 'labs']),
          operationId: 'changeLabOrderStatus',
          parameters: [uuidParam('id')],
          requestBody: body(changeLabOrderStatusBodySchema),
          responses: { '200': okResponse(labOrderDetailSchema), ...errors },
        },
      },
      '/tenant/lab-results': {
        get: {
          ...secured('List append-only lab results with patient, order, and status filters', ['tenant', 'labs']),
          operationId: 'listLabResults',
          parameters: [
            ...recordPagingParameters,
            { in: 'query', name: 'patientId', schema: { type: 'string', format: 'uuid' } },
            { in: 'query', name: 'labOrderId', schema: { type: 'string', format: 'uuid' } },
            { in: 'query', name: 'status', schema: { type: 'string', enum: ['preliminary', 'verified'] } },
          ],
          responses: { '200': okResponse(labResultListResponseSchema), ...errors },
        },
        post: {
          ...secured('Record a preliminary lab result; corrections insert superseding versions', ['tenant', 'labs']),
          operationId: 'createLabResult',
          requestBody: body(createLabResultBodySchema),
          responses: { '201': okResponse(labResultDtoSchema), ...errors },
        },
      },
      '/tenant/lab-results/{id}/verify': {
        post: {
          ...secured(
            'Verify a lab result through the transaction-local verification workflow; verified results are immutable',
            ['tenant', 'labs'],
          ),
          operationId: 'verifyLabResult',
          parameters: [uuidParam('id')],
          requestBody: body(verifyLabResultBodySchema),
          responses: { '200': okResponse(labResultDtoSchema), ...errors },
        },
      },
      '/billing/summary': {
        get: {
          ...secured('Read provider-neutral billing state for the current scope', ['billing']),
          operationId: 'getBillingSummary',
          description:
            'Platform owners see platform totals; tenant staff see only their active tenant. providerConfigured stays false until D-19 selects a concrete adapter.',
          responses: { '200': okResponse(billingSummarySchema), ...errors },
        },
      },
      '/billing/invoices': {
        get: {
          ...secured('List invoices visible to the current scope', ['billing']),
          operationId: 'listBillingInvoices',
          parameters: [
            { in: 'query', name: 'page', schema: { type: 'integer', minimum: 1, default: 1 } },
            { in: 'query', name: 'pageSize', schema: { type: 'integer', minimum: 1, maximum: 100, default: 10 } },
            { in: 'query', name: 'status', schema: asJsonSchema(billingListQuerySchema.shape.status) },
            { in: 'query', name: 'sort', schema: { type: 'string', enum: ['issued', 'amount', 'status'], default: 'issued' } },
            { in: 'query', name: 'order', schema: { type: 'string', enum: ['asc', 'desc'], default: 'desc' } },
            { in: 'query', name: 'tenantId', schema: { type: 'string', format: 'uuid' } },
            { in: 'query', name: 'currencyCode', schema: { type: 'string', pattern: '^[A-Z]{3}$' } },
            { in: 'query', name: 'from', schema: { type: 'string' } },
            { in: 'query', name: 'to', schema: { type: 'string' } },
          ],
          responses: { '200': okResponse(billingInvoiceListSchema), ...errors },
        },
        post: {
          ...secured('Issue an invoice from a subscription plan snapshot; amount is never client-supplied', [
            'billing',
            'platform',
          ]),
          operationId: 'createBillingInvoice',
          requestBody: body(createInvoiceBodySchema),
          responses: { '201': okResponse(billingInvoiceDetailSchema), ...errors },
        },
      },
      '/billing/invoices/{invoiceId}': {
        get: {
          ...secured('Read one invoice with its payment attempts and refunds', ['billing']),
          operationId: 'getBillingInvoice',
          parameters: [uuidParam('invoiceId')],
          responses: { '200': okResponse(billingInvoiceDetailSchema), ...errors },
        },
      },
      '/billing/invoices/{invoiceId}/checkout': {
        post: {
          ...secured('Begin checkout; fails closed with 503 until D-19 selects a provider', ['billing']),
          operationId: 'createBillingCheckout',
          parameters: [uuidParam('invoiceId')],
          requestBody: body(checkoutBodySchema),
          responses: {
            '200': okResponse(z.object({ providerCode: z.string(), checkoutId: z.string(), checkoutUrl: z.string() })),
            ...errors,
            '503': {
              description: 'Payment provider not configured',
              content: { 'application/problem+json': { schema: problem } },
            },
          },
        },
      },
      '/billing/subscriptions/expire': {
        post: {
          ...secured('Move overdue subscriptions to expired and queue notices', ['billing', 'subscriptions']),
          operationId: 'expireSubscriptions',
          responses: { '200': okResponse(z.object({ expired: z.number().int() })), ...errors },
        },
      },
      '/billing/subscriptions/generate-renewals': {
        post: {
          ...secured('Create renewal invoices for subscriptions expiring within seven days', ['billing', 'subscriptions']),
          operationId: 'generateRenewalInvoices',
          responses: {
            '200': okResponse(z.object({ scanned: z.number().int(), created: z.number().int() })),
            ...errors,
          },
        },
      },
      '/billing/subscriptions/{subscriptionId}/transition': {
        post: {
          ...secured('Apply an allowed subscription state transition with a reason', ['billing', 'subscriptions']),
          operationId: 'transitionSubscription',
          parameters: [uuidParam('subscriptionId')],
          requestBody: body(transitionSubscriptionBodySchema),
          responses: { '200': okResponse(subscriptionResponseSchema), ...errors },
        },
      },
      '/billing/notifications/process': {
        post: {
          ...secured(
            'Inspect the billing outbox; no notice is marked sent because no delivery transport is selected',
            ['billing'],
          ),
          operationId: 'processBillingNotifications',
          responses: {
            '200': okResponse(
              z.object({ scanned: z.number().int(), delivered: z.number().int(), unavailable: z.boolean() }),
            ),
            ...errors,
          },
        },
      },
      '/billing/refunds': {
        post: {
          ...secured('Request a verified-provider refund; fails closed with 503 until D-19', ['billing', 'platform']),
          operationId: 'requestBillingRefund',
          requestBody: body(refundBodySchema),
          responses: {
            '200': okResponse(z.object({ status: z.string(), providerRefundRef: z.string().optional() })),
            ...errors,
            '503': {
              description: 'Payment provider not configured',
              content: { 'application/problem+json': { schema: problem } },
            },
          },
        },
      },
      '/billing/revenue': {
        get: {
          ...secured('Paid revenue by currency, net of succeeded refunds', ['billing', 'platform']),
          operationId: 'getBillingRevenue',
          parameters: [
            { in: 'query', name: 'from', schema: { type: 'string' } },
            { in: 'query', name: 'to', schema: { type: 'string' } },
            { in: 'query', name: 'currencyCode', schema: { type: 'string', pattern: '^[A-Z]{3}$' } },
            { in: 'query', name: 'tenantId', schema: { type: 'string', format: 'uuid' } },
          ],
          responses: { '200': okResponse(billingRevenueSchema), ...errors },
        },
      },
      '/payments/webhooks/{providerCode}': {
        post: {
          summary: 'Provider webhook; authenticity is established only by the registered adapter',
          description:
            'Server-to-server endpoint with no browser session or CSRF token. The adapter verifies the raw bytes and signature before any state changes. Replayed event ids are processed once. Raw payloads are never stored; only a SHA-256 digest is kept.',
          tags: ['billing', 'webhooks'],
          parameters: [stringParam('providerCode')],
          requestBody: body(z.record(z.string(), z.unknown())),
          responses: {
            '200': okResponse(billingWebhookResultSchema),
            '400': { description: 'Rejected event or invalid payload', content: { 'application/problem+json': { schema: problem } } },
            '401': { description: 'Invalid signature', content: { 'application/problem+json': { schema: problem } } },
            '404': { description: 'Unknown provider', content: { 'application/problem+json': { schema: problem } } },
            '503': {
              description: 'Payment provider not configured',
              content: { 'application/problem+json': { schema: problem } },
            },
          },
        },
      },
    },
    components: {
      schemas: {
        HealthResponse: health,
        ReadyResponse: ready,
        Problem: problem,
        ClinicalTimelineEntry: asJsonSchema(clinicalTimelineEntrySchema),
        Allergy: asJsonSchema(allergyDtoSchema),
        Observation: asJsonSchema(observationDtoSchema),
        PatientDocument: asJsonSchema(patientDocumentDtoSchema),
        AllergyListQuery: asJsonSchema(allergyListQuerySchema),
        ObservationListQuery: asJsonSchema(observationListQuerySchema),
        DocumentListQuery: asJsonSchema(documentListQuerySchema),
        Medication: asJsonSchema(medicationDtoSchema),
        ContraindicationCheck: asJsonSchema(contraindicationCheckResponseSchema),
        LabResult: asJsonSchema(labResultDtoSchema),
        PortalSummary: asJsonSchema(portalSummaryResponseSchema),
        PortalInstruction: asJsonSchema(portalInstructionSchema),
        PortalPrescription: asJsonSchema(portalPrescriptionSchema),
        PortalLabResult: asJsonSchema(portalLabResultSchema),
        PortalMessage: asJsonSchema(portalMessageSchema),
        PortalBilling: asJsonSchema(portalBillingResponseSchema),
        BillingInvoice: asJsonSchema(billingInvoiceSchema),
        BillingAttempt: asJsonSchema(billingAttemptSchema),
        BillingRefund: asJsonSchema(billingRefundSchema),
        BillingInvoiceDetail: asJsonSchema(billingInvoiceDetailSchema),
        BillingInvoiceList: asJsonSchema(billingInvoiceListSchema),
        BillingSummary: asJsonSchema(billingSummarySchema),
        BillingRevenue: asJsonSchema(billingRevenueSchema),
        BillingWebhookResult: asJsonSchema(billingWebhookResultSchema),
        BillingListQuery: asJsonSchema(billingListQuerySchema),
        BillingRevenueQuery: asJsonSchema(revenueQuerySchema),
      },
      securitySchemes: {
        SessionCookie: {
          type: 'apiKey',
          in: 'cookie',
          name: 'eyadaty_session',
          description: 'Opaque session token in an HttpOnly cookie. Production uses the __Host- prefix.',
        },
        CsrfToken: {
          type: 'apiKey',
          in: 'header',
          name: 'X-CSRF-Token',
          description: 'Signed CSRF token issued by GET /auth/csrf; required for mutating requests.',
        },
      },
    },
    tags: [
      { name: 'system', description: 'Infrastructure endpoints' },
      { name: 'auth', description: 'Identity, sessions, and MFA' },
      { name: 'mfa', description: 'TOTP enrollment and recovery' },
      { name: 'sessions', description: 'Session inspection and revocation' },
      { name: 'tenancy', description: 'Server-derived tenant membership context' },
      { name: 'platform', description: 'Platform-only management and audit' },
      { name: 'plans', description: 'Subscription plans and limits' },
      { name: 'tenants', description: 'Tenant lifecycle and clinic-owner provisioning' },
      { name: 'subscriptions', description: 'Tenant subscriptions and append-only history' },
      { name: 'users', description: 'Platform and tenant account administration' },
      { name: 'audit', description: 'Platform and tenant audit records' },
      { name: 'portal', description: 'Patient portal identity foundation' },
      { name: 'tenant', description: 'Tenant-scoped clinic administration' },
      { name: 'settings', description: 'Clinic profile and operational preferences' },
      { name: 'branches', description: 'Tenant branches and assignments' },
      { name: 'departments', description: 'Tenant departments and branch associations' },
      { name: 'staff', description: 'Tenant staff invitations, memberships, and directory' },
      { name: 'doctors', description: 'Tenant doctor directory' },
      { name: 'roles', description: 'Tenant roles and permission overrides' },
      { name: 'patients', description: 'Tenant patient registration and medical file' },
      { name: 'appointments', description: 'Booking, queue, and appointment workflow' },
      { name: 'queue', description: 'Daily check-in queue operations' },
      { name: 'encounters', description: 'Clinical encounters and signed notes' },
      { name: 'diagnoses', description: 'Tenant-scoped clinical diagnoses' },
      { name: 'prescriptions', description: 'Draft, signed, and amended prescriptions' },
      { name: 'labs', description: 'Lab-order workflow without results' },
      { name: 'allergies', description: 'Append-only allergy history with verifier timestamps' },
      { name: 'vitals', description: 'Real or explicitly labelled demo observations' },
      { name: 'documents', description: 'Metadata-only private document links' },
      { name: 'billing', description: 'Provider-neutral invoices, subscriptions, refunds and notices' },
      { name: 'webhooks', description: 'Adapter-verified provider events with idempotency ledger' },
    ],
  }
}

export type OpenApiSpec = ReturnType<typeof buildOpenApiSpec>

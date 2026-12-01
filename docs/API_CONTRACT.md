# API contract (Phases 6, 7, 8 and Phase 9 foundation)

Base path: `/api/v1`. All browser endpoints use the shared session cookie + CSRF header (`x-csrf-token`) and return `application/problem+json` on errors with `{ type, title, status, code, message, traceId, fieldErrors[] }`. The provider webhook route is the only CSRF-exempt endpoint; authenticity comes from adapter signature verification over raw bytes. Times are ISO-8601 UTC strings unless a field is explicitly a clinic-local `YYYY-MM-DDTHH:mm` input. This document covers the Phase 6 API after `0008`, Phase 7 after `0009`, Phase 8 after `0010`, the provider-neutral Phase 9 billing foundation after `0011`, and the Phase 10 hardening after `0012`. The generated OpenAPI document is authoritative for every field; no new endpoint was added by Phase 10.

## 1. Endpoint map

| Resource | Operations |
| --- | --- |
| Patients | `GET/POST /tenant/patients`, `GET/PATCH /tenant/patients/:id`, `POST /tenant/patients/:id/status`, `GET /tenant/patients/:id/timeline`, `GET /tenant/patients/:id/record` |
| Appointments | `GET/POST /tenant/appointments`, `GET /tenant/appointments/queue`, `GET/PATCH /tenant/appointments/:id`, `POST /tenant/appointments/:id/status`, `POST /tenant/appointments/:id/check-in`, `GET /tenant/appointments/:id/events` |
| Encounters | `GET/POST /tenant/encounters`, `GET /tenant/encounters/:id`, `PATCH /tenant/encounters/:id/draft`, `POST /tenant/encounters/:id/sign`, `POST /tenant/encounters/:id/notes`, `POST /tenant/encounters/:id/diagnoses` |
| Prescriptions | `GET/POST /tenant/prescriptions`, `GET /tenant/prescriptions/:id`, `POST /tenant/prescriptions/:id/items`, `GET/POST /tenant/prescriptions/:id/contraindication-checks`, `POST /tenant/prescriptions/:id/sign`, `POST /tenant/prescriptions/:id/amend` |
| Medication catalog | `GET /tenant/medications` |
| Lab orders | `GET/POST /tenant/lab-orders`, `GET /tenant/lab-orders/:id`, `POST /tenant/lab-orders/:id/status` |
| Lab results | `GET/POST /tenant/lab-results`, `POST /tenant/lab-results/:id/verify` |
| Allergies | `GET/POST /tenant/patients/:id/allergies`, `POST /tenant/allergies/:id/verify` |
| Observations | `GET /tenant/patients/:id/observations`, `POST /tenant/observations` |
| Documents | `GET/POST /tenant/patients/:id/documents` |
| Patient portal | `POST /portal/auth/otp/request`, `POST /portal/auth/otp/verify`, `GET /portal/me`, `GET /portal/patients/:patientId/{summary,instructions,prescriptions,labs,messages,billing}`, `POST /portal/patients/:patientId/messages` |
| Billing (Phase 9) | `GET /billing/summary`, `GET/POST /billing/invoices`, `GET /billing/invoices/:invoiceId`, `POST /billing/invoices/:invoiceId/checkout`, `POST /billing/subscriptions/expire`, `POST /billing/subscriptions/generate-renewals`, `POST /billing/subscriptions/:subscriptionId/transition`, `POST /billing/notifications/process`, `POST /billing/refunds`, `GET /billing/revenue`, `POST /payments/webhooks/:providerCode` |

There are intentionally **no** clinical `DELETE` endpoints. See [`SECURITY.md`](SECURITY.md) for permissions, ownership, allergy-verification and signing step-up rules.

## 2. Canonical patient timeline

`GET /tenant/patients/:id/timeline` returns a JSON array of entries with exactly this shape:

```json
{ "kind": "appointment | note | diagnosis | prescription | lab_order | allergy | observation | document",
  "id": "uuid",
  "at": "2026-11-27T10:30:00.000Z",
  "label": "status | note_type | ICD-10 code or description | severity_code | source_code | category_code" }
```

- `kind` identifies the source table; `id` is that row's UUID; `at` is the source event time in UTC; `label` is a short status/type/code label, not a free-text clinical body.
- Entries are newest first and limited to 50.
- `kind` values are filtered by the caller's permissions: `appointment` needs `tenant.appointments.read`, `note`/`diagnosis` need `tenant.encounters.read`, `prescription` needs `tenant.prescriptions.read`, `lab_order` needs `tenant.labs.read`, `allergy`/`document` need `tenant.patients.read`, `observation` needs `tenant.encounters.read` or `tenant.vitals.record`.
- The same canonical array is exposed as `timeline` inside the patient record response. Do not add ad-hoc timeline fields; extend this schema deliberately.

## 3. Clinical DTOs

`Patient`

```json
{ "id": "uuid", "mrn": "MRN-000123", "fullName": "…", "phoneE164": null,
  "email": null, "address": null, "dateOfBirth": "YYYY-MM-DD | null",
  "genderCode": null, "bloodTypeCode": null, "status": "active | inactive | deceased | merged",
  "primaryPhysicianId": "uuid | null", "registeredAt": "ISO", "createdAt": "ISO" }
```

`Appointment` (list/detail): `id`, `patientId`, `patientName`, `mrn`, `doctorId`, `doctorName`, `branchId`, `departmentId`, `startAt`, `endAt`, `durationMinutes`, `status`, `appointmentType`, `reason`, `notes`, `queueNumber`, `version`, `createdAt`. The detail response also includes `checkedInAt`, `completedAt`, `cancelledAt`, `cancellationReason` and `events`.

`AppointmentEvent`: `{ id, fromStatus, toStatus, reason, at }` (append-only; `at` in UTC).

`Encounter`: `id`, `patientId`, `appointmentId`, `doctorId`, `branchId`, `departmentId`, `encounterType`, `reason`, `status` (`draft`/`in_progress`/`signed`), `startedAt`, `endedAt`, `signedAt`, `signedBy`, `createdAt`.

`Note`: `id`, `encounterId`, `noteType`, `body`, `authoredBy`, `authoredAt`, `signedAt`, `supersedesId`. Notes are append-only; corrections are new rows.

`Diagnosis`: `id`, `encounterId`, `codeSystem`, `code`, `description`, `clinicalStatus`, `certaintyCode`, `onsetDate`, `isPrimary`, `recordedAt`, `supersededById`. Corrections are new rows linked by `supersedes_id`.

`Prescription`: `id`, `patientId`, `encounterId`, `prescriberId`, `status` (`draft`/`active`/`completed`/`discontinued`/`void`), `prescribedAt`, `signedAt`, `signedBy`, `notes`, `reason`, `amendsPrescriptionId`.

`PrescriptionItem`: `id`, `prescriptionId`, `medicationId` (`uuid | null`), `medicationName`, `strength`, `dose`, `routeCode`, `frequencyCode`, `durationDays`, `quantity`, `instructions`, `createdAt`. Append-only. `medicationId` is optional; free-text items remain allowed but produce an `unknown` contraindication result.

`Medication`: `id`, `code`, `displayName`, `formCode`, `strengthText`, `active`. The catalog is tenant-owned and empty by default; no drug database is shipped.

`ContraindicationCheck`: `id`, `prescriptionId`, `resultCode` (`clear | conflict | unknown`), `summary`, `checkedAt`, `checkedBy`, `items` with `{ medicationId, medicationName, resultCode, reason }`. `clear` means no match in the checked data, not medical clearance. A `conflict` blocks item addition and signature; `unknown` requires an explicit non-conclusive warning.

`LabOrder`: `id`, `patientId`, `encounterId`, `testName`, `testCode`, `priorityCode`, `status` (`ordered`/`in_progress`/`completed`/`cancelled`), `orderedAt`. Detail includes append-only status events with `{ id, fromStatus, toStatus, reason, at }`.

`LabResult`: `id`, `patientId`, `labOrderId`, `testName`, `testCode`, `valueText`, `unit`, `referenceRange`, `flagCode` (`normal | abnormal | critical`), `verifiedBy`, `verifiedAt`, `isVerified`, `recordedAt`, `supersedesId`, `supersededById`. Content is append-only; only the verification attestation may be set by the verify endpoint. Corrections insert a new row.

`PortalData`: authorized patients come only from `GET /portal/me`. Summary contains signed-visit count and patient identity; instructions come only from signed encounter notes; prescriptions expose signed/active records; labs expose only verified results; messages are append-only; billing stays `{ status: 'not_available', items: [], message }` because no verified paid portal invoice flow is enabled yet, even though owner/tenant billing APIs now exist.

`Allergy`: `id`, `patientId`, `substance`, `reaction`, `severityCode` (`mild`/`moderate`/`severe`), `criticalFlag`, `verifiedBy`, `verifiedAt`, `recordedBy`, `recordedAt`, `supersedesId`, `supersededById`, `isVerified`. `isVerified` is `true` only when `verifiedBy` and `verifiedAt` were set by the verify endpoint. Content is immutable after verification; corrections are new rows.

`Observation`: `id`, `patientId`, `encounterId`, `code`, `value`, `unit`, `sourceCode` (`real`/`demo`), `sourceLabel`, `isDemo`, `recordedBy`, `recordedAt`, `supersedesId`, `supersededById`. `sourceLabel` and `isDemo` are derived from `sourceCode`; demo values are never relabeled as real. Corrections are new rows.

`PatientDocument`: `id`, `patientId`, `fileId`, `title`, `categoryCode`, `documentDate`, `isConfidential`, `scanStatus`, `uploadStatus`, `downloadUrl`, `linkedBy`, `createdAt`. `downloadUrl` is always `null`: the API stores metadata only because no private storage provider is configured. Inputs require `storageBucket`, `storageKey`, `mimeType`, `sizeBytes`, `checksumSha256`, `categoryCode`, `title`, optional `documentDate`/`isConfidential`, and `reason`.

`PatientRecord`: `{ patient: Patient, timeline: TimelineEntry[], sections: { appointments?, encounters?, diagnoses?, prescriptions?, labOrders?, allergies?, observations?, documents? } }`. A section appears only when the caller holds its read permission. New sections use summaries: allergies expose verification/correction state; observations expose source labels; documents expose metadata without a download URL.

## 4. Billing DTOs and provider-neutral rules

- `BillingInvoice`: `id`, `invoiceNo`, `tenantId`, `tenantName`, `subscriptionId`, `planId`, `planName`, `status` (`draft | open | paid | failed | cancelled | refunded | partially_refunded`), `currencyCode`, `amountMinor`, `refundedMinor`, `attemptCount`, `periodStart`, `periodEnd`, `issuedAt`, `dueAt`, `paidAt`, `cancelledAt`, `cancellationReason`, `providerCode`, `providerPaymentRef`, `notes`, `createdAt`. Amounts are always integer minor units; the API never accepts an amount when creating an invoice.
- `BillingInvoiceDetail` adds append-only `attempts` and `refunds` arrays. No card number, expiry, CVV or raw provider payload is returned.
- `BillingSummary` is scope-aware: platform owners see platform counts; tenant staff see only the active tenant. `providerConfigured` is `false` and `providerCode` is `none` until D-19.
- `BillingRevenueRow` is `{ currencyCode, grossMinor, refundedMinor, netMinor, paidInvoiceCount, refundCount }`; `netMinor` is gross paid minus succeeded refunds only.
- Invoice creation snapshots plan price/period from the stored subscription. Duplicate `(subscriptionId, periodStart, periodEnd)` returns 409 `INVOICE_PERIOD_EXISTS`.
- Checkout and refund return 503 `PAYMENT_PROVIDER_NOT_CONFIGURED` before D-19. No browser callback can mark an invoice paid.
- `POST /payments/webhooks/:providerCode` has no browser session. The registered adapter verifies raw bytes and signature, then calls the idempotent internal processor with only a SHA-256 payload digest. Replayed event ids return `duplicate`; amount/currency mismatches are rejected; raw payloads are never stored or logged.
- `POST /billing/notifications/process` reports `{ scanned, delivered: 0, unavailable: true }` until a real delivery transport is selected. No notice is marked sent without a delivery receipt.

## 5. Input conventions and state rules

- `reason` is required for creation/update/signature/correction endpoints; cancellation and patient status changes require a reason string of at least 8 characters.
- Appointment inputs use clinic-local wall time `YYYY-MM-DDTHH:mm`; the server converts with `tenants.default_timezone`. Do not send a client-supplied UTC offset.
- Appointment rescheduling requires `version`. Status transitions and lab transitions are validated server-side; illegal transitions return 409.
- Signing requires the fresh-authentication step-up documented in [`SECURITY.md`](SECURITY.md). Insufficient freshness returns 403 without changing state. Allergy verification uses the same step-up and returns 403 without changing state when it fails.
- Corrections/amendments always insert a new row; the original signed row is never mutated. Allergy and observation corrections set `supersedesId`; the previous row is returned with `supersededById` in reads.
- Allergy verification is a separate endpoint that writes only `verifiedBy`/`verifiedAt`. It returns 409 `ALLERGY_ALREADY_VERIFIED` or `ALLERGY_SUPERSEDED` when the target is not verifiable.
- Observation `sourceCode` defaults to `real` in the request schema but must still be sent deliberately by the UI; `demo` responses carry `isDemo: true` and an explicit Arabic `sourceLabel`.
- Contraindication checks write an append-only audit row. A `conflict` result must block clinical progression in the UI and is enforced by the signing service; an `unknown` result must not be presented as safe.
- Lab result content is immutable after insertion. Corrections set `supersedesId`; verification writes only `verifiedBy`/`verifiedAt` after a fresh-authentication step-up and a transaction-local trigger flag.
- Portal requests never accept a patient id from the URL, body of a read, or localStorage. The server resolves authorized accounts from `patient_portal_access` and re-authorizes before every tenant query. OTP delivery is unavailable by default: the request endpoint returns `503 PORTAL_OTP_UNAVAILABLE`.
- Document creation is metadata-only: `downloadUrl` is always `null` and no upload URL is returned.

## 6. Response conventions

- Successful creates return 201; reads/updates return 200. Unknown/invisible objects return 404 to avoid cross-tenant or cross-doctor existence leakage.
- Business conflicts use 409 with stable codes such as `PATIENT_INACTIVE`, `APPOINTMENT_CONFLICT`, `ENCOUNTER_IMMUTABLE`, `ENCOUNTER_NOT_SIGNED`, `PRESCRIPTION_NOT_SIGNED`, `PRESCRIPTION_CONTRAINDICATION`, `LAB_RESULT_IMMUTABLE`, `ALLERGY_ALREADY_VERIFIED`, `ALLERGY_SUPERSEDED`, `SUBSCRIPTION_REQUIRED`, `INVOICE_PERIOD_EXISTS`, `SUBSCRIPTION_TRANSITION_DENIED`, `REFUND_EXCEEDS_INVOICE`.
- Permission/auth failures use 401/403 with `SESSION_INVALID`, `TENANT_FORBIDDEN`, `PERMISSION_DENIED` or the step-up code from the auth layer. Portal OTP misconfiguration returns `503 PORTAL_OTP_UNAVAILABLE`; payment-provider misconfiguration returns `503 PAYMENT_PROVIDER_NOT_CONFIGURED`.
- `traceId` correlates the response with server logs; audit and access-log rows record the request ID without PHI payloads.

The generated authoritative machine-readable document is `backend/docs/openapi.json`; regenerate it with `npm --prefix clinic_saas/backend run openapi` after any schema/route change.

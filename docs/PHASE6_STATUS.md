# Phase 6 — Clinical Core: verified status

## Scope completed

Phase 6 delivers the clinical core on top of the existing Phase 3–5 identity, tenant, permission, session, CSRF, MFA, audit, and OpenAPI foundations. No Phase 7 work was started.

**Current gate state:** Phase 6 remediation is **technically closed** after the user's preliminary approval of the reported results. This is **Technical Closure only**, not Production Approval. The project is frozen at the Phase 6 handoff point; Phase 7 requires a separate explicit decision.

Implemented capabilities:

- **Patients** — server-generated tenant-scoped `MRN-######`, exact national-ID duplicate rejection, close name + date-of-birth duplicate rejection, optional hashed/encrypted national ID, demographics update with immutable identifiers/MRN, activation/deactivation without deletion, search, timeline, and permission-filtered medical file.
- **Appointments and queue** — booking with clinician-local wall time converted in SQL using the tenant timezone, optional doctor assignment, doctor conflict protection with transaction advisory locks, rescheduling/reassignment with optimistic version checks, status workflow events, check-in with daily queue number, and doctor object-level access.
- **Encounters** — start from an appointment or directly, draft editing, signing, append-only notes and diagnoses, ICD-10 **format-only** validation, and explicit correction versions linked through `supersedes_id`.
- **Prescriptions** — drafts created only from signed encounters, clinician-entered medication items, signing, immutability of signed prescriptions, and explicit `correct` / `void` / `complete` / `discontinue` versions linked through `amends_prescription_id`. No drug database or interaction/contraindication claim was added.
- **Lab orders** — order placement without results, append-only status events, and guarded `ordered → in_progress → completed|cancelled` transitions. Terminal orders are immutable.
- **Patient medical file** — single endpoint assembling demographics, timeline, and only the sections the caller is permitted to read.
- **Frontend** — all Phase 6 clinical screens now call real tenant APIs; no mock clinical data is presented as real.

A later database-hardening remediation added forward-only migration `0008_clinical_hardening.sql`, an updated Drizzle mirror, `backend/tests/integration/migrations.test.ts`, and the security/workflow/API/migration/limitation/test-coverage documents linked from [`README.md`](../README.md). It did **not** start Phase 7 and did not edit applied migrations `0001`–`0007`. Details are in the [database hardening remediation](#database-hardening-remediation-0008) section below.

## Files added / changed

Backend:

- `backend/migrations/0007_clinical_core.sql` — new migration only; previously applied migrations were not edited.
- `backend/src/db/schema.ts` — Drizzle mirror for clinical tables.
- `backend/src/schemas/clinical.ts` — shared strict Zod request/query schemas.
- `backend/src/services/clinical.ts` — tenant-scoped clinical business logic and transaction handling.
- `backend/src/routes/clinical.ts` — guarded Fastify routes.
- `backend/src/app.ts` — clinical service/routes registered under `/api/v1`.
- `backend/src/openapi/spec.ts`, `backend/docs/openapi.json` — Phase 6 schemas, paths, tags, and generated document.
- `backend/tests/integration/clinicalCore.test.ts` — 10 new integration tests.
- `backend/tests/integration/tenantIsolation.test.ts` — migration list and zero-patient seed expectation updated.

Frontend:

- `src/lib/clinicalApi.ts` — hand-written tenant clinical API client following the existing API-client pattern.
- `src/schemas/clinical.ts` — client Zod schemas for immediate Arabic form validation; the server remains authoritative.
- `src/hooks/useClinicalPermission.ts` — reads only server-provided `me.permissions.tenantPermissions`.
- `src/components/clinical/` — shared RTL loading/error/empty/dialog/field UI and appointment workspace.
- `src/pages/PatientsPage.tsx`, `ReceptionWorkspacePage.tsx`, `DoctorWorkspacePage.tsx`, `PatientFilePage.tsx`, `PrescriptionsPage.tsx`, `LabsPage.tsx` — real API-backed pages.
- `src/App.tsx` — routes now render the API-backed pages instead of mock clinical pages/placeholders. Mock-only clinical pages remain in the tree but are no longer routed by Phase 6 screens.
- `src/pages/LoginPage.tsx`, `src/components/patient/PrescriptionSection.tsx` — removed stale demo/“Rx Security v4.2” claims.
- `package.json` / lockfile — added `zod` for client-side form validation.
- `tests/clinicalApi.test.ts`, `tests/ClinicalPages.test.tsx` — new frontend API-wiring, Zod-validation, permission-gating, loading/error/success tests.

## Database migration 0007

New tables (12):

`mrn_counters`, `patients`, `appointments`, `appointment_status_events`, `encounters`, `encounter_notes`, `diagnoses`, `prescriptions`, `prescription_items`, `lab_orders`, `lab_order_events`, `access_logs`.

Key constraints and protections:

- Composite tenant keys and composite foreign keys keep every clinical child tied to the same tenant.
- Unique tenant MRN and national-ID hash, status check constraints, and signature consistency checks. Daily queue numbers are serialized per doctor/branch/day with a transaction advisory lock before allocation.
- `FORCE ROW LEVEL SECURITY` plus tenant isolation policies on every clinical table; `access_logs` allows tenant `SELECT` and `INSERT` only.
- Least-privilege grants to `eyadaty_tenant_role`: append-only tables receive `INSERT`/`SELECT` only; mutable workflow tables receive the minimum `UPDATE` needed for status transitions and signing.
- Immutability/append-only triggers: patient immutable fields, signed encounters, encounter notes, diagnoses, signed prescriptions, prescription items, appointment/lab status events, access logs, and terminal lab orders.
- MRN allocation uses a tenant-scoped counter row protected by transaction advisory locking.

No runtime superuser, `BYPASSRLS`, owner, or privileged role is used by the application. The runtime role remains `NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS`; tenant identity comes from the authenticated session and membership, not a trusted header.

## API coverage

The clinical API adds **25 OpenAPI paths / 32 operations** under `/api/v1`:

- Patients: `GET/POST /tenant/patients`, `GET/PATCH /tenant/patients/{id}`, `POST /tenant/patients/{id}/status`, `GET /tenant/patients/{id}/timeline`, `GET /tenant/patients/{id}/record`.
- Appointments: `GET/POST /tenant/appointments`, `GET /tenant/appointments/queue`, `GET/PATCH /tenant/appointments/{id}`, `POST /tenant/appointments/{id}/status`, `POST /tenant/appointments/{id}/check-in`, `GET /tenant/appointments/{id}/events`.
- Encounters: `GET/POST /tenant/encounters`, `GET /tenant/encounters/{id}`, `PATCH /tenant/encounters/{id}/draft`, `POST /tenant/encounters/{id}/sign`, `POST /tenant/encounters/{id}/notes`, `POST /tenant/encounters/{id}/diagnoses`.
- Prescriptions: `GET/POST /tenant/prescriptions`, `GET /tenant/prescriptions/{id}`, `POST /tenant/prescriptions/{id}/items`, `POST /tenant/prescriptions/{id}/sign`, `POST /tenant/prescriptions/{id}/amend`.
- Lab orders: `GET/POST /tenant/lab-orders`, `GET /tenant/lab-orders/{id}`, `POST /tenant/lab-orders/{id}/status`.

Generated OpenAPI document totals: **87 paths / 106 operations** (Phase 5 baseline: 62 paths / 74 operations). All clinical request bodies are derived from the shared Zod schemas; all routes use the existing session/CSRF/security scheme and consistent `problem+json` error responses.

Server-side permission guards: `tenant.patients.read/create/update`, `tenant.appointments.read/create/update`, `tenant.queue.manage`, `tenant.encounters.read/create/update/sign`, `tenant.diagnoses.manage`, `tenant.prescriptions.read/create/sign`, `tenant.labs.read/order`. Deny-by-default is preserved; doctor roles additionally pass object-level ownership checks on appointments, encounters, and prescriptions. The Phase 5 platform-controlled owner-clinician capability remains unchanged — no new global grant was introduced.

## Signing and correction mechanism

- Encounters and prescriptions are signed with actor and timestamp; `signed_at` / `signed_by` are set together and constrained in the database.
- Triggers reject direct `UPDATE`/`DELETE` of signed encounters and prescriptions.
- A correction never mutates a signed row. A new note/diagnosis row is inserted with `supersedes_id`; a new prescription version is inserted with `amends_prescription_id` and an explicit reason. The UI presents these as “نسخة مصححة”/“تصحيح” actions and explains that the original remains unchanged.
- All sensitive clinical actions append compact audit records containing identifiers and workflow state only — never PHI values — and PHI reads append tenant-scoped `access_logs` rows.

## Database hardening remediation (0008)

This section records the Phase 6 database/docs remediation completed after the original baseline above. It is additive only.

### Files in this remediation

- `backend/migrations/0008_clinical_hardening.sql` — new forward-only migration.
- `backend/src/db/schema.ts` — Drizzle mirror corrections: native `bytea` for `national_id_encrypted`, composite tenant FKs, partial/partial-unique indexes, DESC indexes, all 0007/0008 Phase 6 tables, and `clinicalIntegrityTriggers` metadata used by the mirror test.
- `backend/tests/integration/migrations.test.ts` — new clean-database migration-chain, catalog/mirror, privilege, FK and direct DELETE/UPDATE tests.
- `docs/SECURITY.md`, `docs/CLINICAL_WORKFLOW.md`, `docs/API_CONTRACT.md`, `docs/MIGRATIONS.md`, `docs/KNOWN_LIMITATIONS.md`, `docs/TEST_COVERAGE.md` — new documents.
- `docs/PHASE6_STATUS.md`, `README.md`, `PHASE6_STATUS.md` (repository root pointer) — status/link updates.

### What changed

- **M-1:** `patients.primary_physician_id` now uses `FOREIGN KEY (tenant_id, primary_physician_id) REFERENCES doctors (tenant_id, doctor_id) ON DELETE SET NULL (primary_physician_id)`; the old single-column FK is dropped, cross-tenant rows abort the migration, and a partial index was added.
- **M-2:** `REVOKE DELETE ON appointments FROM eyadaty_tenant_role`; `INSERT`/`SELECT`/`UPDATE` remain. No runtime code deletes appointments.
- **M-3:** `app.reject_delete()` backs dedicated `BEFORE DELETE` triggers for signed encounters, signed prescriptions, terminal lab orders and append-only tables. The 0007 `BEFORE UPDATE` guards remain; combined `UPDATE OR DELETE` triggers were split because DELETE has no `NEW` row.

See [`docs/MIGRATIONS.md`](MIGRATIONS.md) for validation, role requirements, idempotency and manual rollback notes; see [`docs/SECURITY.md`](SECURITY.md) for the full authorization matrix and the signing MFA decision (recent authentication within 30 minutes; if MFA is enrolled, `session.mfaVerifiedAt` within 30 minutes; no forced enrollment, owner clinicians included).

### Final verification after remediation (actual results)

| Check | Result |
| --- | --- |
| `npm --prefix clinic_saas/backend test` | ✅ 14 files / 95 tests passed (embedded PostgreSQL 16) |
| `npm --prefix clinic_saas/backend run typecheck` | ✅ passed |
| `npm --prefix clinic_saas/backend run lint` | ✅ passed |
| `npm --prefix clinic_saas test` | ✅ 15 files / 80 tests passed |
| `npm --prefix clinic_saas run lint` | ✅ passed |
| `npx tsc -p tsconfig.app.json --noEmit --incremental false --pretty false` | ✅ passed |
| `npx tsc -p tsconfig.node.json --noEmit --incremental false --pretty false` | ✅ passed |
| `npm --prefix clinic_saas run build` | ✅ passed; only the pre-existing >500 kB chunk-size warning |
| `npm --prefix clinic_saas/backend run openapi` | ✅ `backend/docs/openapi.json` regenerated |

The earlier `patientSummarySchema` typecheck error and the stale duplicate-code/transition expectations were resolved. Two real service bugs were also fixed while closing the suites: DATE columns are now converted with calendar-local components instead of `toISOString()` (which shifted the day in UTC+2), and `allowedFrom` is no longer misused as a source-state override for appointment transitions. See [`docs/TEST_COVERAGE.md`](TEST_COVERAGE.md) and [`docs/KNOWN_LIMITATIONS.md`](KNOWN_LIMITATIONS.md).

## Verification actually run (baseline before remediation)

| Check | Result |
| --- | --- |
| `npm --prefix clinic_saas/backend run typecheck` | ✅ passed |
| `npm --prefix clinic_saas/backend run lint` | ✅ passed |
| `npm --prefix clinic_saas/backend test` | ✅ 12 files / 80 tests passed (Phase 5 baseline was 11 / 70) |
| `npm --prefix clinic_saas/backend run openapi` | ✅ `backend/docs/openapi.json` regenerated |
| `npm --prefix clinic_saas run lint` | ✅ passed, no warnings |
| `npx tsc -b --pretty false` (from `clinic_saas/`) | ✅ passed |
| `npm --prefix clinic_saas test` | ✅ 10 files / 45 tests passed (Phase 5 baseline was 8 / 38) |
| `npm --prefix clinic_saas run build` | ✅ passed; only the pre-existing >500 kB chunk-size warning |

Backend integration tests use embedded PostgreSQL 16 and cover permissions, patient registration/duplicates/updates/timeline/record, appointments/conflicts/queue/events, encounter signing/corrections/diagnoses, prescription signing/amendment, lab transitions, cross-tenant IDOR/RLS denial, audit/PHI access logging, and direct database immutability violation attempts. Frontend tests assert real endpoint calls, Zod form rejection before API calls, server-permission-driven button visibility, and loading/error states.

## Limitations / not claimed

- No Patient Portal, SMS/email/WhatsApp, payments/billing, external integrations, full LIS, DNS/Terraform/production rollout, or Phase 7 work was started.
- ICD-10 codes are optional and format-validated only; no diagnosis catalog is invented.
- Prescription medication fields are clinician-entered text. No drug database, interaction check, contraindication check, or allergy decision support is implemented or claimed.
- Lab orders store workflow state only; no results, attachments, or LIS integration are implemented.
- National ID is HMAC-hashed and optionally AES-GCM encrypted; exact-ID duplicates and close name+DOB duplicates are rejected. No plaintext national ID is returned by any API.
- Legal/medical compliance certification is not claimed. Data residency, RPO/RTO, compliance scope, and external provider choices remain unresolved outside Phase 6.
- The frontend build emits the same pre-existing single-chunk size warning as Phase 5; no code-splitting refactor was performed.
- No commit or push was performed. All changes are local and uncommitted.

## Explicit confirmation

- Phase 6 remediation is complete and **technically closed** at the handoff review.
- The user's preliminary approval accepts this as **Technical Closure**, not Production Approval.
- Status is frozen at Phase 6 delivery for review/endorsement. Phase 7, commit, tag, push, and PR remain untouched and require separate explicit decisions.
- Final recorded checks: Backend 14 files / 95 tests passed; Frontend 15 files / 80 tests passed; backend/frontend typecheck, lint, build, and OpenAPI regeneration all passed.

# Security model (Phases 6, 7, 8, Phase 9 foundation and Phase 10 hardening)

This document describes the implemented Phase 6, Phase 7, Phase 8, provider-neutral Phase 9 and Phase 10 security boundary, plus the focused remediation recorded in [`FOCUSED_SECURITY_REMEDIATION.md`](FOCUSED_SECURITY_REMEDIATION.md). It is **not** a production-readiness or compliance certification.

## 1. Tenant isolation

- Every clinical table created by `0007_clinical_core.sql`, `0009_phase7_records.sql`, `0010_phase8_clinical_portal.sql`, plus every billing table created by `0011_phase9_billing_foundation.sql`, has `ENABLE ROW LEVEL SECURITY` **and** `FORCE ROW LEVEL SECURITY`. `0012_phase10_hardening.sql` does not relax any RLS policy, and `0013_actor_context_hardening.sql` does not relax tenant RLS either.
- Isolation policies compare `tenant_id` with `app.current_tenant_id()`, a `STABLE` SQL function reading a transaction-local GUC. The runtime pool sets it with `set_config('app.current_tenant_id', …, true)` inside `BEGIN`/`COMMIT`; it never trusts a client header.
- `app.current_tenant_id()` is resolved from the authenticated session and active membership, not from request input. RLS applies to the table owner as well; nobody uses `BYPASSRLS` at runtime.
- Clinical child rows use composite tenant foreign keys (`tenant_id, <entity>_id`) wherever a cross-tenant link would be meaningful. `0008_clinical_hardening.sql` converts `patients.primary_physician_id` to `FOREIGN KEY (tenant_id, primary_physician_id) REFERENCES doctors (tenant_id, doctor_id)` and refuses to apply if existing data contains a missing or cross-tenant physician. `0012` extends this to appointment events, notes, diagnoses, prescriptions, prescription items, lab orders and lab order events.
- Deleting a doctor clears **only** `patients.primary_physician_id` via `ON DELETE SET NULL (primary_physician_id)`; `tenant_id` stays `NOT NULL`.
- National ID is never stored in plaintext: `national_id_hash` is a server-keyed HMAC for exact duplicate detection; optional `national_id_encrypted` is `bytea` AES-GCM ciphertext. Neither is returned by an API.

## 2. Runtime roles and permissions

| Role | Use | Relevant grants after 0010 |
| --- | --- | --- |
| `eyadaty_tenant_role` | All tenant clinical reads/writes | `SELECT/INSERT/UPDATE` on mutable workflow tables; `SELECT/INSERT` on append-only tables; catalog `SELECT` only; lab results `SELECT/INSERT/UPDATE`; **no `DELETE` on `appointments`** (0008 `REVOKE`); no `DELETE` on any signed/append-only clinical table. |
| `eyadaty_platform_role` | Platform/global tables only | No clinical tenant-table access. |
| `eyadaty_tenant_app`, `eyadaty_platform_app` | `NOLOGIN` group members used only as connection identities | Inherit the corresponding role above. |

`0008` also verifies the privilege state in `tests/integration/migrations.test.ts`: the tenant role still has `SELECT`, `INSERT` and `UPDATE` on `appointments` but `has_table_privilege(..., 'DELETE')` is false. No runtime query deletes appointments; status transitions use `UPDATE` plus append-only `appointment_status_events`.

`0011` adds `platform.invoices.view` / `platform.invoices.manage` permissions; `platform_owner` receives both and `platform_super_admin` receives view only. Tenant billing reuses existing `tenant.invoices.view` / `tenant.invoices.manage` / `tenant.billing.view` / `tenant.billing.manage` permissions. Billing tables have no `DELETE` grant; invoice, attempt, webhook-ledger and refund rows are append-only by trigger as well as by grant.

## 3. Sessions, CSRF and MFA

- Sessions are server-side opaque cookies; only a hash is stored. Idle expiry is 30 minutes, absolute expiry 12 hours; logout, password change and admin revocation invalidate server state.
- State-changing requests require an Origin-checked CSRF token; tokens are not placed in URLs and responses do not expose session tokens to JavaScript. The only exemption is the narrowly scoped `/api/v1/payments/webhooks/` prefix, which has no browser session and must prove authenticity by adapter signature verification over raw bytes. Before D-19 the `none` adapter rejects every call.
- Permission checks are deny-by-default. `requireTenantPermission` requires an active membership in the selected tenant and resolves role permissions plus explicit tenant overrides; `/auth/me` uses the same resolver.
- Platform-owner MFA enforcement from earlier phases is unchanged by this remediation.
- **Phase 6 signing decision (0008 remediation):** signing an encounter or a prescription requires an active, unexpired session with recent authentication (within **30 minutes**). If MFA is enrolled for the account, the session's `mfaVerifiedAt` must also be within **30 minutes**. There is **no forced MFA enrollment** for solo doctors. An owner clinician acting clinically obeys the same rule; the owner-clinician capability is not an exemption from fresh authentication. Correct/void/amend flows create new rows rather than mutating signed rows.
- **Phase 7 allergy verification:** `POST /tenant/allergies/:id/verify` applies the same recent-authentication rule (≤30 minutes, including `mfaVerifiedAt` when MFA is enrolled). The service sets a transaction-local `app.allergy_verification` flag before updating `verified_by`/`verified_at`; direct writes without that flag are rejected by trigger. A verifier timestamp never appears without a verifier identity.
- **Phase 8 lab verification:** `POST /tenant/lab-results/:id/verify` applies the same step-up and uses transaction-local `app.lab_verification`. Only the attestation columns may change; result content is append-only and a verified row cannot be rewritten. Portal reads exclude verified results superseded by a newer correction; the clinical trail retains them.
- **Phase 8 portal sessions:** OTP request/verify use hashed, single-use, expiry- and rate-limited codes; verification creates a new server session and the client resets its cached CSRF token. `GET /portal/me` resolves accounts from `patient_portal_access`; URL/localStorage patient ids are never trusted by the client or service. Every portal read re-authorizes the patient before opening a tenant transaction.
- **Phase 8 contraindication checks:** results are append-only audit rows. `conflict` is a hard sign block; `unknown` must be displayed as non-conclusive; `clear` is explicitly not a medical clearance claim.

## 3a. Phase 9 billing boundary

- Invoice amounts, currency and periods are snapshotted server-side from stored `subscription_plans`. Client input cannot set `amountMinor`, tenant, subscription, payment status or provider reference. Zod schemas are strict and reject unknown keys.
- Owner dashboard and tenant settings actions pass through `requirePlatformOrTenantPermission()` / `requireTenantPermission()` on the server; no browser state grants authority.
- A browser redirect or callback never marks an invoice paid. Only `processVerifiedEvent()` can apply money-changing state, and only after the registered adapter verifies the raw webhook signature. It is idempotent on `(provider_code, provider_event_id)`, validates amount/currency against the invoice, rejects terminal invoices, and stores only a SHA-256 payload digest.
- Checkout and refund delegate to a registry adapter. With no configured provider they return `503 PAYMENT_PROVIDER_NOT_CONFIGURED` and write no attempt. Provider secrets and raw webhook bodies are redacted from logs and errors.
- `payment_attempts`, `payment_webhook_events` and `billing_refunds` are append-only with database triggers; refunds are capped by `invoice.total - refunded` at the database level. `0012` locks the invoice row during the refund cap check so concurrent refunds cannot both observe the same balance. No card number, expiry, CVV or raw payload column exists.
- `billing_notification_outbox` rows carry deterministic dedupe keys. The processor leaves them pending and reports `unavailable: true` until a real SMS/email transport exists; it never claims delivery it cannot prove.
- `expired` is terminal on the legacy platform status endpoint. Only billing's verified-invoice path and the reasoned owner reinstatement path may reactivate an expired subscription, and both must set a future `expires_at`. `cancelled` is terminal: a late verified payment is recorded but cannot revive it, and the case is queued for manual review.

## 3b. Focused remediation boundary

- `0013_actor_context_hardening.sql` adds `app.current_admin_id()`, a read of the transaction-local GUC set from the verified platform session. `platform_create_tenant_base`, `platform_provision_owner_membership` and `platform_set_user_status` now reject any supplied admin id that differs from that context or that is not an active admin. The API continues to derive the id from `platformAdmin` in the authenticated session; request input cannot supply it.
- Allergy/document timeline ownership now uses the same owned-encounter `EXISTS` rule as the list and medical-record paths. There is no recorder-only per-object ACL; changing to one needs an explicit product/clinical decision and a forward schema migration.
- The frontend HTML now carries a generated CSP meta policy. Production keeps `script-src`/`style-src`/`font-src` at `'self'` and no external font hosts; dev-only inline, local API origin and HMR allowances are injected only by the dev server. The API CSP header remains separate. Hosting-level headers, TLS and WAF are still not verified here.

## 4. Immutability and audit defence in depth

- `app.reject_delete()` always raises. `0008` routes `BEFORE DELETE` triggers on signed encounters, signed prescriptions, terminal lab orders, notes, diagnoses, items, appointment/lab events and access logs to this function; `0010` adds contraindication checks, lab results and portal messages; `0011` adds invoices, payment attempts, webhook events and refunds. It never relies on `NEW`, which does not exist for `DELETE`.
- The original 0007 `BEFORE UPDATE` guards remain: `app.reject_signed_encounter_mutation()`, `app.reject_signed_prescription_mutation()`, `app.reject_terminal_lab_order_mutation()` and `app.reject_append_only_mutation()`.
- Trigger names, events and functions are mirrored in `clinicalIntegrityTriggers` and `billingIntegrityTriggers` in `backend/src/db/schema.ts` and compared with `pg_trigger`/`pg_proc` by `schemaMirrorVerification` in the migration test.
- Every PHI read appends one `access_logs` row (tenant-scoped, `SELECT`/`INSERT` only); clinical mutations append compact `audit_logs` records containing identifiers and state transitions, never PHI payloads. Request IDs are recorded for correlation.

## 5. Authorization matrix (Phase 6 clinical APIs)

`All` means every tenant role holding the listed permission may act within the active tenant; `Doctor-owned` means a doctor may only see/act on objects whose recorded doctor/prescriber matches their active doctor profile. For allergies, observations, documents and the derived patient timeline/record sections, the implemented rule is **doctor-owned via an owned encounter** (`EXISTS` on `encounters` for that patient and the active doctor profile), not recorder-object ownership. This is now applied consistently by list, record and timeline paths. Non-doctor privileged roles remain tenant-wide. Every row still requires an active session, active membership and the selected tenant. A recorder-only object ACL would be a separate product/clinical decision; see [`FOCUSED_SECURITY_REMEDIATION.md`](FOCUSED_SECURITY_REMEDIATION.md).

| Area / operation | Required permission | Tenant scope | Ownership rule | Read / write / state rules | MFA requirement |
| --- | --- | --- | --- | --- | --- |
| Patients — list/search `GET /tenant/patients` | `tenant.patients.read` | Active session tenant | All permitted roles; no doctor filter | Filtered/paginated read; PHI access logged | Active session; no signing step-up |
| Patients — read `GET /tenant/patients/:id` | `tenant.patients.read` | Same tenant | All permitted roles | Read demographics; 404 for unknown id; access logged | Active session |
| Patients — create `POST /tenant/patients` | `tenant.patients.create` | Same tenant | All permitted roles | Server-issued immutable MRN; optional hashed/encrypted national ID; duplicate and subscription checks; reason required | Active session |
| Patients — update demographics `PATCH /tenant/patients/:id` | `tenant.patients.update` | Same tenant | All permitted roles | Editable demographics only; `patient_id`/`tenant_id`/MRN immutable by trigger; reason required | Active session |
| Patients — status `POST /tenant/patients/:id/status` | `tenant.patients.update` | Same tenant | All permitted roles | Active/inactive only; deactivation does not delete; reason required | Active session |
| Appointments — list/queue `GET /tenant/appointments`, `GET /tenant/appointments/queue` | `tenant.appointments.read` | Same tenant; clinic timezone from tenant row | Doctor-owned | Read/paginate; no write | Active session |
| Appointments — read `GET /tenant/appointments/:id` | `tenant.appointments.read` | Same tenant | Doctor-owned | Read plus append-only event list; access logged | Active session |
| Appointments — create `POST /tenant/appointments` | `tenant.appointments.create` | Same tenant; referenced doctor/branch/department must be active in tenant | Doctor cannot book for another doctor | Draft `scheduled`; conflict check under advisory lock; no DELETE grant | Active session |
| Appointments — reschedule/reassign `PATCH /tenant/appointments/:id` | `tenant.appointments.update` or `tenant.queue.manage` | Same tenant | Doctor-owned | Optimistic `version`; reason required; conflict rechecked | Active session |
| Appointments — status `POST /tenant/appointments/:id/status` | `tenant.appointments.update` or `tenant.queue.manage` | Same tenant | Doctor-owned | Allowed statuses `waiting`, `in_examination`, `completed`, `cancelled`, `no_show`; terminal reason required; writes event row; never DELETE | Active session |
| Appointment events — check-in `POST /tenant/appointments/:id/check-in` | `tenant.appointments.update` or `tenant.queue.manage` | Same tenant | Doctor-owned | Daily queue number serialized per doctor/branch/day; appends event | Active session |
| Appointment events — read `GET /tenant/appointments/:id/events` | `tenant.appointments.read` | Same tenant | Doctor-owned | Append-only `from_status`/`to_status` history; no update/delete | Active session |
| Encounters — list/read `GET /tenant/encounters`, `GET /tenant/encounters/:id` | `tenant.encounters.read` | Same tenant | Doctor-owned (including unassigned reads) | Read draft/in-progress/signed; access logged | Active session |
| Encounters — create `POST /tenant/encounters` | `tenant.encounters.create` | Same tenant; patient must belong to tenant | Doctor-owned; doctor cannot create for another doctor | Starts `draft`; optional appointment link; no write to signed rows | Active session |
| Encounters — draft edit `PATCH /tenant/encounters/:id/draft` | `tenant.encounters.update` | Same tenant | Doctor-owned | Draft/in-progress only; signed encounters rejected by guard and trigger | Active session |
| Encounters — sign `POST /tenant/encounters/:id/sign` | `tenant.encounters.sign` | Same tenant | Doctor-owned | Sets `signed_by`/`signed_at` atomically; becomes immutable; correction must be a new version | **Recent auth ≤30 min; if MFA enrolled, `mfaVerifiedAt` ≤30 min; owner clinician included** |
| Notes — add/correct `POST /tenant/encounters/:id/notes` | `tenant.encounters.create` (correction of signed encounter uses the same endpoint) | Same tenant | Doctor-owned | Append-only; signed encounter accepts only `correction` with `supersedes_id`; no UPDATE/DELETE | Active session; no step-up (not a signature) |
| Diagnoses — add/correct `POST /tenant/encounters/:id/diagnoses` | `tenant.diagnoses.manage` | Same tenant | Doctor-owned | Append-only; ICD-10 format only; correction inserts new row with `supersedes_id`; no UPDATE/DELETE | Active session |
| Prescriptions — list/read `GET /tenant/prescriptions`, `GET /tenant/prescriptions/:id` | `tenant.prescriptions.read` | Same tenant | Doctor-owned | Read status/signature metadata; access logged | Active session |
| Prescriptions — create `POST /tenant/prescriptions` | `tenant.prescriptions.create` | Same tenant | Doctor-owned | Only from a signed encounter; starts `draft`; reason/audit recorded | Active session |
| Prescriptions — items `POST /tenant/prescriptions/:id/items` | `tenant.prescriptions.create` | Same tenant | Doctor-owned | Clinician-entered medication text; append-only; no drug database | Active session |
| Prescriptions — sign `POST /tenant/prescriptions/:id/sign` | `tenant.prescriptions.sign` | Same tenant | Doctor-owned | Requires signed encounter; sets status `active` and signature atomically; immutable afterwards | **Recent auth ≤30 min; if MFA enrolled, `mfaVerifiedAt` ≤30 min; owner clinician included** |
| Amendments — `POST /tenant/prescriptions/:id/amend` | `tenant.prescriptions.create` | Same tenant | Doctor-owned | `correct`/`void`/`discontinue`/`complete` inserts a new linked version via `amends_prescription_id`; original never changes; reason required | Active session for the amendment; only the signature needs the step-up |
| Lab orders — list/read `GET /tenant/lab-orders`, `GET /tenant/lab-orders/:id` | `tenant.labs.read` | Same tenant | Doctor ownership applies where a treating doctor is recorded | Workflow state only; no results | Active session |
| Lab orders — create `POST /tenant/lab-orders` | `tenant.labs.order` | Same tenant; patient/encounter must match | Doctor-owned | Starts `ordered`; priority `routine`/`urgent`/`stat`; no results | Active session |
| Lab orders — status `POST /tenant/lab-orders/:id/status` | `tenant.labs.order` | Same tenant | Doctor-owned | `ordered → in_progress → completed\|cancelled`; terminal orders immutable by guard and DELETE trigger; appends event | Active session |
| Patient timeline — `GET /tenant/patients/:id/timeline` | Derived: `tenant.patients.read` plus the permission for each section | Same tenant | Doctor-owned for doctor sections | Canonical `{kind,id,at,label}` items; kinds filtered by caller permissions; max 50, newest first; access logged | Active session |
| Patient record — `GET /tenant/patients/:id/record` | `tenant.patients.read`; sections require their own read permissions | Same tenant | Doctor-owned for doctor sections | Assembles demographics + only permitted sections + timeline; access logged; no PHI in audit payloads | Active session |
| Allergies — list `GET /tenant/patients/:id/allergies` | `tenant.patients.read` | Same tenant | Doctor-owned via owned encounter | Append-only content; `isVerified` only when verifier + timestamp exist; access logged | Active session |
| Allergies — create/correct `POST /tenant/patients/:id/allergies` | `tenant.allergies.manage` | Same tenant | Doctor-owned via owned encounter | New row; correction uses `supersedes_id`; immutable after verification; reason required | Active session |
| Allergies — verify `POST /tenant/allergies/:id/verify` | `tenant.allergies.verify` | Same tenant | Doctor-owned via owned encounter | Sets `verified_by`/`verified_at` atomically through transaction-local flag; no content edit | **Recent auth ≤30 min; if MFA enrolled, `mfaVerifiedAt` ≤30 min; owner clinician included** |
| Observations — list `GET /tenant/patients/:id/observations` | `tenant.encounters.read` or `tenant.vitals.record` | Same tenant | Doctor-owned via owned encounter | `sourceCode` is `real` or `demo`; explicit `sourceLabel`/`isDemo`; access logged | Active session |
| Observations — create/correct `POST /tenant/observations` | `tenant.vitals.record` | Same tenant; patient/encounter must match | Doctor-owned via owned encounter | New row; correction uses `supersedes_id`; no in-place update; reason required | Active session |
| Documents — list `GET /tenant/patients/:id/documents` | `tenant.patients.read` | Same tenant | Doctor-owned via owned encounter | Metadata only; `downloadUrl` is always `null`; access logged | Active session |
| Documents — link `POST /tenant/patients/:id/documents` | `tenant.patients.update` | Same tenant | Doctor-owned via owned encounter | Requires storage metadata and SHA-256; no upload/download URL is synthesized; reason required | Active session |

## 5a. Phase 9 billing authorization matrix

| Area / operation | Required permission | Scope | Rule |
| --- | --- | --- | --- |
| `GET /billing/summary`, `GET /billing/invoices`, `GET /billing/invoices/:id`, `POST /billing/invoices/:id/checkout` | Platform `platform.invoices.view/manage` or `platform.payments.view/manage`; tenant `tenant.invoices.view/manage` or `tenant.billing.view/manage` | Owner sees platform scope; tenant staff see active tenant only | Reads are filtered; checkout fails closed before D-19 |
| `POST /billing/invoices`, `POST /billing/refunds`, `GET /billing/revenue` | `platform.invoices.manage` / `platform.payments.manage` | Platform owner only | Amount is server-snapshotted; refunds are capped and audited |
| `POST /billing/subscriptions/expire`, `generate-renewals`, `:id/transition`, `POST /billing/notifications/process` | `platform.subscriptions.manage` | Platform owner only | Jobs append history/outbox rows; expiry never deletes data |
| `POST /payments/webhooks/:providerCode` | No browser session; adapter signature verification | Provider-scoped ledger | Raw-body scope, CSRF-exempt, idempotent, digest-only storage |

## 6. Residual risk (not claimed as solved)

- RLS and triggers are defence in depth; application authorization bugs are still possible and must be covered by integration tests.
- Exhaustive RLS table coverage was added in the launch-preparation stage and passed locally; the 138-operation **behavioral** endpoint denial matrix is still not evidenced. OpenAPI auth/CSRF declarations for all 138 operations are now covered by a contract test.
- `SECURITY DEFINER` platform functions no longer trust an unbound caller-supplied admin id (`0013`); future changes to those signatures or to `withPlatformTransaction` must re-run the admin-context regression.
- Allergy/document access is now consistent across list, record and timeline under the documented owned-encounter model. Whether a stricter recorder-only object ACL is required is an **open product/clinical decision**, not a silently assumed one.
- No database-level per-record ACL beyond tenant and owned-encounter rules exists; role checks remain in the service layer.
- Rate limiters are process-local; shared Redis/ElastiCache limiting requires an owner decision.
- Encryption at rest depends on correct operational key management; no KMS/HSM integration is implemented.
- CSRF/session/MFA behaviour must continue to be tested after any change to the shared auth guards.
- D-19 is unresolved: signature verification, event mapping, provider secret handling, sandbox access and reconciliation will need their own review and tests before any real payment operation is possible.
- Launch-stage local evidence: API responses carry `nosniff`, strict referrer policy, frame denial and a restrictive API CSP; HSTS is added only when `NODE_ENV=production`. The frontend document CSP is now generated and checked locally (source and built HTML), but hosting-level headers, TLS termination and WAF are still unverified. A captured-log fixture proves credential/OTP/PHI/raw-error redaction in tested paths.

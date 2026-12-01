# Test coverage (Phases 6, 7, 8, Phase 9 foundation and Phase 10 closure)

This document lists the Phase 6 suites, the `0008_clinical_hardening.sql` remediation, the Phase 7 record/consultation suites, the Phase 8 prescription/lab/portal suites, the provider-neutral Phase 9 billing suites and the Phase 10 hardening regressions. It reports what was actually run on the final working tree; it is not a production-readiness statement.

## 1. Backend suites

- `backend/tests/integration/clinicalCore.test.ts` — permission-gated patient registration, MRN uniqueness, duplicate national ID, exact name+DOB duplicate (`PATIENT_DUPLICATE_CANDIDATE`), name-only duplicate review (`DUPLICATE_REVIEW_REQUIRED`), patient update/status, timeline, medical record, appointments/conflicts/queue/events, encounter notes/diagnoses/signing/corrections, prescription signing/amendment, lab transitions, cross-tenant IDOR/RLS denial, audit and PHI access logs, and direct database immutability attempts.
- `backend/tests/integration/clinicalHardening.test.ts` — H-1/H-2/H-3/H-4 regression suite: doctor ownership filtering for timeline and record sections, allergy/document encounter-based ownership consistency for two treating doctors, 404 for foreign lab/encounter detail and status changes, appointment transition locking with idempotent check-in, version increment and duplicate-encounter prevention, Arabic-safe duplicate review without DOB, recent-authentication/MFA enforcement for encounter signing and lab-result verification, OpenAPI clinical response and 404 contract checks, and DB-level tenant FK/no-delete enforcement.
- `backend/tests/integration/migrations.test.ts` — clean-database migration-chain, catalog/mirror, privilege, FK and direct DELETE/UPDATE tests through `0013_actor_context_hardening.sql`.
- `backend/tests/integration/tenantIsolation.test.ts` — migration-chain and tenant-isolation checks, including `0008_clinical_hardening.sql`, `0009_phase7_records.sql`, `0010_phase8_clinical_portal.sql`, `0011_phase9_billing_foundation.sql`, `0012_phase10_hardening.sql`, `0013_actor_context_hardening.sql` and the expected empty clinical seed.
- `backend/tests/integration/platformManagement.test.ts` — platform API behavior plus direct database proof that `SECURITY DEFINER` writes require the verified transaction admin context and reject a differing caller-supplied admin id.
- `backend/tests/integration/phase7Records.test.ts` — allergy verification/versioning/immutability and direct-write rejection, recent-auth verification, real/demo observations, metadata-only document links, access logs, tenant isolation/cross-tenant IDOR denial, and record timeline/section kinds `allergy`/`observation`/`document`.
- `backend/tests/integration/phase8ClinicalPortal.test.ts` — tenant medication catalog isolation, `clear`/`conflict`/`unknown` contraindication results with conflict-blocked signing, append-only lab versions with verification attestation and direct-write rejection, portal reads limited to server-authorized, signed and verified data, and hiding of verified results superseded by a newer correction.
- `backend/tests/integration/billingPhase9.test.ts` — provider-neutral billing lifecycle: plan-snapshot invoice creation, duplicate-period rejection, owner/tenant read scope, strict schemas, deny-by-default authorization, checkout/refund `503` fail-closed behavior, verified-event idempotency/replay, amount/currency mismatch rejection, cancelled non-revival, refund-cap race with concurrent transactions, expiry/renewal/notification jobs and net-revenue reporting.
- `backend/tests/integration/platformOwnerMfa.test.ts` — owner bootstrap, MFA enrollment/recovery, replay denial and expired-challenge rejection.
- `backend/tests/integration/patientPortal.test.ts` — honest unavailable OTP delivery, fail-closed OTP verification in `disabled` mode, portal session creation and patient-id tampering denial.
- `backend/tests/unit/env.test.ts` — test config acceptance, invalid URL/role/port rejection and production-only rejection of placeholders, loopback origins, synthetic seed/test OTP modes and placeholder credentials.
- `backend/tests/unit/payments.test.ts` — `none` adapter and registry fail-closed behavior with `PAYMENT_PROVIDER_NOT_CONFIGURED`.
- `backend/tests/integration/rlsCoverage.test.ts` — exhaustive tenant RLS coverage: ENABLE/FORCE RLS and at least one policy on all 33 tenant-owned tables, classification of every public `tenant_id` table, and no BYPASSRLS/SUPERUSER on runtime roles.
- `backend/tests/api/openapiAuthCoverage.test.ts` — all 138 OpenAPI operations declare `SessionCookie` security or appear in an explicit public set; protected mutations also declare `CsrfToken`.
- `backend/tests/api/logRedaction.test.ts` — captures real Fastify logs and proves credentials, OTP codes, national ID, raw body, signature headers and raw thrown error text are not logged or returned.
- `backend/tests/api/securityHeaders.test.ts` — baseline API headers on normal responses and HSTS only with explicit production configuration.
- Other backend integration/unit suites cover identity, access, platform, owner-clinician and subscription behaviour from earlier phases.

### `migrations.test.ts` evidence

Starts a clean embedded PostgreSQL 16 instance through `startTestDatabase()`, applies migrations `0001`–`0013` in filename order, and creates synthetic tenants/doctor/patient/appointment/signed encounter/signed prescription/final lab order/events/access log plus billing fixtures through `pools.migration`. No `any` is used; row shapes are typed.

| Test | What it proves |
| --- | --- |
| `applies 0008 only after the full 0001-0007 chain on a clean database` | `schema_migrations` contains the exact ordered chain `0001_foundation.sql` … `0013_actor_context_hardening.sql`; no silent partial chain. |
| `schemaMirrorVerification` | Drizzle `getTableConfig(patients)` reports `bytea` for `national_id_encrypted`; `pg_catalog.format_type` agrees. Mirror FK is `patients_primary_physician_fk` on `(tenant_id, primary_physician_id)` → `doctors(tenant_id, doctor_id)` with `onDelete('set null')`; no single-column doctor FK remains in mirror or catalog. Five partial/partial-unique indexes exist with matching `unique` and `WHERE` in both mirror and `pg_index`. `eyadaty_tenant_role` has `INSERT/SELECT/UPDATE` but not `DELETE` on `public.appointments`. Trigger names, table, event and function match `clinicalIntegrityTriggers`. |
| `M-1` | Cross-tenant `patients.primary_physician_id` insert is rejected by the composite FK; deleting the doctor clears only that column and keeps `tenant_id`. |
| `M-2` | Direct `DELETE` from `appointments` as the tenant runtime role fails; an ordinary `UPDATE version = version + 1` still succeeds. |
| `M-3 signed encounter/prescription/final lab order/append-only` | Runtime-role `DELETE` fails; owner/superuser `DELETE` hits `app.reject_delete()`; 0007 `UPDATE` guards still fire. |
| `M-4 Phase 9 billing schema` | `schema_migrations` contains the exact chain through `0013`; billing tables have RLS/FORCE RLS, composite tenant FKs, expected privileges and triggers; the Drizzle mirror matches `pg_catalog`; no card-like column exists; direct invoice/attempt/webhook/refund rewrites and deletes are rejected; refunds above the remaining invoice amount are rejected by trigger, including under concurrent transactions. |
| `0012 Phase 10 hardening` | Composite `(tenant_id, parent_id)` FKs replace single-column FKs for appointment events, notes, diagnoses, prescriptions, items, lab orders and lab events; the refund trigger locks the invoice row before summing settled refunds. |
| `0013 focused remediation` | The migration chain includes the verified admin-context functions; `platformManagement.test.ts` proves missing/mismatched context is rejected at the database boundary. |

Owner/superuser attempts are intentional: they prove the trigger itself rejects DELETE, not just the missing grant. Failed attempts run inside `withTenantTransaction`, so transaction rollback leaves fixtures unchanged.

## 2. Frontend suites

- `tests/clinicalApi.test.ts` — real endpoint calls, strict canonical timeline validation, and malformed payload rejection.
- `tests/ClinicalPages.test.tsx` — server-permission-driven UI, Zod rejection before API calls, loading/error states, timeline contract.
- `tests/PatientFileHardening.test.tsx` — H-4 timeline contract, H-5 explicit encounter targeting, signed/wrong-patient/invalid/missing targets, stale-state reset, permission-denied gating.
- `tests/WorkspacePages.test.tsx` — Reception/Doctor workspace API wiring, permissions, validation, navigation, RTL.
- `tests/ClinicalLists.test.tsx` — Prescriptions/Labs API wiring, confirmation, permissions, validation, RTL.
- `tests/ClinicChrome.test.tsx`, `tests/dateTime.test.ts` — real server clinic identity/date and tenant-timezone date handling.
- `tests/frontendCsp.test.ts` and `scripts/check-built-csp.mjs` — source and built-document CSP: strict production directives, no external font hosts, generated API/dev origins, no placeholder left in `dist/index.html`, and no inline script/style in the production policy.
- `tests/Phase7Records.test.tsx` — record tabs, API-backed print content, removed hardcoded safety claim, allergy verification calls, demo observation labeling/submission, and doctor exam panel permission gating.
- `tests/phase8PortalApi.test.ts` — real portal endpoint paths, identifier normalization, OTP request/verify calls and patient-id scoping for every portal read/write.
- `tests/Phase8Portal.test.tsx` — portal session bootstrap, tampered URL/localStorage isolation, signed/verified-only rendering, real message submission and login-without-data behaviour.
- `tests/ClinicalLists.test.tsx` / `tests/PatientFileHardening.test.tsx` — extended mocks and async assertions for contraindication checks, medication selection and lab result/verification controls.
- `tests/billingApi.test.ts` — strict billing DTO parsing and real endpoint paths for summary, invoices, checkout, jobs, refunds and revenue.
- `tests/ClinicSettingsPage.test.tsx` — tenant billing tab, subscription/invoice rendering, `not_available` provider state and disabled checkout before D-19.
- `tests/platformOwnerDashboard.test.tsx` — owner payments section, invoice issue/refund, net revenue, expiry/renewal/notification actions, D-19 banner and error handling.
- `e2e/recordTabs.pw.ts` — Playwright Chromium checks for accessible tabs, real/demo labels, metadata-only documents, print invocation and honest print disclaimer. API responses are explicit synthetic fixtures; unknown API requests fail with `404 E2E_UNEXPECTED_REQUEST`.
- `e2e/portalPhase8.pw.ts` — Playwright Chromium checks that tampered URL/localStorage patient ids are ignored, only server-authorized signed/verified data renders, and messages post to the server-selected patient.

## 3. Final verification actually run

| Check | Result |
| --- | --- |
| Backend suites (focused remediation rerun: unit/API, then five integration batches) | ✅ **22 files / 140 tests passed** |
| Backend `npm run typecheck` | ✅ passed |
| Backend `npm run lint` | ✅ passed |
| New launch-stage backend tests plus focused admin-context regression | ✅ 4 launch-stage files / 10 tests plus 1 new focused test passed inside the 140-test total |
| Targeted rerun after `Record<string, any>` cleanup | ✅ `clinicManagement.test.ts` + `platformManagement.test.ts`: 2 files / 21 tests passed |
| Frontend `npm test` (`npx vitest run`) | ✅ 20 files / 101 tests passed |
| Frontend `npm run lint` | ✅ passed |
| Frontend `npm run build` (`tsc -b && vite build`) | ✅ passed; output split into route-level chunks |
| Backend `npm run openapi` and `npm run openapi:check` | ✅ `backend/docs/openapi.json` regenerated and in sync (113 paths / 138 operations) |
| `npm run test:e2e` | ✅ 4 Playwright Chromium tests passed |
| `npm run security:scan` | ✅ `Secret scan passed (8 rules).` |
| `npm run security:scan:history` | ⚠️ `Git history scan SKIPPED (no .git metadata); history is not evidenced.` Working-tree scan still passed. |
| `npm run security:audit` and backend `npm audit --omit=dev` | ✅ production dependencies: 0 vulnerabilities |
| `npm run launch:preflight` | ✅ local checks only: secret scan, OpenAPI sync, backend/frontend typecheck/lint, frontend CSP regression, frontend build and built-HTML CSP check; explicit non-readiness notice printed |

Two real service bugs were found and fixed while closing earlier suites: PostgreSQL `DATE` values were converted with `toISOString()` and shifted a calendar day in UTC+2; and `allowedFrom` was incorrectly used as a source-state override for appointment transitions instead of relying on the canonical transition map.

One monolithic backend run in Phase 10 hit an embedded-Postgres startup timeout and two stale expected-migration lists; the lists were corrected to include `0012`, and all 18 files / 129 tests then passed in four deterministic batches. The launch-stage rerun covered 22 files / 139 tests in deterministic batches with no timeout. The focused remediation rerun corrected the forward migration to preserve the `MAIN` branch code and passed 22 files / 140 tests in five deterministic batches with no timeout. One earlier frontend run had an intermittent `PatientFileHardening.test.tsx` timeout; the isolated test and immediate full rerun were green, and the focused-remediation full run passed 20 files / 101 tests.

Phase 9/10 additions were verified against a clean embedded database and synthetic users only. No provider HTTP call, real card, sandbox credential or live webhook was used; these tests prove the provider-neutral contract, fail-closed behavior and database guards, not payment-provider correctness. Launch-stage additions used the same synthetic embedded-database harness. See [`LAUNCH_READINESS.md`](LAUNCH_READINESS.md) for the blocker register and pilot checklist.

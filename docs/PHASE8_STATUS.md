# Phase 8 — Prescriptions, laboratory workflows, and patient portal: Technical Closure

**Gate state:** Phase 8 is **technically closed**, not Production Approved. No commit, tag, push or pull request was created. The user instructed the project to continue after Phase 7 Technical Closure; that instruction satisfies the Phase 8 Entry Gate.

## Entry Gate and no-repeat scope

Phase 7 was reviewed and closed as **Technical Closure only**, not Production Approval. The user then explicitly instructed the project to continue. Work began from a read-only gap/overlap analysis and did **not** repeat:

- Phase 6/7 prescription draft/create/item/sign/amend endpoints and tests;
- append-only encounter notes and corrections;
- lab order creation/status events;
- patient-file workflows, allergies, observations or documents;
- Phase 3 portal OTP/session foundation;
- Scheduling & Reception (Phase 6).

Phase 8 added only the missing clinical decision-support, result-recording and portal data layers, then regression-tested the existing scope.

## Scope actually delivered

### Clinical

- **Medication catalog** — tenant-owned `medications` table, API list, optional `medicationId` on prescription items. No drug database or demo import is shipped; an empty catalog produces an honest `unknown` result.
- **Contraindication checks** — append-only checks with result codes `clear | conflict | unknown`. `conflict` blocks adding a conflicting item and blocks signing; `clear` means “no match in the checked data”, not medical clearance; `unknown` is allowed only with an explicit non-conclusive warning.
- **Lab results** — append-only `lab_results` versions with superseding corrections. Only the verification attestation may be updated through the transaction-local `app.lab_verification` flag; direct content updates are rejected by a trigger and by grants.
- **Permissions** — `tenant.prescriptions.check`, `tenant.labs.record`, `tenant.labs.verify` with least-privilege role grants (doctor, nurse for recording). Existing deny-by-default, permission guards, IDOR-safe 404s, CSRF/session/MFA checks, parameterized SQL and Zod validation remain in force.

### Patient portal

- Real OTP request/verify/session flow from Phase 3 is reused; no client-created session or localStorage patient selector was introduced.
- `GET /portal/me` returns only accounts authorized by `patient_portal_access`; every clinical read re-authorizes the patient id on the server before opening the tenant transaction.
- Portal summary, instructions, prescriptions, labs and messages expose only signed notes, signed/active prescriptions and verified lab results. Draft notes, unsigned prescriptions and unverified results are not returned.
- Portal messages are append-only; the message form posts through the real API. Delivery is recorded, not claimed as a notification to a doctor.
- Portal billing returns an explicit `not_available` empty state; Phase 9 owns invoices and payments.
- The browser ignores URL/localStorage patient ids and chooses only from server-returned accounts. `resetCsrfCache()` runs after OTP verification because verification creates a new portal session and CSRF cookie.

## Database migration 0010

New tables: `medications`, `contraindication_checks`, `lab_results`, `portal_messages`; new column `prescription_items.medication_id`.

Protections:

- composite tenant keys and tenant-scoped foreign keys;
- `ENABLE ROW LEVEL SECURITY` and `FORCE ROW LEVEL SECURITY` on every new table;
- policies use `app.current_tenant_id()`, not an unvalidated client setting;
- least-privilege grants: catalog `SELECT`, checks/messages `SELECT, INSERT`, results `SELECT, INSERT, UPDATE`; no `DELETE` grant;
- append-only and verification-only triggers with a transaction-local verification flag;
- forward-only `0010`; applied `0001`–`0009` were not edited.

No runtime `BYPASSRLS`, superuser, client-supplied tenant override, manual migration or test-only bypass was used.

## API additions

- `GET /tenant/medications`
- `GET|POST /tenant/prescriptions/:id/contraindication-checks`
- `GET|POST /tenant/lab-results`
- `POST /tenant/lab-results/:id/verify`
- `POST /portal/auth/otp/request`, `POST /portal/auth/otp/verify`, `GET /portal/me`
- `GET /portal/patients/:patientId/{summary,instructions,prescriptions,labs,messages,billing}`
- `POST /portal/patients/:patientId/messages`

Generated OpenAPI document: **102 paths / 126 operations** (Phase 7: 92 / 113).

## Files added / changed

- `backend/migrations/0010_phase8_clinical_portal.sql`, `backend/src/db/schema.ts`
- `backend/src/auth/permissions.ts`, `backend/src/auth/service.ts`, `backend/src/schemas/clinical.ts`, `backend/src/schemas/portal.ts`
- `backend/src/services/clinical.ts`, `backend/src/services/portal.ts`, `backend/src/routes/clinical.ts`, `backend/src/routes/portal.ts`, `backend/src/routes/portalAuth.ts`
- `backend/src/openapi/spec.ts`, `backend/docs/openapi.json`
- `backend/tests/integration/phase8ClinicalPortal.test.ts`, `backend/tests/integration/migrations.test.ts`, `backend/tests/integration/tenantIsolation.test.ts`
- `src/lib/clinicalApi.ts`, `src/lib/portalApi.ts`, `src/schemas/clinical.ts`, `src/schemas/portal.ts`
- `src/data/patientPortal.ts`, `src/components/portal/PortalPanels.tsx`, `src/components/portal/PortalHeader.tsx`, `src/components/portal/PortalTabs.tsx`
- `src/pages/PatientFilePage.tsx`, `src/pages/PrescriptionsPage.tsx`, `src/pages/LabsPage.tsx`, `src/pages/PatientPortalPage.tsx`
- `tests/phase8PortalApi.test.ts`, `tests/Phase8Portal.test.tsx`, `tests/ClinicalLists.test.tsx`, `tests/PatientFileHardening.test.tsx`
- `e2e/portalPhase8.pw.ts`
- this status document plus roadmap, security, limitations, coverage and API/migration documentation

## Verification actually run

| Check | Result |
| --- | --- |
| `npm --prefix clinic_saas/backend test` | ✅ 16 files / 108 tests passed (embedded PostgreSQL 16) |
| `npm --prefix clinic_saas/backend run typecheck` | ✅ passed |
| `npm --prefix clinic_saas/backend run lint` | ✅ passed |
| `npm --prefix clinic_saas/backend run openapi` | ✅ generated `backend/docs/openapi.json` (102 paths / 126 operations) |
| `npx vitest run` in `clinic_saas` | ✅ 18 files / 92 tests passed |
| `npm --prefix clinic_saas run lint` | ✅ passed |
| `npx tsc -b --pretty false` | ✅ passed |
| `npm --prefix clinic_saas run build` | ✅ passed; pre-existing >500 kB chunk warning only |
| `npm --prefix clinic_saas run test:e2e` | ✅ 4 Playwright Chromium tests passed |

Backend coverage includes tenant medication isolation, conflict/clear/unknown checks, sign blocking, append-only result versions, verification guards, direct-write rejection, recent-auth verification, server-authorized portal reads and cross-tenant IDOR denial. Frontend coverage includes portal API paths, tampered URL/localStorage isolation, signed/verified-only rendering, real message submission, medication selection, conflict blocking and lab result/verification UI.

**E2E scope note:** the four Playwright tests use explicit synthetic API fixtures so browser CI does not require a production database. Unknown `/api/v1` requests return `404 E2E_UNEXPECTED_REQUEST`. They prove the browser UI contract; real API/security guarantees are proven by the backend integration suite.

## Limitations / not claimed

- Not Production Ready; no legal, medical, HIPAA/GDPR/PDPL or other compliance certification.
- No drug catalogue, interaction database or allergy decision support is shipped; `clear` is not medical advice and `unknown` is explicit.
- OTP delivery provider is not configured; when disabled the API returns `503 PORTAL_OTP_UNAVAILABLE` and the UI shows the error instead of opening data.
- Portal messaging records a message; it does not claim doctor notification, delivery receipt or emergency response.
- Billing remains an honest empty state until Phase 9.
- Playwright uses synthetic fixtures, not a live seeded backend or real devices.
- The frontend build still emits the pre-existing large-chunk warning.
- No commit, tag, push or PR was created; all work is local and uncommitted.

## Explicit confirmation

Phase 8 is implemented, technically verified and **technically closed** at working-tree level. It is **not** production approved. Commit, push, PR and tag remain forbidden without a separate explicit decision.

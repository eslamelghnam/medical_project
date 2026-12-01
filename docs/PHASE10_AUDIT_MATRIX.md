# Phase 10 — Full Project Audit matrix

This matrix compares the implemented working tree with `docs/production-planning/IMPLEMENTATION_ROADMAP.md`, the phase status documents and the generated OpenAPI contract. It records observed state, not desired state.

## 1. Phase status vs Roadmap

| Phase | Roadmap intent | Observed implementation | Verdict |
| --- | --- | --- | --- |
| 1 | Planning only | Planning documents exist; no source changes were made for Phase 1 | ✅ Complete |
| 2 | Backend foundation, migrations, RLS, env, CI, OpenAPI | Fastify/Drizzle backend, 12 forward-only migrations, embedded-DB harness, strict env config, generated OpenAPI | ✅ Complete at working-tree level |
| 3 | Auth, authorization, tenant isolation | Argon2id, opaque sessions, CSRF, TOTP/recovery, portal OTP, deny-by-default guards, permission catalog, audit/access logs | ✅ Complete for planned scope; password reset was explicitly out of scope in PHASE3_STATUS |
| 4 | Platform owner, plans, tenants, subscriptions, owner UI, impersonation | CLI owner bootstrap, owner APIs, plans/tenants/subscriptions, owner dashboard; **broad impersonation explicitly out of scope** in PHASE4_STATUS | ⚠️ Roadmap item partially deferred |
| 5 | Tenant settings, branches/departments/staff/doctors, permissions, tenant selector | Tenant APIs/settings, invitations, roles/overrides, doctor profiles, guards | ✅ Complete |
| 6 | Patients/appointments | MRN/duplicate review, appointments/queue/check-in/events, timeline/record, RLS/ownership tests | ✅ Technically closed |
| 7 | Medical records/consultations | Encounters, notes/diagnoses, allergies/verification, observations, metadata-only documents, record tabs/print | ✅ Technically closed |
| 8 | Prescriptions/labs/portal | Medication catalog, contraindication checks, lab verification, real portal OTP/session/data/messages | ✅ Technically closed |
| 9 | Billing & payments | Provider-neutral invoices/attempts/ledger/refunds/outbox/APIs/jobs/UI; no provider adapter by design | ⚠️ Foundation complete; full phase blocked on D-19 |
| 10 | Hardening, testing, deployment readiness | This audit and fixes; `0012_phase10_hardening.sql`; full local regression; no live deployment or infrastructure mutation | ✅ Technically closed locally; NOT Production Ready |
| 11 | Launch and monitoring | Not started; depends on external sign-off/providers | ⛔ Not started |

## 2. OpenAPI contract snapshot

Generated `backend/docs/openapi.json`: **113 paths / 138 operations**. Regenerated after the Phase 10 refinements and verified by `npm run openapi:check`.

Implemented domain groups: health/OpenAPI, auth/session/MFA, portal OTP/data/messages/billing, platform plans/tenants/subscriptions/users/audit/owners, tenant context/settings/branches/departments/staff/roles/permissions/doctors/audit, clinical patients/allergies/observations/documents/appointments/encounters/notes/diagnoses/prescriptions/medications/contraindication checks/lab orders/results, provider-neutral billing/webhooks.

Planned-but-absent endpoints found during roadmap comparison:

- `POST /platform/owners/impersonate` (or equivalent audited expiring impersonation): Roadmap Phase 4 mentions impersonation; PHASE4_STATUS explicitly scoped it out. Security gate 4 cannot be fully evidenced without either implementing it or formally accepting its absence.
- `POST /portal/session/renew`: listed in `API_SPECIFICATION.md`; current portal session uses normal auth endpoints and has no dedicated renew route.
- `GET /portal/patients/:id/appointments`: listed in `API_SPECIFICATION.md`; current portal exposes summary/instructions/prescriptions/labs/messages/billing only.
- `PATCH /tenant/prescriptions/:id/status`: listed in the planning spec; current amend/sign flows cover status changes through dedicated endpoints.
- `GET|POST /billing/payments` and `POST /billing/invoices/:id/pay`: planning names superseded by implemented `/billing/invoices/:id/checkout` and attempt/refund ledger.
- `/health/ready` in planning vs implemented `/ready`; both documented in generated OpenAPI.

No new endpoint was invented during hardening. Scope changes were limited to validation, authorization, persistence and honesty fixes.

## 3. Security gate traceability

See [`PRODUCTION_READINESS_CHECKLIST.md`](PRODUCTION_READINESS_CHECKLIST.md). Gate 3 is verified locally. Gates 1, 2, 4, 5, 6 and 7 are partial; gate 8 (upload malware/idempotency) is not implementable without a storage provider; gate 9 requires D-19; gate 10 requires real infrastructure and a restore drill. Gate 5 has dependency audit evidence but no ZAP baseline. Gate 6 has a working-tree scan but no history scan because this workspace has no `.git` metadata.

## 4. No-regression checklist

`MIGRATION_PLAN.md` §3.2 requires preserved page behavior, no patient identity in URLs, server-driven permissions, honest empty states and no mock authority. Phase 10 verifies these through:

- Full frontend suite: 19 files / 98 tests passed.
- Full backend suite: 18 files / 129 tests passed in four deterministic batches after the migration-list correction.
- Playwright: 4 Chromium tests for record tabs/print and portal tampering/messaging passed.
- OpenAPI regeneration and check: 113 paths / 138 operations in sync.
- Secret scan and production dependency audits passed.

The only observed flake was one intermittent frontend timeout on the first full run; the isolated test and a full rerun were green.

## 5. Audit changes

Applied changes are summarized in [`PHASE10_STATUS.md`](PHASE10_STATUS.md). Key files include:

- `backend/src/db/migrate.ts`, `backend/migrations/0012_phase10_hardening.sql`, Drizzle mirrors for composite tenant FKs and refund locking.
- `backend/src/config/env.ts`, `backend/src/plugins/errorHandler.ts`, logger redaction and `backend/tests/unit/env.test.ts`.
- `backend/src/services/billing.ts` invoice/reinstatement/refund/event/revenue fixes and billing regression tests.
- `backend/src/services/clinical.ts`, `backend/src/auth/store.ts` clinical/auth fixes and new negative regression tests.
- `src/App.tsx` route-level code splitting; `src/components/clinical/ClinicalUi.tsx` and `src/pages/PatientPortalPage.tsx` dialog focus/Escape handling; portal/MFA/patient-file UI honesty fixes.
- `scripts/scan-secrets.mjs` and root `security:scan` / `security:audit` scripts.

No applied migration was edited. `0012` is forward-only and does not alter earlier migration files.

## 6. Final verdict

Phase 10 is **technically closed locally**. This is not Production Approval. Production readiness remains **NOT READY** because gates 1–10 are not all satisfied and D-19 plus infrastructure/delivery/storage decisions remain open.

# Phase 10 status — Final Hardening & Launch Readiness

**Status: Technical Closure reached. NOT PRODUCTION READY. Production Approval is not claimed.**

Phase 10 is the final planned engineering phase. All locally possible audits, fixes and regression checks were completed on the working tree. The remaining blockers are external decisions or infrastructure, not local code tasks.

## Scope

1. Full Project Audit against Roadmap and requirements.
2. Security audit (tenant isolation, RLS, auth, authorization, sessions, API security, validation, logs, secrets, webhooks).
3. Clinical workflow review from registration → reception/appointments → visit/records → prescriptions/labs → portal.
4. Phase 9 billing foundation review (integrity, idempotency, permissions, no fake payment success).
5. UI/UX review on desktop/mobile.
6. Performance audit of queries, APIs and frontend bundle.
7. Backup/recovery, migration safety, logging, monitoring, error handling, deployment config, env/production config review.
8. Implement necessary fixes without rebuilding completed modules.
9. Full regression: backend, frontend, E2E, typecheck, lint, build, OpenAPI, security tests.
10. Update Roadmap, phase status, known limitations and production readiness checklist.

## Boundaries honoured

- **D-19 remains open.** No provider selection, live payment, sandbox transaction or payment credential work was done.
- No production deployment, infrastructure mutation or real patient data.
- No Git commit, push, PR or tag.
- No production-readiness or compliance claim without evidence.
- No `any`, `@ts-ignore`, `@ts-expect-error` or `eslint-disable` was introduced.

## Audit findings and applied fixes

| Area | Finding | Applied fix |
| --- | --- | --- |
| Ops / config / docs | Migration runner had no cross-run lock or contiguous-number enforcement; production env allowed placeholder/hardened values; raw error details could leak into logs. | Added `pg_advisory_xact_lock`, migration-key `1_164_805_828`, 5-minute statement timeout, contiguous-number validation and read-only `migrationStatus`. Added production-only `superRefine` env checks. Expanded logger redaction and removed raw `err` logging from the error handler. |
| Database integrity | Some `0007` child tables still had single-column FKs, allowing a cross-tenant parent reference at the relational layer. Refund cap could race under concurrent transactions. | Added forward-only `0012_phase10_hardening.sql`: composite `(tenant_id, parent_id)` FKs with `ON DELETE RESTRICT` for appointment events, notes, diagnoses, prescriptions, items, lab orders and lab events; refund trigger now locks the invoice row before summing refunds. Updated Drizzle mirrors. |
| Billing integrity | Invoice period/due date could be client-derived; reinstatement did not require a verified paid invoice; `cancelled` was not clearly terminal; cancelled invoices could be revived; revenue omitted `refunded` and mixed currencies. | Server derives period/due date; expired→active requires verified payment; `cancelled` is terminal; verified events lock rows, are idempotent, cannot revive `cancelled`; revenue includes `refunded` and uses union currency with exclusive `to`. |
| Clinical safety | Lab verification did not require the same recent-auth step-up as signing; portal exposed superseded lab corrections; prescription amendment signer fields and item contraindication persistence had gaps; allergy verification allowed weak attestation; appointment reason was missing; duplicate check missed name+DOB. | Added fresh-session/signing-session requirement for lab verification; portal hides superseded verified corrections; amendments persist signer identity and create `draft`; contraindication `conflict` blocks item add and is persisted; allergy `isVerified` needs verifier + timestamp; appointment status changes require a reason; patient duplicate check includes normalized name + DOB. |
| Auth / sessions | MFA challenge lookup did not require `pending_mfa` and unexpired timestamps; portal OTP verify could be attempted with delivery disabled. | MFA verify now requires a live `pending_mfa` challenge with both expiry fields in the future; `PORTAL_OTP_MODE='disabled'` returns `503 PORTAL_OTP_UNAVAILABLE` and issues no session. |
| Permissions | Static platform permission map omitted billing codes. | Added `platform.invoices.*` and related billing codes to the static map; server-side checks remain authoritative. |
| UI / UX | Portal session/auth/logout/error labels were misleading; mobile account/nav lacked accessible names; MFA back did not log out; forgot-password implied delivery; signature labels could use client time; patient lookup accepted ambiguous partial identifiers; pharmacist review was pre-filled without evidence; cancel/no-show reasons were missing; owner search debounce was not wired. | Corrected Arabic labels, added `aria-label`s, MFA back calls `logout()`, honest forgot-password explanation, server `signedAt` labels, exact UUID/MRN lookup, no false prefill, required reason inputs, wired debounce. |
| Accessibility | Dialogs did not consistently trap/restore focus or close on Escape. | Added focus/Escape handling in `ClinicalUi.tsx` and `PatientPortalPage.tsx`. |
| Performance | All routes were in the initial bundle. | Route-level `lazy`/`Suspense` splitting in `src/App.tsx`; login shell stays static. |

## Regression evidence

All commands were run on the final working tree. Backend integration tests use a clean embedded PostgreSQL harness with synthetic users and fictional data only.

| Check | Result |
| --- | --- |
| Backend `npm run typecheck` | ✅ passed |
| Backend `npm run lint` | ✅ passed |
| Backend tests (`tests/unit`, `tests/api`, then integration in four batches) | ✅ **18 files / 129 tests passed** |
| Backend batch 1 — unit + API | ✅ 5 files / 27 tests |
| Backend batch 2 — tenantIsolation, migrations, platformOwnerMfa, patientPortal | ✅ 4 files / 36 tests |
| Backend batch 3 — platformManagement, phase7Records, clinicManagement, bootstrapCli, authFlow | ✅ 5 files / 35 tests |
| Backend batch 4 — clinicalCore, clinicalHardening, phase8ClinicalPortal, billingPhase9 | ✅ 4 files / 31 tests |
| Frontend `npm run lint` | ✅ passed |
| Frontend `npm run build` (`tsc -b && vite build`) | ✅ passed; output split into route chunks |
| Frontend `npm test` | ✅ 19 files / 98 tests passed |
| Playwright `npm run test:e2e` | ✅ 4 Chromium tests passed |
| Backend `npm run openapi` then `npm run openapi:check` | ✅ regenerated and in sync, **113 paths / 138 operations** |
| `npm run security:scan` | ✅ `Secret scan passed (8 rules).` |
| `npm run security:audit` | ✅ frontend production `0 vulnerabilities` |
| Backend `npm audit --omit=dev` | ✅ `0 vulnerabilities` |

Notes on the regression record:

- A first monolithic `npm test` backend run hit an embedded-Postgres startup timeout and two stale expected-migration lists. The expected lists were corrected to include `0012_phase10_hardening.sql`; the suite then passed in four deterministic batches covering all 18 files / 129 tests.
- The first full frontend run had one intermittent `PatientFileHardening.test.tsx` timeout; the isolated test and the immediate full rerun both passed (19 files / 98 tests).
- Backend dev dependencies retain moderate `drizzle-kit`/`esbuild` advisories; production dependencies have no high/critical advisories.
- E2E uses explicit synthetic API fixtures. It proves the browser contract, not a live seeded backend or real devices.

## New negative tests added in Phase 10

- `patientPortal.test.ts`: OTP verification fails closed in `disabled` mode with no session cookie.
- `platformOwnerMfa.test.ts`: expired MFA challenge is rejected.
- `clinicalHardening.test.ts`: lab verification requires recent authentication.
- `phase8ClinicalPortal.test.ts`: superseded verified lab correction is hidden from the portal while retained in the clinical trail.
- `billingPhase9.test.ts`: verified payment cannot revive a cancelled subscription; concurrent refunds cannot exceed the paid-invoice cap.

## Gate verdict

The 10 security gates are **not all satisfied**: only gate 3 is verified locally; gates 1, 2, 4, 5, 6 and 7 are partial; gates 8 and 10 are not satisfied; gate 9 is blocked by D-19. See [`PRODUCTION_READINESS_CHECKLIST.md`](PRODUCTION_READINESS_CHECKLIST.md). This phase therefore ends at **Technical Closure only**. It does not produce Production Approval, a compliance claim, a provider-specific payment integration, or a deployment decision.

## Deliberate non-actions

- No real patient data, no live/sandbox payment, no provider adapter.
- No private object storage, malware scanner or delivery provider integration.
- No production Terraform, DNS, Secrets Manager, dashboards, alerts, backup or restore drill.
- No commit, push, pull request or tag.

Full traceability is in [`PHASE10_AUDIT_MATRIX.md`](PHASE10_AUDIT_MATRIX.md), [`TEST_COVERAGE.md`](TEST_COVERAGE.md) and [`KNOWN_LIMITATIONS.md`](KNOWN_LIMITATIONS.md).

## Post-Phase 10 launch preparation update

This section records later operational-readiness work; it does not reopen or renumber Phase 10 and does not create an artificial Phase 11. Locally added evidence: exhaustive RLS table coverage (gate 1 ✅), OpenAPI auth/CSRF coverage of all 138 operations, log redaction/raw-error fixture (gate 7 ✅), API baseline security headers with production-only HSTS, history-capable secret scanner with honest skip, and `npm run launch:preflight`. Final launch-stage regression: backend 22 files / 139 tests, frontend 19 files / 98 tests, Playwright 4 tests, preflight/typecheck/lint/build/OpenAPI check/audits all passed. History scanning remains unevidenced because this workspace has no `.git`. A later **focused remediation** added forward-only `0013_actor_context_hardening.sql`, allergy/document timeline consistency and a local frontend document CSP; its regression is backend 22 files / 140 tests and frontend 20 files / 101 tests, with no change to the phase verdict. See [`FOCUSED_SECURITY_REMEDIATION.md`](FOCUSED_SECURITY_REMEDIATION.md) and [`LAUNCH_READINESS.md`](LAUNCH_READINESS.md). Verdict is unchanged: **Technical Closure only, NOT PRODUCTION READY**.

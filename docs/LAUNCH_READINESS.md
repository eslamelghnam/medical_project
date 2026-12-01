# Launch Preparation & Production Readiness Execution

**Verdict: NOT READY.** This is an operational readiness stage after Phase 10 Technical Closure. It is **not a new Phase 11** and does **not** change the Phase 10 verdict. No production deployment, live patient data, live payment, provider credential, public exposure or irreversible infrastructure change was made.

This document records the complete blocker register, classification, prioritisation, locally executed work, evidence, and the practical pilot checklist. A checked item here means the evidence was actually produced on this working tree; it is not a promise about an unbuilt environment.

## 1. Classification and priority

| Code | Meaning |
| --- | --- |
| **L** | Can be completed locally without external services or owner decision. |
| **I** | Requires infrastructure, external account, tooling, device or source-control history. |
| **D** | Requires an explicit owner decision or approval. |
| **R** | Requires security, clinical, legal, regulatory or independent external validation. |

Priority is driven by: patient safety → data integrity → security → operational reliability → launch risk.
**P0** = must be closed before any pilot with real users; **P1** = must be closed before broader rollout; **P2** = track and schedule.

## 2. Complete remaining blocker register

Legend: ✅ verified locally · ⚠️ partial / evidence gap · ❌ not satisfied · 🛑 blocked by owner decision or unavailable environment.

### 2.1 Ten security gates

| ID | Gate / blocker | Class | Priority | Status | Evidence / remaining work |
| --- | --- | --- | --- | --- | --- |
| G1 | RLS isolation for every tenant-owned table | L | P0 | ✅ | `backend/tests/integration/rlsCoverage.test.ts` verifies ENABLE RLS, FORCE RLS and ≥1 policy on all 33 tenant-owned tables, classifies all 38 `tenant_id` tables, and checks BYPASSRLS/SUPERUSER off all four runtime roles. 3 tests passed. |
| G2 | Auth + permission denial test for every API endpoint | L+R | P0 | ⚠️ | `backend/tests/api/openapiAuthCoverage.test.ts` verifies all 138 operations are either protected by `SessionCookie` (and `CsrfToken` for mutations) or in an explicit public set. Behavioral denial matrix for all 138 operations is still not evidenced. |
| G3 | Portal tampering E2E isolation | I | P0 | ✅ | `e2e/portalPhase8.pw.ts` and `phase8ClinicalPortal.test.ts` pass with tampered identifiers. Evidence uses synthetic fixtures, not a live seeded backend. |
| G4 | Public owner creation / expiring audited impersonation | D+R | P0 | ⚠️ | Owner bootstrap, MFA, replay/expiry tests pass. Broad impersonation is explicitly out of scope; no audited expiring impersonation endpoint exists to verify. Owner must accept scope or commission it. |
| G5 | ZAP baseline + dependency audit | L+I | P0 | ⚠️ | Production audits 0 vulnerabilities; local baseline API security headers added and tested. OWASP ZAP baseline unavailable locally; dev-only `drizzle-kit`/`esbuild` advisories remain. |
| G6 | Secret scan on working tree and history | L+I | P0 | ⚠️ | Working-tree scan passed (8 rules). `security:scan:history` now exists but reports **SKIPPED — no `.git` metadata; history is not evidenced**. History must be run in a repository clone. |
| G7 | Log/error-tracker scan: no PHI, tokens, raw OTP | L | P0 | ✅ | `backend/tests/api/logRedaction.test.ts` captures real Fastify logs and proves credentials, OTP codes, national ID, raw body, signature and headers are redacted; raw thrown error text is neither logged nor returned. 2 tests passed. |
| G8 | Upload malware/idempotency tests | I+R | P0 | ❌ | No private object storage, upload flow or malware scanner. Documents remain metadata-only with `downloadUrl: null`. Needs provider, retention policy and clean/infected/wrong-type/oversized tests. |
| G9 | Payment webhook signature/replay tests | D+I+R | P0 | 🛑 | D-19 open. Provider-neutral deduplication/amount/currency/idempotency tests pass; `none` adapter fails closed. No provider signature algorithm, adapter, sandbox or signature/replay test. |
| G10 | Restore drill + health/metrics/alerts evidence | I+R | P0 | ❌ | No production infrastructure, backup automation, PITR, restore drill, dashboards or validated alert routing. Runbook templates now exist but are explicitly unexecuted. |

### 2.2 Functional, clinical and data integrity

| ID | Blocker | Class | Priority | Status | Evidence / remaining work |
| --- | --- | --- | --- | --- | --- |
| F1 | Clinical workflow E2E against live seeded backend and real devices | I+R | P0 | ⚠️ | Synthetic-data regression passes from registration → appointment → encounter → prescription/lab → portal. No live seeded E2E, tablet/mobile device matrix or clinical acceptance sign-off. |
| F2 | Billing lifecycle with real provider | D+I+R | P0 | 🛑 | Provider-neutral integrity passes; D-19 blocks checkout/refund/signature/settlement/reconciliation. |
| F3 | UI/UX desktop/mobile/RTL/a11y evidence | I+R | P1 | ⚠️ | Arabic labels, accessible names, focus/Escape, route splitting covered by tests. No axe audit, 800px/tablet/real-device matrix or bundle-budget enforcement. |
| F4 | Migration rollback / forward-only operations | I+R | P0 | ⚠️ | Forward chain `0001`–`0013` verified; no down migration by design. Production rollback procedure and rehearsal missing. |
| F5 | Full local regression | L | P0 | ✅ | Backend 22 files / 140 tests; frontend 20 files / 101 tests; Playwright 4; preflight (including CSP checks), typecheck, lint, build, OpenAPI check, scans and audits all passed. |
| F6 | Doctor ownership of allergies/documents inconsistent with model | D+R | P1 | ⚠️ | List, record and timeline now consistently use the documented owned-encounter rule; regression added. A recorder-only object ACL remains an open product/clinical decision; see `FOCUSED_SECURITY_REMEDIATION.md`. |
| F7 | Doctor-owned clinical access depends on service-layer checks | R | P0 | ⚠️ | RLS/triggers are defence in depth; ownership checks must be re-reviewed for every doctor-owned endpoint before clinical sign-off. |
| F8 | `SECURITY DEFINER` platform functions trust caller-supplied admin IDs | L+R | P0 | ✅ | `0013_actor_context_hardening.sql` binds all three sensitive platform functions to the verified transaction admin context; direct DB regression proves missing/mismatched IDs are rejected. |
| F9 | Frontend document CSP and local-font verification | L+I | P0 | ⚠️ | Generated CSP meta and local-only fonts verified in source and built HTML; real-domain hosting headers, TLS/WAF and ZAP baseline still unverified. |

### 2.3 Owner decisions / external prerequisites

| ID | Blocker | Class | Priority | Status | Evidence / remaining work |
| --- | --- | --- | --- | --- | --- |
| D1 | **D-19** payment provider selection and written terms | D | P0 | 🛑 | Provider, fees, settlement, refunds, credentials, signature algorithm, event mapping, DPA/residency/PCI scope all open. No adapter added. |
| D2 | Data residency region, DNS ownership, RPO/RTO | D+I | P0 | ❌ | No confirmed values or provisioned environment. |
| D3 | OTP and notification delivery provider | D+I+R | P0 | ❌ | `PORTAL_OTP_MODE='disabled'` fails closed with `503 PORTAL_OTP_UNAVAILABLE`. SMS/email/WhatsApp vendor, templates, consent and delivery receipts missing. |
| D4 | Private object storage, malware scanning, retention | D+I+R | P0 | ❌ | See G8. Owner must select provider and retention/classification policy. |
| D5 | Production AWS/Terraform, Secrets Manager/KMS, TLS, monitoring, alerts, backup | D+I | P0 | ❌ | No production infrastructure was created or modified. |
| D6 | Shared Redis / ElastiCache rate limiting decision | D+I | P0 | ❌ | Current limiters are process-local. Multi-instance deployment needs shared store decision and test. |
| D7 | Legal/medical/compliance scope and sign-off | D+R | P0 | ❌ | No HIPAA/GDPR/PDPL/NPHIES or other compliance claim. Counsel/clinical reviewer must define applicable scope. |
| D8 | Impersonation scope acceptance | D+R | P1 | ⚠️ | See G4. Accept explicit exclusion or fund audited expiring implementation. |
| D9 | Password reset and refresh-rotation product/security decision | D+R | P1 | ❌ | Not implemented; adding these changes session/security model and delivery requirements. Requires owner/security approval before work. |
| D10 | Portal clinical data requests/renewal and portal appointments product scope | D | P2 | ❌ | Not implemented. Requires product decision; not a launch blocker for the currently documented pilot scope. |

### 2.4 Payment / D-19 prerequisite packet

| ID | Blocker | Class | Priority | Status | Evidence / remaining work |
| --- | --- | --- | --- | --- | --- |
| P1 | Written fee, tax and settlement schedule | D | P0 | 🛑 | Must be supplied by owner; not encoded. |
| P2 | Provider sandbox credentials and test merchant | D+I | P0 | 🛑 | None used; no live/sandbox HTTP call. |
| P3 | Signature algorithm and raw-body verification adapter | D+R | P0 | 🛑 | `none` adapter fails closed; adapter interface exists but no provider implementation. |
| P4 | Event mapping: paid/failed/refunded/chargeback | D+R | P0 | 🛑 | Provider-neutral ledger exists; mapping undecided. |
| P5 | Signature/replay/amount/currency sandbox tests | I+R | P0 | 🛑 | Provider-neutral replay tests pass; provider-specific tests blocked. |
| P6 | Checkout/refund endpoint and reconciliation job | D+I | P0 | 🛑 | Endpoints fail closed with `503 PAYMENT_PROVIDER_NOT_CONFIGURED`. |
| P7 | Notification/outbox real delivery | D+I | P1 | ❌ | Job reports `delivered: 0, unavailable: true` and leaves rows pending. |
| P8 | DPA / PCI / residency review for provider | D+R | P0 | 🛑 | No provider chosen; no compliance claim. |

### 2.5 Security, platform and release operations

| ID | Blocker | Class | Priority | Status | Evidence / remaining work |
| --- | --- | --- | --- | --- | --- |
| O1 | Production secrets/env validation in real deployment | I+R | P0 | ❌ | Local production `superRefine` tests pass; no real Secrets Manager/KMS values verified. |
| O2 | Domain, TLS, ALB/WAF, network security groups | I | P0 | ❌ | No DNS/TLS/network change made. |
| O3 | CI/CD release, smoke suite, rollback rehearsal | I+D | P0 | ❌ | Local preflight script added; no production CI/CD or deployment executed. |
| O4 | Monitoring dashboards, alert routing, on-call rotation | I+D | P0 | ❌ | Template runbooks added; no alerts tested. |
| O5 | Tenant onboarding and isolation verification in production | I+R | P0 | ⚠️ | Local RLS coverage now complete; production onboarding run and tenant acceptance missing. |
| O6 | Incident response and support process | D+R | P1 | ⚠️ | Template runbook added; needs owner contacts, escalation and drill. |
| O7 | National ID key rotation / envelope encryption | I+R | P1 | ❌ | HMAC/AES-GCM implemented; rotation and KMS ownership unresolved. |
| O8 | Backend dev dependency advisories | L+R | P2 | ⚠️ | Moderate `drizzle-kit`/`esbuild` advisories remain; production runtime audits clean. Upgrade requires regression/security review. |
| O9 | Password/refresh/session hardening features | D+R | P1 | ❌ | See D9. |
| O10 | Load test (k6) and concurrency beyond embedded DB | I+R | P1 | ❌ | No k6 artifact; embedded-DB race tests pass only for covered paths. |

### 2.6 Clinical/data scope gaps (not claimed as implemented)

- No drug database, external interaction repository or allergy catalogue; `clear` means “no match in checked data” and `unknown` is non-conclusive.
- ICD-10 codes are format-validated only; no code catalogue.
- Lab results are append-only text with reference ranges; no HL7/FHIR or full LIS.
- Claims, insurance, external pharmacies, recurring auto-charge and provider-specific reconciliation are absent.
- No real patient data was used; all evidence is synthetic.

These are documented scope limits, not silent defects. Any pilot must state them to users and clinical reviewers.

## 3. Locally executed tasks in this stage

1. **Closed G1 locally** — added exhaustive RLS coverage test over all tenant-owned tables, table classification and runtime-role BYPASSRLS checks.
2. **Improved G2 evidence** — added OpenAPI contract test over all 138 operations for session/CSRF security declarations and explicit public-set enumeration.
3. **Closed G7 locally** — added Fastify log capture fixture proving redaction and no raw-error leakage; added a test-only `loggerStream` option to `buildApp`.
4. **Improved G5 locally** — added API baseline security headers (`nosniff`, referrer policy, frame denial, restrictive API CSP) and production-only HSTS, with tests. This does **not** verify the frontend document CSP or TLS deployment.
5. **Improved G6 tooling** — secret scanner now supports `--history` / `--all`, explicitly reports skip when `.git` is absent, and never claims history evidence. Added `npm run security:scan:history`.
6. **Added repeatable local gate** — `npm run launch:preflight` runs secret scan, OpenAPI sync check, backend/frontend typecheck/lint, frontend CSP regression, frontend build, built-HTML CSP check and an explicit “local checks only” disclaimer.
7. **Added operational runbook templates** — backup/restore, incident response, clinic onboarding and release/rollback. They are templates requiring execution and sign-off; none are claimed tested.
8. **Updated readiness documentation** — this document plus checklist, limitations, test coverage, Phase 10 status and roadmap now reflect the new evidence and unchanged blockers.
9. **Removed residual explicit `any` test types** — two older integration test helpers used `Record<string, any>`; they now use `Record<string, unknown>` with typed local shapes. No `any`, `@ts-ignore`, `@ts-expect-error` or `eslint-disable` remains in project source, tests, scripts or e2e code.
10. **Hardened F8 at the DB boundary** — added `0013_actor_context_hardening.sql`, `app.current_admin_id()` and admin-context checks on the three sensitive platform `SECURITY DEFINER` functions; `withPlatformTransaction` sets the GUC from the verified session. Direct DB regression proves missing/mismatched admin IDs are rejected.
11. **Aligned F6 locally** — allergy/document timeline ownership now uses the same owned-encounter rule as list and record paths; regression proves two treating doctors see the same allergy/document set in all three views. The recorder-only object ACL question is documented as an open product/clinical decision, not guessed.
12. **Closed F9 locally** — removed external font hosts, generated a strict production CSP meta policy with dev-only HMR allowances, and added source plus built-HTML checks to the preflight.
13. **Added focused remediation report** — `docs/FOCUSED_SECURITY_REMEDIATION.md` records classification, trust boundaries, non-destructive abuse scenarios, exact fixes, tests and residual status in Arabic.

No payment provider, delivery provider, storage provider, production secret, real patient data or infrastructure was touched. No commit, push, PR or tag was created.

## 4. Files changed in this stage

**Backend source**
- `backend/src/app.ts` — optional `loggerStream` test sink; registers security headers.
- `backend/src/plugins/securityHeaders.ts` — new baseline API headers and production-only HSTS.
- `backend/src/services/platform.ts` — `withPlatformTransaction` sets the transaction admin context; three sensitive callers pass the verified session admin id.
- `backend/src/services/clinical.ts` — allergy/document timeline ownership uses the owned-encounter rule consistently.

**Backend migrations**
- `backend/migrations/0013_actor_context_hardening.sql` — forward-only admin-context hardening; earlier migrations untouched.

**Backend tests**
- `backend/tests/integration/rlsCoverage.test.ts` — new exhaustive RLS coverage.
- `backend/tests/api/openapiAuthCoverage.test.ts` — new 138-operation auth contract coverage.
- `backend/tests/api/logRedaction.test.ts` — new log/PHI/raw-error fixture.
- `backend/tests/api/securityHeaders.test.ts` — new header assertions.
- `backend/tests/integration/clinicManagement.test.ts`, `backend/tests/integration/platformManagement.test.ts` — residual `Record<string, any>` helpers replaced with typed `unknown` records and local shapes.
- `backend/tests/integration/platformContext.ts` — synthetic platform admin and verified-context fixture.
- `backend/tests/integration/platformManagement.test.ts` — direct DB admin-context regression.
- `backend/tests/integration/clinicalHardening.test.ts` — allergy/document ownership consistency regression.
- `backend/tests/integration/clinicManagement.test.ts`, `clinicalCore.test.ts`, `phase7Records.test.ts`, `phase8ClinicalPortal.test.ts`, `migrations.test.ts`, `tenantIsolation.test.ts` — fixtures and migration-chain lists updated for `0013`.

**Frontend / scripts / root**
- `index.html` — generated CSP meta placeholder and no external font links.
- `vite.config.ts` — Vite plugin injects the generated CSP; dev-only allowances isolated.
- `src/lib/frontendCsp.ts` — pure CSP builder shared by build and tests.
- `src/index.css` — local/system font stacks instead of remote font dependencies.
- `.env.example` — optional `VITE_CSP_CONNECT_ORIGINS`.
- `tests/frontendCsp.test.ts` — source and builder CSP regression.
- `scripts/check-built-csp.mjs` — built `dist/index.html` CSP check.
- `scripts/scan-secrets.mjs` — optional git-history scanning with honest skip.
- `scripts/launch-preflight.mjs` — local preflight runner, now including CSP checks.
- `package.json` — `security:scan:history` and `launch:preflight` scripts.

**Documentation**
- `docs/LAUNCH_READINESS.md` — this document.
- `docs/FOCUSED_SECURITY_REMEDIATION.md` — Arabic focused remediation report.
- `docs/ops/BACKUP_RESTORE_RUNBOOK.md`, `docs/ops/INCIDENT_RESPONSE_RUNBOOK.md`, `docs/ops/PILOT_CLINIC_ONBOARDING.md`, `docs/ops/RELEASE_ROLLBACK_RUNBOOK.md` — unexecuted templates.
- `docs/PRODUCTION_READINESS_CHECKLIST.md`, `docs/KNOWN_LIMITATIONS.md`, `docs/TEST_COVERAGE.md`, `docs/PHASE10_STATUS.md`, `docs/MIGRATIONS.md`, `docs/SECURITY.md`, `docs/production-planning/IMPLEMENTATION_ROADMAP.md` — updated evidence and stage note.

`backend/docs/openapi.json` was checked and remained in sync (113 paths / 138 operations); it was not changed.

## 5. Tests and exact outcomes

| Command | Exact outcome |
| --- | --- |
| `npm run launch:preflight` | ✅ Passed local checks only. Secret scan 8 rules; OpenAPI in sync; backend typecheck/lint; frontend lint/typecheck/build; frontend CSP regression and built-HTML CSP check. History scan not requested. Explicit non-readiness notice printed. |
| `npm --prefix backend test -- --run tests/unit tests/api` | ✅ 8 files / 34 tests passed. |
| Focused integration batch 1 (`platformManagement`, `migrations`, `tenantIsolation`) | ✅ 3 files / 34 tests passed. |
| Focused integration batch 2 (`clinicalHardening`, `phase7Records`) | ✅ 2 files / 14 tests passed. |
| Focused integration batch 3 (`clinicManagement`, `clinicalCore`, `phase8ClinicalPortal`) | ✅ 3 files / 26 tests passed. |
| Focused integration batch 4 (`rlsCoverage`, `platformOwnerMfa`, `patientPortal`, `bootstrapCli`, `billingPhase9`, `authFlow`) | ✅ 6 files / 32 tests passed. |
| **Backend total** | ✅ **22 files / 140 tests passed**. |
| `npm test` (frontend) | ✅ 20 files / 101 tests passed. |
| `npm run test:e2e` | ✅ 4 Playwright Chromium tests passed. |
| `npm run security:audit` | ✅ `Secret scan passed (8 rules).` / `found 0 vulnerabilities`. |
| `npm audit --omit=dev` (backend) | ✅ `found 0 vulnerabilities`. |
| `npm run security:scan:history` | ⚠️ `Git history scan SKIPPED (no .git metadata); history is not evidenced.` Working-tree scan still passed; history gate remains unproven. |
| Backend `npm run typecheck` / `npm run lint` | ✅ passed. |
| Frontend `npm run lint` / `npm run build` | ✅ passed; route-level chunks produced. |
| Backend `npm run openapi:check` | ✅ OpenAPI document in sync. |

Backend suites were executed in deterministic batches as in Phase 10 to avoid the known embedded-Postgres startup timeout. The new `0013` migration initially dropped the `MAIN` branch code; it was corrected before final evidence and all affected batches were rerun green. No forbidden patterns (`any`, `@ts-ignore`, `@ts-expect-error`, `eslint-disable`) were introduced.

## 6. Tasks requiring owner decision

1. Close **D-19** with provider, written fees/taxes/settlement, credentials, signature algorithm, event mapping, DPA/PCI/residency scope.
2. Confirm data residency region, DNS ownership, RPO and RTO.
3. Select OTP/notification delivery provider and consent/template policy.
4. Select private object storage, malware scanner and retention policy.
5. Choose shared Redis/ElastiCache for multi-instance rate limiting.
6. Accept or fund audited expiring impersonation (G4/D8).
7. Define legal/medical/compliance scope and appoint clinical/legal reviewers.
8. Decide password reset, refresh rotation and portal clinical request/appointment scope.
9. Authorise any production deployment, rollout and pilot go/no-go.

## 7. External accounts, services and infrastructure required

- Cloud account and IaC pipeline for ALB/ECS or equivalent, RDS/PostgreSQL, Redis/ElastiCache, private object storage, CDN, Route 53 and ACM.
- Secrets Manager/KMS with production env values and rotation policy.
- Monitoring/error tracking, dashboards, alert routing and on-call rotation.
- Backup/PITR automation and a staging environment for a real restore drill.
- OWASP ZAP runner, axe/load tooling, real devices and a repository with git history.
- Payment provider sandbox and delivery-provider sandbox accounts after decisions above.
- Production domain and TLS certificate under owner control.

## 8. Security and clinical risks still open

- No production tenant onboarding or production isolation evidence; local RLS coverage is now complete but deployment is unbuilt.
- No endpoint-by-endpoint behavioral denial matrix for 138 operations.
- Frontend document CSP is generated and checked locally, but no real-domain header/nonce verification, TLS/WAF evidence or tested alerting exists.
- Shared rate limiting undecided; process-local limiters are insufficient for multiple instances.
- `SECURITY DEFINER` platform DB functions are now bound to the verified transaction admin context; future signature/helper changes must re-run the regression.
- Allergy/document access is consistent locally under the owned-encounter model; the recorder-only object-ACL decision and broader doctor-owned endpoint review remain open.
- No malware scanning, private uploads or retention enforcement.
- OTP delivery fails closed; no identity-proofing or delivery receipt exists.
- D-19 remains open: no real payment success, signature verification or reconciliation.
- No live clinical acceptance, no drug/interaction catalogue, no LIS/HL7, no real-device accessibility proof.
- No legal/regulatory compliance claim is supported.

## 9. Realistic Pilot launch checklist

Every box must have an artefact reference and named sign-off before a pilot with real users. **All are currently unchecked.**

### 9.1 Decisions and governance
- [ ] D-19 closed with written provider terms and DPA/PCI/residency review.
- [ ] Region, DNS, RPO/RTO, retention and data-classification policy signed.
- [ ] OTP/notification, object-storage/malware and shared-cache vendors selected.
- [ ] Clinical and legal reviewers appointed; pilot scope and exclusions signed.
- [ ] Go/no-go authority named; rollback authority named.

### 9.2 Infrastructure and secrets
- [ ] Production environment provisioned via reviewed IaC; no manual untracked changes.
- [ ] TLS certificate, ALB/WAF, network rules and health checks verified.
- [ ] Secrets Manager/KMS values validated by production `env` checks; no placeholders/loopback.
- [ ] Locally generated frontend CSP and local fonts accepted; verify cache/security headers and CSP on the real domain (local source/build checks passed).
- [ ] Shared rate limiter verified across at least two application instances.

### 9.3 Data integrity and recovery
- [ ] Migrations `0001`–`0013` applied exactly once in production-equivalent staging.
- [ ] Backup schedule and PITR window configured with owner-approved RPO/RTO.
- [ ] Restore drill executed into an isolated environment and verification queries signed.
- [ ] Rollback procedure rehearsed; see `docs/ops/RELEASE_ROLLBACK_RUNBOOK.md`.

### 9.4 Security gates
- [ ] G1–G3 evidence reviewed (G1/G3 now local ✅; G3 still needs live-seed equivalence).
- [ ] G4 scope accepted or impersonation implemented and audited.
- [ ] G5 ZAP baseline clean and dev advisories dispositioned.
- [ ] G6 git-history secret scan executed in the real repository.
- [ ] G7 log fixture evidence reviewed; production error-tracker redaction verified.
- [ ] G8 upload/malware/idempotency tests passed with real private storage.
- [ ] G9 provider signature/replay/sandbox tests passed; reconciliation verified.
- [ ] G10 dashboards, alerts and restore drill evidenced.
- [ ] Endpoint denial matrix completed for all 138 operations.

### 9.5 Clinical and tenant readiness
- [ ] Pilot clinic onboarded through the documented checklist with a named owner.
- [ ] Tenant isolation verified in the deployed environment with synthetic cross-tenant attempts.
- [ ] Clinical workflow acceptance run with synthetic records and signed clinical reviewer notes.
- [ ] Owned-encounter allergy/document model accepted, or recorder-only object ACL decided and implemented; see `FOCUSED_SECURITY_REMEDIATION.md`.
- [ ] No demo data, demo banners or false claims in the pilot environment.

### 9.6 Payments and notifications
- [ ] Provider adapter deployed; webhook authenticity verified from raw bytes.
- [ ] Sandbox checkout, refund, replay and amount/currency mismatch tests passed.
- [ ] Notification outbox delivery tested with real receipts; no false “delivered” state.
- [ ] Portal OTP delivery tested with real provider and fail-closed fallback confirmed.

### 9.7 Release and support
- [ ] Support/incident runbooks populated with real contacts and escalation.
- [ ] Smoke suite run on production domains: health, ready, login, tenant selection, core clinical flow.
- [ ] Alert firing test completed; on-call rotation active.
- [ ] Pilot monitoring window and post-launch review date scheduled.

## 10. Verdict

**NOT READY.** The locally actionable work for this stage and the focused remediation is complete: three security gates are locally verified (G1, G3, G7), G2 and G5 have stronger local evidence, G6 tooling is honest but unevidenced, F8 is locally closed, F6 is locally consistent with an explicit product decision still required, and F9 is locally closed with real-domain verification still required. All remaining blockers require owner decisions, external accounts/infrastructure or independent security/clinical/legal validation. This repository supports **pilot review preparation only**; it does not support a pilot launch with real users or real patient data.

Runbooks: [`BACKUP_RESTORE_RUNBOOK.md`](ops/BACKUP_RESTORE_RUNBOOK.md), [`INCIDENT_RESPONSE_RUNBOOK.md`](ops/INCIDENT_RESPONSE_RUNBOOK.md), [`PILOT_CLINIC_ONBOARDING.md`](ops/PILOT_CLINIC_ONBOARDING.md), [`RELEASE_ROLLBACK_RUNBOOK.md`](ops/RELEASE_ROLLBACK_RUNBOOK.md).

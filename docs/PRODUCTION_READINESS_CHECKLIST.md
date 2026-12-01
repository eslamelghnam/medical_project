# Production readiness checklist (Phase 10)

**Verdict: NOT PRODUCTION READY.** Phase 10 reached **Technical Closure only**. This checklist records evidence, not intent. A checked item requires a reproducible local test/artifact or an independently verified operational artifact. Unchecked items are blockers or explicit owner decisions, not implicit promises.

Legend: ✅ verified locally · ⚠️ partial / needs external evidence · ❌ not satisfied · 🛑 blocked by owner decision or unavailable environment.

## 1. Security gates (`production-planning/SECURITY_MODEL.md` §8)

| # | Gate | Status | Evidence / remaining work |
| --- | --- | --- | --- |
| 1 | PostgreSQL RLS isolation suite passes for every tenant-owned table | ✅ | Launch stage added `backend/tests/integration/rlsCoverage.test.ts`: ENABLE/FORCE RLS and ≥1 policy on all 33 tenant-owned tables, classification of all 38 `tenant_id` tables, and no BYPASSRLS/SUPERUSER on four runtime roles. 3 tests passed. |
| 2 | Every API endpoint has auth + permission denial test | ⚠️ | Launch stage added OpenAPI contract coverage for all 138 operations (session + CSRF or explicit public set). Behavioral denial matrix for every operation is still not evidenced. |
| 3 | Portal E2E proves URL/localStorage tampering cannot expose another patient | ✅ | `e2e/portalPhase8.pw.ts` and `backend/tests/integration/phase8ClinicalPortal.test.ts` pass with tampered identifiers; only server-authorized signed/verified data renders. E2E uses synthetic fixtures, not a live seeded backend. |
| 4 | Owner account cannot be created publicly; impersonation audited and expires | ⚠️ | Owner bootstrap/one-time activation, MFA and privilege tests pass. Broad impersonation was explicitly scoped out in PHASE4_STATUS; there is no audited expiring impersonation endpoint to verify. |
| 5 | OWASP ZAP baseline and dependency audit: no unresolved high/critical | ⚠️ | Production audits report `0 vulnerabilities`; launch stage added tested API security headers and production-only HSTS. Backend dev retains moderate `drizzle-kit`/`esbuild` advisories. OWASP ZAP is not available locally. |
| 6 | Secret scan on working tree and history | ⚠️ | `npm run security:scan` passed with 8 rules. `security:scan:history` now exists but reports `SKIPPED (no .git metadata); history is not evidenced`. |
| 7 | Log/error-tracker scan: no PHI, tokens or raw OTP codes | ✅ | Launch stage added `backend/tests/api/logRedaction.test.ts`: captured real Fastify logs prove redaction of credentials, OTP, national ID, raw body and signature headers; raw thrown error text is not logged or returned. 2 tests passed. |
| 8 | Upload malware/idempotency tests (clean/infected/wrong-type/oversized) | ❌ | No private storage/upload/malware-scanning provider is implemented; documents remain metadata-only with `downloadUrl: null`. |
| 9 | Payment webhook signature/replay tests | 🛑 | Provider-neutral replay/amount/currency/idempotency tests pass. Real signature verification and sandbox replay tests require D-19. The `none` adapter fails closed. |
| 10 | Restore drill and health/metrics/alerts evidence | ❌ | No production infrastructure, backup automation, restore drill, dashboards or validated alert routing exist. |

## 2. Functional and data integrity

| Area | Status | Evidence / remaining work |
| --- | --- | --- |
| Clinical workflows end-to-end | ⚠️ | Registration → appointment → encounter → prescription/lab → portal regression passes with synthetic data and new freshness/verification/supersession tests. No live seeded clinical E2E or real-device run. |
| Billing lifecycle / financial integrity | ⚠️ | Provider-neutral lifecycle, server-derived invoice dates, verified-event locking, terminal cancellation, refund cap race and revenue fixes are covered by tests. D-19 blocks real payments. |
| UI/UX desktop/mobile/RTL/a11y | ⚠️ | Arabic labels, accessible names, focus/Escape handling and route splitting fixed and covered by frontend/Playwright tests. No accessibility audit tool or real-device matrix was run. |
| Migration safety / forward-only chain | ✅ | `0001`–`0013` apply in order on a clean embedded database and are asserted exactly once. `0012` and `0013` are forward-only and do not edit applied migrations. Rollback requires a new reviewed forward migration. |
| Full regression | ✅ | Focused-remediation final run: backend 22 files / 140 tests, frontend 20 files / 101 tests, Playwright 4 tests, `npm run launch:preflight` (including CSP checks), typecheck/lint/build, OpenAPI sync check, secret scan and production dependency audits all passed. Backend ran in deterministic batches to avoid the known embedded-Postgres startup timeout; all files were covered. |

## 3. Owner decisions / external prerequisites

- **D-19** payment provider, written fees/settlement, sandbox credentials, signature algorithm, event mapping, DPA/data residency/PCI review.
- Data residency region / DNS ownership / RPO / RTO confirmation.
- Real SMS/email/WhatsApp delivery provider for OTP and notifications. Current production OTP mode fails closed.
- Private object storage + malware scanning + retention policy before upload gate 8 can pass.
- Production AWS/Terraform, Secrets Manager, TLS, monitoring dashboards, alert routing, backup/restore drill.
- Shared Redis/ElastiCache decision: current rate limiters are process-local, not shared across instances.
- Legal/medical/compliance sign-off; no compliance claim is made.

## 4. Residual technical limitations still open locally

- Exhaustive RLS table loop is now closed locally; the 138-operation **behavioral** denial matrix is still not evidenced.
- `SECURITY DEFINER` platform functions are now bound to the verified transaction admin context (`0013`); future signature or transaction-helper changes must re-run the regression.
- Allergy/document ownership is now consistent across list, record and timeline under the owned-encounter model; a recorder-only object ACL remains an open product/clinical decision.
- Doctor-owned clinical object access still depends on correct service-layer ownership checks in addition to RLS/triggers.
- Frontend document CSP is generated and checked locally; real-domain CSP/nonce, TLS and WAF deployment are not verified. API response headers are covered locally.
- Frontend and backend dev dependency advisories are not production runtime issues but remain in the dependency report.

## 5. Explicit non-claims

No production deployment, live patient data, live payment, provider certification, HIPAA/GDPR/PDPL/NPHIES compliance, or Production Approval is claimed by this repository. Phase 10 is complete as **Technical Closure only**, which is distinct from Production Readiness. After the launch-preparation stage, gates **1, 3 and 7** are verified locally; gates **2, 5 and 6** have stronger partial evidence; gates **4** remains scope-blocked, **8/10** are not satisfied and **9** is blocked by D-19. Therefore this project is **NOT READY** for production launch.

## 6. Launch preparation stage

The complete classified blocker register, local task log, exact test outcomes and practical pilot checklist are in [`LAUNCH_READINESS.md`](LAUNCH_READINESS.md). Unexecuted operational templates are in [`ops/`](ops/): backup/restore, incident response, pilot onboarding, and release/rollback. They are templates and must not be treated as verified capability.

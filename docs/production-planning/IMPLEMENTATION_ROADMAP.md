# Implementation Roadmap — Eyadaty Pro

**Status:** Phases 6, 7, 8 and 10 are **technically closed**; the Phase 9 provider-neutral foundation is implemented and verified, but full Phase 9 is **blocked on D-19**. This is **not Production Approval**.  
**Current gate:** D-19 (payment provider selection) remains open. No concrete provider adapter, sandbox credential, live checkout, signature algorithm or settlement terms may be added before the owner decides.  
**Latest verification:** Focused-remediation regression: Backend 22 files / 140 tests passed; Frontend 20 files / 101 tests passed; Playwright 4 tests passed; `npm run launch:preflight` (including CSP checks), typecheck, lint, build, OpenAPI check, secret scan and production dependency audits all passed (113 paths / 138 operations). Gates 1, 3 and 7 are verified locally; gates 2, 5 and 6 have stronger partial evidence; gates 8/10 are not satisfied and gate 9 is blocked by D-19.  
**Related:** `MIGRATION_PLAN.md` stages map to Phases 2–10 as noted per phase. Launch Preparation & Production Readiness Execution is an operational stage after Phase 10, not a new numbered phase; see `../LAUNCH_READINESS.md`.

---

## Phase 1 — Architecture, project assessment, and technical planning

| Item | Detail |
|---|---|
| Deliverables | `README.md`, `ARCHITECTURE.md`, `DATABASE_SCHEMA.md`, `SECURITY_MODEL.md`, `API_SPECIFICATION.md`, `MIGRATION_PLAN.md`, `DECISIONS.md`, this roadmap |
| Dependencies | Read-only access to `clinic_saas` source and `EYADATY_PRO_FULL_AUDIT.md` |
| Acceptance | All documents created; stack/roles/routes/data conflicts verified against code; documents internally consistent; no source/dependency/build/audit changes |
| Tests | Static verification, cross-document consistency check |
| Risks | Open decisions (region, provider, compliance scope) must not be treated as resolved |
| Frontend pages integrated | None — planning only |

---

## Phase 2 — Backend foundation, database, migrations, environment configuration

| Item | Detail |
|---|---|
| Deliverables | Monorepo/backend skeleton; Fastify app with request context middleware; Drizzle config; initial migrations for all platform/tenant tables; RLS policies and DB roles (`tenant_app_role`, `platform_app_role`); Zod schema package; OpenAPI generation; Terraform for `local/ci/staging` (production later); CI typecheck/lint/unit/integration; synthetic seed generator; truthfulness cleanup Stage 0 |
| Dependencies | D-02…D-05, D-11…D-14, D-17 approved enough to scaffold; region open but staging can use provisional region |
| Acceptance | `npm run typecheck`, lint, unit, and Testcontainers integration tests pass; migrations apply from zero; RLS isolation suite passes for every tenant-owned table; no false claim strings remain in UI; OpenAPI document generated and validated |
| Tests | Unit: config/schema helpers; Integration: migration up/down, RLS denial, composite FK; API: `/health/live`, `/health/ready`; CI secret scan baseline |
| Risks | Over building UI-facing endpoints before tenant context is proven; region lock-in before legal decision; migration drift |
| Frontend pages integrated | None directly; Stage 0 touches `#/login`, `#/settings`, `#/record` claim strings only |

---

## Phase 3 — Authentication, authorization, and tenant isolation

| Item | Detail |
|---|---|
| Deliverables | Argon2id identity flows; opaque session cookies; refresh rotation/revocation; password reset; email/phone OTP; TOTP enrollment/recovery; permission catalog; membership resolution; tenant context middleware; route guards + `/auth/me*` endpoints; access logging; Stage 1 frontend API client wiring |
| Dependencies | Phase 2 database/session tables and CI |
| Acceptance | All ten isolation tests in `SECURITY_MODEL.md` §4.2 pass; login failure is generic; session revoked on logout/password change; privileged roles require MFA; no token in localStorage; role-based landing works |
| Tests | Auth contract tests for all `/auth/*`; brute-force rate-limit test; CSRF origin/token test; session rotation/reuse test; Playwright login redirects |
| Risks | Rushed portal access before Phase 8; MFA recovery UX gaps; session cookie misconfiguration across staging domains |
| Frontend pages integrated | `#/login` (real login/landing), all shells (guards only) |

---

## Phase 4 — Platform-owner account and SaaS administration

| Item | Detail |
|---|---|
| Deliverables | CLI owner bootstrap; `platform_admins` grant flow; `/platform/*` endpoints; plan CRUD; tenant provisioning/status; subscription/invoice/payment reads; platform audit log; impersonation with reason/expiry; owner page API hooks (Stage 2) |
| Dependencies | Phase 3 auth/permissions; D-08; D-19 not required for read-only payment data |
| Acceptance | No public endpoint creates owner; revenue derived only from `paid` payments; active/expired/suspended derived from DB status/dates; stop requires reason and confirmation; plan validation persists; reload keeps server state; owner guard enforced server-side |
| Tests | Owner/non-owner API matrix; impersonation expiry/audit test; plan validation unit tests; E2E owner filters/pagination/stop/plan form; 5-row pagination preserved |
| Risks | Client guard mistaken for enforcement; demo localStorage still read; false audit entries from client actions |
| Frontend pages integrated | `#/owner` (Platform Owner Dashboard) |

---

## Phase 5 — Clinic provisioning, clinic settings, staff, and permissions

| Item | Detail |
|---|---|
| Deliverables | Tenant/branches/departments APIs; settings persistence; staff invitations/acceptance; doctor profiles; roles/permission overrides; entitlement checks; tenant selector; settings page wiring (Stage 3) |
| Dependencies | Phase 4 tenant provisioning; Phase 3 permissions; D-20 schema support |
| Acceptance | Cross-tenant `X-Tenant-Id` attempts denied; settings persist across reload; staff role changes audited; entitlements enforced server-side; no false NPHIES/HIPAA text remains |
| Tests | Tenant-switch E2E; invitation acceptance flow; override deny-wins test; entitlement boundary tests; settings form validation |
| Risks | Multi-branch UI complexity; invitation email provider undecided; permission drift between UI and API |
| Frontend pages integrated | `#/settings`, all shells (tenant context), doctor nav variant |

---

## Phase 6 — Patients and appointment management

| Item | Detail |
|---|---|
| Deliverables | Patient CRUD/search/filters; contacts; MRN generation and duplicate review; appointment booking/reschedule/cancel/check-in/status; queue endpoint; unified doctor/reception source; patient/appointment adapters; URL patient identity removal (Stage 4) |
| Dependencies | Phase 5 tenant context; Phase 3 permissions; D-15 no demo import |
| Acceptance | Doctor counts derived from API (not 18/4/1/13 literals); tabs and queue workflow preserved; reception and doctor show same appointment dataset; double-booking rejected; no patient identity from URL used for access; synthetic staging data only |
| Tests | Appointment double-booking test; queue transition tests; patient search/filter/pagination E2E; URL tampering test; RLS patient/appointment suite |
| Risks | Two conflicting appointment datasets merging badly; demo MRN conflict resurfacing; performance of appointment queries |
| Frontend pages integrated | `#/dashboard`, `#/reception`, `#/patients` |
| Actual status | Phase 6 remediation completed and **technically closed**, not production approved. Backend 14 files / 95 tests passed; Frontend 15 files / 80 tests passed; typecheck, lint, build and OpenAPI regeneration all passed. No Phase 7 work started. |

---

## Phase 7 — Medical records and consultations

| Item | Detail |
|---|---|
| Deliverables | Encounter start/draft/sign; append-only notes; diagnoses with ICD-10; allergy recording/verification; observation/vitals model; document links; audit/access logs; record page wiring (Stage 5) |
| Dependencies | Phase 6 patients/appointments; Phase 5 doctors/departments; D-16 immutability |
| Acceptance | Signed notes immutable; corrections append versions; allergy "verified" only with verifier timestamp; vital values labeled real or demo; print uses API data; no hardcoded "safe" claim |
| Tests | Sign-then-update rejection; version history test; allergy verification test; access-log assertion; Playwright record tabs/print; UI string assertion for removed claim |
| Risks | Clinicians bypassing sign flow; false verification labels; print stylesheet gaps |
| Frontend pages integrated | `#/record`, doctor exam panel in `#/dashboard` |
| Entry gate | Satisfied: Phase 6 was reviewed and closed as **Technical Closure only**, after which the user explicitly opened Phase 7 in a separate decision. |
| Actual status | Implemented, technically verified and **technically closed**, not Production Approved. Added allergy verification, real/demo observations, metadata-only document links, record tabs/print, and a doctor exam panel. Backend 15 files / 103 tests passed; frontend 16 files / 86 tests passed; Playwright 2 tests passed; typecheck, lint, build and OpenAPI regeneration passed. Phase 6-only deliverables were not repeated. See [`../PHASE7_STATUS.md`](../PHASE7_STATUS.md). |

---

## Phase 8 — Prescriptions, laboratory workflows, and patient portal

| Item | Detail |
|---|---|
| Deliverables | Medication catalog; contraindication checks; lab results/verification; portal data APIs and page wiring. Prescription draft/sign/amend, lab orders and OTP/session foundation were delivered in Phases 6/3 and only regression-tested here. Billing remains an honest empty state for Phase 9. |
| Dependencies | Phase 7 signed encounters; Phase 3 OTP/session framework; D-07, D-09, D-14, D-15 |
| Acceptance | Portal reads only `patient_portal_access` records; real OTP replaces client session; approved instructions come only from signed notes; prescriptions/labs shown only when signed/verified; conflict blocks sign; URL/localStorage tampering cannot expose another patient; billing empty state remains honest |
| Tests | Portal E2E with tampered URL/localStorage; OTP expiry/attempt tests; contraindication clear/conflict/unknown tests; signed-record visibility matrix; accessibility scan for portal tabs |
| Risks | Patient identity confusion; over-showing draft notes; OTP delivery provider undecided; message delivery falsely claimed |
| Frontend pages integrated | `#/portal`, `#/prescriptions`, `#/labs` |
| Entry gate | Satisfied: Phase 7 was closed as **Technical Closure only**, after which the user explicitly instructed the project to continue. |
| Actual status | Implemented, technically verified and **technically closed**, not Production Approved. Added the medication catalog, contraindication checks with conflict blocking, append-only/verified lab results, real portal session/data wiring and server-side patient selection. Backend 16 files / 108 tests passed; frontend 18 files / 92 tests passed; Playwright 4 tests passed. See [`../PHASE8_STATUS.md`](../PHASE8_STATUS.md). |

---

## Phase 9 — Subscription billing and payment integration

| Item | Detail |
|---|---|
| Status | **Provider-neutral foundation implemented and verified; full Phase 9 blocked on D-19.** See `docs/PHASE9_PAYMENT_PROVIDER_REVIEW.md`, `docs/PHASE9_IMPLEMENTATION_PLAN.md`, `docs/PHASE9_SUBSCRIPTION_DESIGN.md` and `docs/PHASE9_STATUS.md`. |
| Deliverables done | Forward-only `0011` billing schema with RLS/FORCE RLS, append-only guards and no card columns; provider-neutral adapter registry with fail-closed `none` adapter; plan-snapshot invoices; owner/tenant billing APIs; verified-event idempotent processor; expiry/renewal/notification jobs; net revenue; strict Zod/OpenAPI contract; redaction; owner payments UI and tenant billing panel with honest unavailable states |
| Deliverables blocked on D-19 | Concrete adapter and provider HTTP calls; signature algorithm and raw-event mapping; checkout/refund endpoints; sandbox credentials; reconciliation; provider-specific UI copy; live/sandbox tests; written fees/settlement and DPA/legal review |
| Dependencies | Phase 4 plans/subscriptions; Phase 8 portal billing; D-19 provider decision; legal/regulatory review of provider |
| Acceptance met | Revenue reports use paid invoices minus succeeded refunds; duplicate webhook events processed once; amount/currency mismatch rejected; statuses derive from DB dates; no card data stored; no fake delivery or fake payment; deny-by-default server permissions |
| Acceptance pending | Invalid-signature test for a real provider, real checkout/refund, reconciliation and provider-specific state mapping cannot exist until D-19 |
| Tests done | Provider-neutral migration/schema/guard tests, unit fail-closed tests, integration lifecycle/authorization/idempotency/job tests, frontend API/page tests, full regression and OpenAPI regeneration |
| Tests pending | Provider signature/sandbox checkout/refund/webhook/reconciliation E2E after D-19 |
| Risks | Provider API changes; local payment method constraints; false "paid" state; PCI scope creep; unverified tier prices and grace policy |
| Frontend pages integrated | `#/owner` payments section and tenant `#/settings` billing panel; `#/portal` billing remains `not_available` |
| Actual status | Provider-neutral Technical Closure only: implemented, verified and not Production Approved. At Phase 9 closure: backend 18 files / 121 tests; frontend 19 files / 98 tests; Playwright 4 tests; OpenAPI 113 paths / 138 operations. Phase 10 final regression: backend 18 files / 129 tests. Full phase stays open until D-19 is decided. |

---

## Phase 10 — Security hardening, testing, and deployment

| Item | Detail |
|---|---|
| Deliverables | Production Terraform; ECS services + ALB + RDS + ElastiCache + S3 + CloudFront + Route 53 + ACM; Secrets Manager; CSP/security headers; local fonts; route code splitting; full test suite; OWASP ZAP; dependency updates; runbooks; backup/restore drill; router switch to browser history if approved (Stage 8/9); final cleanup of mock modules (Stage 9) |
| Dependencies | Phases 2–9 complete; region/DNS/RPO/RTO confirmed or formally accepted |
| Acceptance | All ten gates in `SECURITY_MODEL.md` §8 pass; lint/typecheck/unit/integration/contract/E2E/a11y/load clean; no high/critical ZAP or dependency findings; restore drill documented; no horizontal overflow at 800px and verified tablet/mobile breakpoints; old hash routes redirect safely |
| Tests | Full CI pipeline; ZAP baseline; secret scan working tree + history; log/PHI redaction scan; k6 load; axe accessibility; print output; restore drill |
| Risks | Infra misconfiguration; DNS/TLS mistakes; performance regression from generated client; a11y/print gaps; production secrets mishandling |
| Frontend pages integrated | All 10 routes for final QA |
| Actual status | **Technical Closure only locally.** Completed: full audit, forward-only `0012_phase10_hardening.sql`, billing/clinical/auth/UI fixes, route splitting, dialog focus handling, secret scan, full local regression (backend 18 files / 129 tests, frontend 19 files / 98 tests, Playwright 4 tests, OpenAPI 113 paths / 138 operations). Not done: production Terraform/infra, D-19 adapter, ZAP, axe/k6, evidenced history secret scan, upload/malware tests, restore drill and real-device QA. **NOT Production Ready.** See `../PHASE10_STATUS.md`, `../PHASE10_AUDIT_MATRIX.md` and `../PRODUCTION_READINESS_CHECKLIST.md`. |

### Operational stage after Phase 10 — Launch Preparation & Production Readiness Execution

Not a new phase and not Production Approval. Completed locally: exhaustive RLS table coverage, OpenAPI auth/CSRF coverage for 138 operations, log redaction/raw-error fixture, API security headers, history-capable secret scanner with honest skip, local preflight runner and unexecuted ops runbook templates. Final launch-stage regression: backend 22 files / 139 tests, frontend 19 files / 98 tests, Playwright 4 tests. A subsequent focused remediation closed the local F8 DB-boundary gap with forward-only `0013`, aligned allergy/document timeline ownership with the documented owned-encounter model, and added a local frontend document CSP; its regression is backend 22 files / 140 tests and frontend 20 files / 101 tests. Remaining blockers require owner decisions, external infrastructure/accounts or independent security/clinical/legal validation. Full register and pilot checklist: `../LAUNCH_READINESS.md`; Arabic focused report: `../FOCUSED_SECURITY_REMEDIATION.md`.

---

## Phase 11 — Production launch and post-launch monitoring

| Item | Detail |
|---|---|
| Deliverables | Launch runbook; owner training; support process; monitoring dashboards/alerts; incident response rotation; post-launch review cadence; feature-flag retirement; documentation for operations and users |
| Dependencies | Phase 10 gates passed; product/legal sign-off; payment/SMS/email providers live |
| Acceptance | Health checks green; alerts tested; backup/restore schedule active; audit and access logs retained; no demo data or demo banners in production; known issues documented with owners/dates |
| Tests | Smoke suite on production domains; health/ready/jobs; alert firing test; first backup verification |
| Risks | Real-user data exposure during onboarding; support bypassing audit; alert fatigue; unresolved open questions becoming production debt |
| Frontend pages integrated | All pages in production-ready mode |

---

## Cross-phase dependency summary

```mermaid
flowchart LR
  P1[Phase 1 Planning] --> P2[Phase 2 Foundation]
  P2 --> P3[Phase 3 Auth + Isolation]
  P3 --> P4[Phase 4 Owner SaaS Admin]
  P3 --> P5[Phase 5 Clinic/Staff]
  P4 --> P5
  P5 --> P6[Phase 6 Patients/Appointments]
  P6 --> P7[Phase 7 Records]
  P7 --> P8[Phase 8 Prescriptions/Labs/Portal]
  P4 --> P9[Phase 9 Billing]
  P8 --> P9
  P7 --> P10[Phase 10 Hardening/Deploy]
  P8 --> P10
  P9 --> P10
  P10 --> P11[Phase 11 Launch]
```

---

## Definition of done for any phase

A phase is not complete unless all of the following are true:

1. Every listed deliverable exists and is verified, not merely started.
2. All listed tests pass in CI or with recorded evidence.
3. The acceptance criteria are demonstrated against the running environment.
4. No new false claim, demo data import, or client-only security decision was introduced.
5. Any open question that blocks the phase is explicitly resolved or escalated with a decision owner.
6. Affected frontend pages still satisfy the no-regression checklist in `MIGRATION_PLAN.md` §3.2.

No implementation phase may be skipped because of schedule pressure; tenant isolation, portal authorization, and clinical truthfulness are hard prerequisites for using real patient data.


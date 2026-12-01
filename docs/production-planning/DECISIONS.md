# Architectural Decisions — Eyadaty Pro

**Status:** Proposed decisions for Phase 2 onward; formal product-owner approval **Not Verified**.  
**Format:** Lightweight ADRs. Each decision is held identical across all planning documents until explicitly changed and re-verified.  
**Related:** `ARCHITECTURE.md`, `DATABASE_SCHEMA.md`, `SECURITY_MODEL.md`, `API_SPECIFICATION.md`, `MIGRATION_PLAN.md`, `IMPLEMENTATION_ROADMAP.md`.

---

## Decision summary

| ID | Decision | Status |
|---|---|---|
| D-01 | Phase 1 is planning only; no app source modified | Accepted for this phase |
| D-02 | Keep existing Vite/React/Tailwind/lucide frontend | Proposed |
| D-03 | Add TanStack Query, Zustand, React Hook Form + Zod, generated OpenAPI client | Proposed |
| D-04 | Backend: Node.js 22 + TypeScript + Fastify + Drizzle | Proposed |
| D-05 | Shared PostgreSQL schema with `tenant_id` + RLS | Proposed |
| D-06 | Opaque server-side sessions in secure cookies, not browser JWT | Proposed |
| D-07 | Argon2id passwords, TOTP for privileged roles, real OTP for portal | Proposed |
| D-08 | Platform Owner separated from tenants; CLI bootstrap only | Proposed |
| D-09 | Platform vs tenant permission scopes + `patient_portal_access` | Proposed |
| D-10 | REST API with OpenAPI 3.1; staged router migration | Proposed |
| D-11 | Private S3-compatible storage with presigned URLs and malware scanning | Proposed |
| D-12 | Redis + BullMQ for rate limits and background jobs | Proposed |
| D-13 | AWS managed services (ECS/RDS/ElastiCache/S3/CloudFront/Route 53/ACM) | Proposed; region open |
| D-14 | No compliance/signature/safety claims unless genuinely implemented and verified | Proposed |
| D-15 | Do not import current demo data; use synthetic seed generator | Proposed |
| D-16 | Append-only clinical history; signed records immutable | Proposed |
| D-17 | Pino + OpenTelemetry + Sentry + metrics + PITR backups | Proposed |
| D-18 | Security gates are hard launch blockers | Proposed |
| D-19 | Payment provider undecided; use provider adapter | Open |
| D-20 | Multi-branch modeled now; UI may defer | Proposed |

---

## D-01 — Phase 1 scope

- **Context:** The user required planning and architecture only: no backend implementation, dependency installs, migrations, deployments, credentials, or app-source changes.
- **Decision:** Create only the planning documents under `docs/production-planning/`. Do not modify the audit report or any frontend file.
- **Consequences:** No runtime verification of proposed code; architecture is verified only against static source inspection and the audit report.
- **Alternatives rejected:** Building a backend skeleton "just to test" would violate the phase boundary.

## D-02 — Keep existing frontend framework

- **Context:** React 19, Vite 8, Tailwind 4, lucide-react are installed and all 10 completed pages use them. The audit rates UI 8/10.
- **Decision:** Keep the current stack and visual system. Do not migrate to Next.js, Angular, or Flutter.
- **Consequences:** Faster migration and no visual regression; SPA fallback and code-splitting must be handled deliberately.
- **Alternatives rejected:** Next.js adds server-rendering complexity without UI benefit; Flutter is unrelated to this web product.

## D-03 — Frontend state and API layers

- **Context:** Current code uses local state, setTimeout loaders, and `src/data/*.ts` mock arrays. It needs caching, invalidation, and typed API contracts.
- **Decision:** Add TanStack Query for server state, Zustand for non-PHI UI state, React Hook Form + Zod for forms, and a generated OpenAPI client (`openapi-typescript` + `openapi-fetch`).
- **Consequences:** Data-loading patterns change; adapters temporarily map API DTOs to legacy view models.
- **Alternatives rejected:** Redux Toolkit is heavier than needed; manual fetch hooks duplicate loading/error/cache logic; keeping mock modules is unsafe.

## D-04 — Backend runtime and ORM

- **Context:** Need a maintainable API for many domains with a small team and shared validation with the frontend.
- **Decision:** Node.js 22 LTS + TypeScript + Fastify + Zod + Drizzle ORM.
- **Consequences:** Fast delivery, type-safe SQL, explicit transactions for RLS. CPU-heavy reports move to workers.
- **Alternatives rejected:** NestJS (boilerplate), GraphQL (unneeded complexity), Prisma (less direct RLS/transaction control), MongoDB (weak referential integrity for clinical records).

## D-05 — Multi-tenancy model

- **Context:** Clinical data isolation is the highest-risk requirement. Tenant count is unknown but expected to grow gradually.
- **Decision:** Shared database + shared schema, `tenant_id` on all tenant tables, PostgreSQL RLS, server-resolved tenant context, composite FKs, and a separate platform role for platform tables.
- **Consequences:** Cost-efficient and strongly enforced; requires disciplined migrations and RLS tests. Very large tenants may later justify hybrid sharding.
- **Alternatives rejected:** Database-per-tenant (operational burden and expensive migrations at early scale), app-only filtering (unsafe), trusting `X-Tenant-Id` (forged by clients).

## D-06 — Session management

- **Context:** Medical records need immediate revocation and clear auditability; browser JWT is hard to revoke and often leaks into localStorage.
- **Decision:** Opaque random session tokens stored hashed in `sessions`; cookies `HttpOnly; Secure; SameSite=Strict`; idle 30m, absolute 12h; rotating refresh cookie; revocation on logout/password change/admin action.
- **Consequences:** A session lookup per request; Redis for rate limits/caches. Much lower theft/revocation risk.
- **Alternatives rejected:** JWT in localStorage (XSS/session theft), long-lived stateless tokens (poor revocation), Basic auth (no expiry).

## D-07 — Password, MFA, and OTP strategy

- **Context:** Current login accepts any format-valid input and always lands on doctor dashboard; portal OTP is client-created with `otpVerified: true`.
- **Decision:** Argon2id for passwords; TOTP required for Platform Owner and Clinic Owner/Admin; real one-time codes hashed in DB with expiry/attempt limits for patient portal and email/phone verification.
- **Consequences:** More auth screens and recovery flows; stronger account protection.
- **Alternatives rejected:** bcrypt is acceptable but Argon2id preferred where available; SMS-only 2FA has SIM-swap exposure; client-generated OTP is fictional security.

## D-08 — Platform-owner separation

- **Context:** A forged owner account could access every tenant. Public registration must never create one.
- **Decision:** Platform Owner is a `platform_admins` identity linked to `users`, created by an operator CLI with break-glass audit; MFA required; tenant access only through audited, expiring impersonation with normal RLS context.
- **Consequences:** Provisioning runbook needed; owner cannot silently browse PHI.
- **Alternatives rejected:** Owner as a tenant role (scope confusion), public "signup as owner" (critical privilege escalation), `BYPASSRLS` support access (unauditable leakage).

## D-09 — Authorization model

- **Context:** Current guards are frontend-only; platform and tenant permissions are mixed in `platform.ts`; patient portal session is client-controlled.
- **Decision:** Separate `platform.*` and `tenant.*` permission scopes; roles bundle permissions; `patient_portal_access` is the sole patient-level source; deny overrides win; all enforcement is server-side.
- **Consequences:** Permission catalog must be maintained; every endpoint declares required permission.
- **Alternatives rejected:** Hidden UI as enforcement, role string checks in frontend only, URL patient selection.

## D-10 — API style and routing

- **Context:** Pages are page-oriented and need predictable filters/pagination; the current hash router uses patient identity in URL.
- **Decision:** REST JSON + OpenAPI 3.1 generated from Zod schemas. Keep hash routes during early migration, then switch to React Router browser history (or retain hashes only with explicit product approval) with protected wrappers.
- **Consequences:** Two-stage router migration; generated client keeps frontend/backend in sync.
- **Alternatives rejected:** GraphQL is overkill; ad-hoc undocumented endpoints cause contract drift; immediate browser-router switch would break bookmarks before guards exist.

## D-11 — File and medical document storage

- **Context:** Medical files are sensitive and must not be public objects.
- **Decision:** Private S3-compatible bucket, KMS encryption, versioning, presigned PUT/GET, checksum verification, ClamAV scan before link activation; DB stores metadata only.
- **Consequences:** Upload workflow needs a `complete` step and scan status; downloads are audited.
- **Alternatives rejected:** Public S3 URLs, files in Postgres bytea (backup/scaling cost), server-disk storage (durability and isolation issues).

## D-12 — Background jobs and notifications

- **Context:** Reminders, subscription expiry, webhooks, and report generation should not block requests.
- **Decision:** BullMQ + Redis with a separate worker service, retries, idempotency keys, and monitored queues.
- **Consequences:** Another service to operate; failed jobs must be visible.
- **Alternatives rejected:** In-process setTimeout (unreliable), cron-only scripts (no retry/idempotency), synchronous email/SMS in request path (latency/failure coupling).

## D-13 — Hosting and infrastructure

- **Context:** Need production reliability without a large platform team.
- **Decision:** AWS managed services: ECS Fargate + ALB, RDS PostgreSQL, ElastiCache Redis, S3, CloudFront, Route 53, ACM, Secrets Manager; Terraform; separate staging/production resources.
- **Consequences:** Vendor lock-in and cloud cost, but lower operational burden and stronger backup/failover story.
- **Alternatives rejected:** Self-managed Kubernetes (too complex), single VPS (poor HA/DR), Firebase (conflicts with offline-first Masrofy decisions and is not ideal for relational clinical RLS).

## D-14 — Truthfulness and compliance claims

- **Context:** Prototype displays unverified NPHIES/HIPAA/SSL compliance and a hardcoded "safe" allergy statement despite a penicillin allergy in mock data.
- **Decision:** Remove all such claims in Stage 0. Never display approval/signature/safety unless backed by DB records and independently verified. No certification/accreditation is claimed in this plan.
- **Consequences:** Some marketing copy must be softened; clinical UI becomes more conservative.
- **Alternatives rejected:** Leaving claims "for later" (legal/clinical risk), assuming TLS implies compliance (false).

## D-15 — Demo data handling

- **Context:** `MRN-9201` identifies two different patients in different mock sources; platform revenue/audit data is localStorage-controlled; portal session is client-created.
- **Decision:** Import none of it into production. Use a synthetic seed generator for dev/staging with obvious fictional identities and banners; production creation only via verified APIs/controlled import after Phase 6.
- **Consequences:** Demo screenshots will show different values after migration; that is expected and correct.
- **Alternatives rejected:** Choosing one conflicting MRN record (preserves false clinical data), copying localStorage data to DB (client-controlled and non-real), seeding production with realistic names (privacy/confusion risk).

## D-16 — Clinical history and immutability

- **Context:** Medical records need auditability and correction without rewriting history.
- **Decision:** Append-only notes/results, versioned diagnoses/allergies/prescriptions, immutable after sign/verify, corrections via `superseded_by_id` / `amends_prescription_id`.
- **Consequences:** More rows and "current" views need explicit filtering, but history is defensible.
- **Alternatives rejected:** In-place UPDATEs (destroys history), deleting bad entries (fails audit), allowing portal edits to approved records (unsafe).

## D-17 — Observability and backups

- **Context:** Production SaaS needs fast incident detection and recoverability.
- **Decision:** Pino structured logs (redacted), OpenTelemetry traces, Sentry errors, metrics dashboards, RDS PITR + snapshots, S3 versioning, quarterly restore drills.
- **Consequences:** Operational setup in Phase 2/10; log hygiene rules in code review.
- **Alternatives rejected:** Console-only logging, no backup drills, storing PHI in error tracker payloads.

## D-18 — Security gates

- **Context:** Audit security score is 2/10; client-only guards cannot protect PHI.
- **Decision:** The ten gates in `SECURITY_MODEL.md` §8 are hard blockers for launch, not advisory.
- **Consequences:** Launch may move if a gate fails; waiver requires documented product/legal risk acceptance, and tenant isolation/portal gates are non-waivable.
- **Alternatives rejected:** "Fix after launch" for tenant isolation or portal authorization.

## D-19 — Payment provider (open)

- **Context:** No provider is configured; local payment methods (Mada/STC Pay) and international gateways have different APIs and compliance requirements.
- **Decision:** Design a provider adapter interface first; concrete payment processing only after the owner selects a provider and accepts written commercial/legal terms.
- **Current state (2026-11-30):** Decision packet prepared in `docs/PHASE9_PAYMENT_PROVIDER_REVIEW.md`. Technical recommendation is Paymob first, PayTabs second, Fawaterak invoice-first fallback, HyperPay only with written Egypt availability/pricing; Stripe is not recommended. **No provider has been selected; D-19 remains open.**
- **Implemented under this open decision:** Provider-neutral `0011` schema, fail-closed `none` adapter/registry, invoices, attempts, webhook ledger, refunds, notification outbox, owner/tenant APIs and jobs. Checkout/refund return `503 PAYMENT_PROVIDER_NOT_CONFIGURED`; no real payment operation exists.
- **Consequences:** API catalog includes generic payments/invoices; webhook security rules are provider-agnostic until then. Full Phase 9 cannot be called technically closed until D-19 is decided and provider-specific verification is complete.
- **Alternatives rejected:** Hardcoding Stripe now (may not fit local market), storing card data directly (PCI scope), skipping invoices (weak financial audit).

## D-20 — Branches and organization structure

- **Context:** Vision includes individual doctors, clinics, and medical centers with multiple branches/departments.
- **Decision:** Model `branches` and `departments` in the schema now; UI may expose them in Phase 5 or later.
- **Consequences:** Slightly larger schema/migrations; avoids painful restructuring later.
- **Alternatives rejected:** Single-branch assumption (future migration), separate tenant per branch (breaks unified billing/staff).

---

## Assumptions and open questions

| Item | Status | Resolution phase |
|---|---|---|
| Data residency country/region | **Open** — legal/business decision; planning uses one region initially | Phase 2 before RDS/Terraform region lock-in |
| Payment provider | **Open** — provider-neutral adapter/foundation implemented; concrete provider decision pending | D-19 before full Phase 9 |
| SMS/email provider | **Open** — SES/SNS or Twilio to be chosen | Phase 3/9 |
| Domain/DNS ownership for `eyadatypro.com` | **Not Verified** — placeholder used in docs | Phase 10 |
| Nurses/accountants required at launch | Assumed optional roles included in matrix; confirm with product owner | Phase 5 |
| Multi-branch UI launch scope | Assumed schema support now, UI later | Phase 5 |
| Regulatory compliance scope (NPHIES/HIPAA/CBAHI etc.) | **Not Verified / not claimed**; requires legal and independent technical review | Before any external claim or Phase 11 |
| Expected user load / RPO / RTO | Proposed values only; confirm with product owner | Phase 2/10 |

---

## Internal consistency check

The following facts are held identical across all planning documents:

- Stack: Vite + React 19 + TypeScript + Tailwind 4 + lucide-react; Fastify + Drizzle + PostgreSQL 16; Redis/BullMQ; S3-compatible storage; AWS managed hosting.
- Isolation: shared schema + `tenant_id` + RLS + server-resolved tenant context; no client trust.
- Sessions: opaque hashed tokens in secure cookies; OTP for portal; TOTP for privileged roles; Argon2id passwords.
- Roles: platform scope separate from tenant scope; patient access via `patient_portal_access`.
- API: `/api/v1`, REST JSON, OpenAPI 3.1 from Zod, Problem+JSON errors, idempotency keys.
- Data truth: no demo data import, no false compliance/safety claims, append-only clinical history.
- Phases: 1 planning → 2 foundation → 3 auth → 4 owner → 5 clinic/staff → 6 patients/appointments → 7 records → 8 portal/labs → 9 billing → 10 hardening/deploy → 11 launch.
- Current milestone: Phase 9 provider-neutral foundation is implemented and verified; next blocking decision is D-19, then provider-specific Phase 9 verification before Phase 10.



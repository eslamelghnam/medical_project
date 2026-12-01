# Architecture — Eyadaty Pro Production Platform

**Status:** Proposed architecture; not implemented in Phase 1.  
**Audience:** Founders, product owner, backend/frontend engineers, security reviewer.  
**Related documents:** `DATABASE_SCHEMA.md`, `SECURITY_MODEL.md`, `API_SPECIFICATION.md`, `MIGRATION_PLAN.md`, `DECISIONS.md`.

---

## 1. Verified current state

The following was re-verified against the codebase, not assumed from the audit alone:

- Frontend: Vite 8 + React 19 + TypeScript 7 + Tailwind 4 + lucide-react. Scripts are `dev`, `build`, `lint`, `preview`; no tests (`package.json:6-26`).
- Routing is a custom hash router with 10 routes and 9 page components; invalid hashes render login without rewriting the URL (`src/appRoutes.ts:1-54`, `src/App.tsx:47-112`).
- There is no API client, backend server, database, migration, `.env`, or CI configuration. All async behavior is `setTimeout`.
- Persistence exists only in `eyadaty.platform.demo.v1` (`src/data/platform.ts:182`) and `eyadaty.patient.portal.session.v1` (`src/data/patientPortal.ts:71`).
- Authentication is format validation only and always lands on the doctor dashboard (`src/components/LoginForm.tsx:34-69`, `src/App.tsx:112`).
- `owner` and `portal` are direct-hash-only pages with no in-app navigation entry point.
- Existing UI that must be preserved includes the doctor queue workflow, owner filters/pagination/plan form, portal tabs/account switch, medical-record tabs/print, and reception/patients search/filters. See `MIGRATION_PLAN.md` for the full no-regression list.

Therefore the target architecture must add a real backend while keeping the current frontend as a presentation layer.

---

## 2. Architecture principles

1. **Tenant isolation is a database invariant, not a UI convention.** Every tenant-owned row has `tenant_id`; PostgreSQL RLS enforces it on every query.
2. **The server resolves identity and tenant.** The client never supplies a trusted user ID, patient ID, role, or tenant ID.
3. **No demo data becomes production data.** All current arrays and localStorage records are synthetic and, in several cases, clinically contradictory.
4. **Preserve the UI, replace the data source.** Pages/components stay; adapters and hooks replace mock modules gradually.
5. **Append-only clinical history.** Corrections create new versions; approved prescriptions, diagnoses, and encounter notes are immutable.
6. **Explicit truthfulness.** Compliance, approval, signature, and safety labels must be backed by verified records or removed.
7. **Cost-conscious managed services.** Prefer boring managed infrastructure over self-managed Kubernetes for the first production release.
8. **Every mutation is auditable and idempotent where appropriate.**

---

## 3. Target system context

```mermaid
flowchart LR
  Browser[React SPA] -->|HTTPS /api/v1| API[Fastify API]
  Browser -->|presigned URL| S3[(Private S3 bucket)]
  API --> DB[(PostgreSQL 16 + RLS)]
  API --> Redis[(Redis: sessions cache, rate limits, BullMQ)]
  Worker[BullMQ Worker] --> DB
  Worker --> Redis
  Worker --> Providers[Email / SMS / Payment provider]
  API --> Providers
  Observer[Sentry + OTel + Metrics] <--- API
  Observer <--- Worker
```

The browser never connects directly to PostgreSQL, Redis, or the object store. File uploads use short-lived presigned URLs issued only after server-side authorization.

---

## 4. Technology decisions

### 4.1 Frontend

| Choice | Decision | Why | Tradeoff |
|---|---|---|---|
| Framework | Keep React 19 + Vite 8 | Preserves all completed screens and the existing design system; no rewrite. | Vite SPA requires server fallback for browser-history routes. |
| Styling | Keep Tailwind 4 + existing theme | Current RTL layout and spacing are already implemented. | Utility-heavy markup needs discipline; extract shared primitives. |
| Icons/fonts | Keep lucide-react; bundle fonts locally later | Visual continuity; removes external font dependency. | Local font files add asset management. |
| Server state | Add TanStack Query | Handles caching, pagination, invalidation, retries, loading/error states. | Requires query-key conventions and migration of local state. |
| Client state | Add Zustand | Small store for session metadata, active tenant, toasts, drawers. | Must not hold PHI or authorization decisions. |
| Forms | React Hook Form + Zod | Shared schemas with backend; less re-rendering; accessible error wiring. | Initial form refactor effort. |
| Routing | React Router, initially hash-compatible, then browser history | Protected route wrappers and typed params; migration can preserve current hashes first. | Two-stage router migration. |
| API client | `openapi-typescript` + `openapi-fetch` generated from backend OpenAPI | Compile-time contract between frontend and backend. | Requires CI contract generation. |
| Validation | Zod schemas shared via internal package | One definition for client and server validation. | Shared package versioning discipline. |

**Rejected:** rewriting to Next.js or Flutter. Next.js would force a rendering/server model migration with no UI benefit at this stage; Flutter is not applicable to the web product and was used only for the separate Masrofy project.

### 4.2 Backend

| Choice | Decision | Why | Tradeoff |
|---|---|---|---|
| Runtime | Node.js 22 LTS + TypeScript | Same language as frontend, fast delivery, strong typing with shared schemas. | CPU-heavy report generation should move to workers/native services. |
| HTTP framework | Fastify | Fast, plugin-based, excellent JSON schema support, lower overhead than heavyweight frameworks. | Less built-in structure than NestJS; enforce module boundaries by convention and lint rules. |
| Validation | Zod + Fastify type providers | Shared schemas; request/response validation at boundaries. | Generate OpenAPI deliberately; do not rely on ad-hoc docs. |
| ORM | Drizzle ORM | Type-safe SQL, explicit queries, easy RLS/transaction control, minimal runtime magic. | More SQL knowledge required than a full ORM. |
| API style | REST JSON, OpenAPI 3.1 | Fits current page-oriented UI; easy to test and document. | Not as flexible as GraphQL for arbitrary UI composition; acceptable for this domain. |
| Jobs | BullMQ + Redis | Reliable delayed/retryable jobs for notifications, reminders, webhooks, report generation. | Requires worker process and queue monitoring. |
| Search | PostgreSQL full-text search initially | Sufficient for current scale; no extra service to operate. | Revisit OpenSearch if complex search/large datasets emerge. |

**Rejected:** NestJS (too much boilerplate for the current team size), GraphQL (unnecessary complexity and harder rate limiting/audit), MongoDB (weak fit for relational clinical records and referential integrity).

### 4.3 Data and storage

| Choice | Decision | Why |
|---|---|---|
| Primary DB | PostgreSQL 16 | Referential integrity, transactions, RLS, JSONB where needed, PITR backups. |
| Tenancy | Shared DB, shared schema, `tenant_id` + RLS | Cost-efficient isolation with strong enforcement; avoids one database per tenant at early scale. |
| Session store | PostgreSQL session table plus Redis rate limits | Opaque tokens with easy revocation; Redis for hot-path throttling. |
| Files | S3-compatible private bucket | Durable, encrypted, presigned access, lifecycle policies. |
| Cache | Redis 7 | Rate limits, short-lived reference-data cache, BullMQ backend. |
| Search index | PostgreSQL FTS | Enough for phase 1; no extra ops burden. |

### 4.4 Infrastructure and operations

| Area | Decision | Why |
|---|---|---|
| Hosting | AWS ECS Fargate + ALB | Containers without node/cluster management; scales per service. |
| Regions | Single region initially; region pending data-residency decision | Lower cost and complexity; document residency as an open question. |
| DB hosting | RDS PostgreSQL with Multi-AZ in production | Managed backups, PITR, failover. |
| Redis | ElastiCache Redis | Managed rate limiting and queues. |
| CDN/DNS | CloudFront + Route 53 + ACM | HTTPS, static asset delivery, managed certificates. |
| Domains | `app.eyadatypro.com`, `api.eyadatypro.com`, separate `staging.` zone | Clear separation; HSTS on production. |
| Environments | `local`, `ci`, `staging`, `production` | Isolated accounts/resources; no production credentials in development. |
| Secrets | AWS Secrets Manager / SSM Parameter Store | No secrets in source or CI logs. |
| Logging | Pino JSON logs with `tenantId`, `userId`, `requestId`, no PHI | Structured and searchable. |
| Tracing/errors | OpenTelemetry + Sentry | Cross-service tracing and actionable error alerts. |
| Metrics | Prometheus/Grafana or managed equivalent | SLOs, queue depth, DB connections, auth failure rates. |
| Backups | RDS PITR + 35-day snapshots + S3 versioning | Recovery point objective to be confirmed; quarterly restore drills. |

---

## 5. Frontend architecture after migration

```mermaid
flowchart TB
  Pages[Pages / preserved visuals] --> Hooks[Feature hooks]
  Hooks --> Query[TanStack Query]
  Query --> Client[Generated OpenAPI client]
  Client --> API[REST /api/v1]
  Hooks --> Store[Zustand UI store]
  Store --> Session[Session metadata only]
  Pages --> Guards[Route guards]
  Guards --> Session
  Hooks --> Schemas[Shared Zod schemas]
```

Rules:

- Pages keep their current layout/component composition; only data sources and guards change.
- `src/data/*.ts` mock modules become API-backed repositories behind the same domain names where practical.
- Query keys are tenant-scoped: `['tenant', tenantId, 'patients', filters]`.
- The UI store may cache the active tenant ID and user display name, but **must never be the source of authorization truth**.
- Route guards call `/auth/me` and `/auth/me/tenants` on app bootstrap; they redirect based on server-verified permissions, not localStorage.
- Loading/error/empty/success states are standardized in a shared `AsyncState` component set.

---

## 6. Backend architecture

```mermaid
flowchart TB
  HTTP[Fastify app] --> Middleware[Request context middleware]
  Middleware --> Auth[Auth plugin]
  Middleware --> Tenant[Tenant resolver]
  Middleware --> RateLimit[Rate limiter]
  Middleware --> Audit[Audit middleware]
  Auth --> Modules[Domain modules]
  Tenant --> Modules
  Modules --> Repo[Repositories / Drizzle]
  Repo --> DB[(PostgreSQL + RLS)]
  Modules --> Queue[BullMQ]
  Queue --> Worker[Worker process]
  Worker --> Providers[Email/SMS/Payment]
```

Request context middleware responsibilities:

1. Assign `requestId`.
2. Parse/validate headers and body with Zod.
3. Resolve session from the opaque cookie; reject expired/revoked sessions.
4. Resolve active tenant from session membership; optional `X-Tenant-Id` is only a selection hint.
5. Open a transaction and `SET LOCAL app.current_tenant_id` for tenant-scoped requests.
6. Apply rate limits and audit sensitive reads/writes.
7. Normalize errors to Problem+JSON.

Domain modules: `auth`, `platform`, `tenants`, `identity`, `patients`, `appointments`, `encounters`, `prescriptions`, `laboratory`, `billing`, `portal`, `notifications`, `files`, `audit`.

Each module owns its routes, service, repository, and Zod schemas. Cross-module calls go through service interfaces, not direct repository imports.

---

## 7. Multi-tenant model

### 7.1 Representation

- A `tenant` is the billing and data-isolation boundary. It may be an individual doctor practice, a clinic, or a medical organization.
- A tenant can have one or more `branches`.
- `tenant_id` is a UUIDv7 assigned by the platform, immutable, and never accepted as proof of authorization from the client.
- All tenant-owned tables contain `tenant_id NOT NULL` and are covered by RLS.
- Platform-owned tables (`platform_admins`, `subscription_plans`, `tenants`, `tenant_subscriptions`, `platform_audit_logs`) plus billing tables (`billing_invoices`, `payment_attempts`, `payment_webhook_events`, `billing_refunds`, `billing_notification_outbox`) are accessed through separate platform/tenant connection roles. Billing tables use RLS/FORCE RLS and composite tenant foreign keys; no runtime role bypasses RLS.

### 7.2 Users and memberships

- A `user` is a human identity (email/phone) and exists once globally.
- Access to a tenant is granted only by an active `tenant_membership` row containing `tenant_id`, `role_id`, optional `branch_id`, and status.
- Users may belong to multiple tenants. Patients may also be tenant-scoped `patient` records linked to a user only after verification.
- Tenant context is resolved from `(authenticated session, requested tenant hint)` by checking membership. If no membership exists, the request is rejected with 403.

### 7.3 Database-enforced isolation

Every tenant-scoped request runs inside a transaction:

```sql
BEGIN;
SELECT set_config('app.current_tenant_id', :verifiedTenantId, true);
-- all subsequent queries in this transaction see only that tenant's rows
COMMIT;
```

RLS policy pattern:

```sql
CREATE POLICY tenant_isolation ON patients
  USING (tenant_id = current_setting('app.current_tenant_id')::uuid)
  WITH CHECK (tenant_id = current_setting('app.current_tenant_id')::uuid);
```

Application repositories also add `WHERE tenant_id = $tenantId` as defence in depth. Tests must prove that removing the application predicate still cannot leak rows because RLS rejects it.

### 7.4 Platform-owner separation

- Platform Owner is a platform-level identity, not a tenant role.
- Platform routes use platform-scoped services and a DB role restricted to platform tables.
- Support access to a tenant requires explicit time-limited impersonation, reason code, approval (for sensitive tenants), and an immutable `platform_audit_log` entry.
- Impersonation sets a normal tenant context; it never uses `BYPASSRLS`.

---

## 8. Identity, authentication, and authorization

### 8.1 Staff authentication

- Password hashing: Argon2id with per-password salt, tuned parameters stored in config.
- Identifier: verified email or phone; duplicate identity detection at registration.
- Session: opaque random token, SHA-256 hashed in DB, delivered only in `httpOnly; Secure; SameSite=Strict` cookie. Idle expiry 30 minutes, absolute expiry 12 hours, explicit logout/revocation.
- Refresh: separate rotating refresh cookie with 7-day expiry, reused-token detection revokes the family.
- Password reset: single-use hashed token, 15-minute expiry, rate-limited, no account enumeration in responses.
- Email verification required for clinic owners/admins and doctors before activation.
- MFA: TOTP required for Platform Owner and Clinic Owner/Administrator; optional for doctors; recovery codes hashed and single-use.

### 8.2 Patient portal authentication

- Patient access is granted by verified one-time code to registered phone/email, exchanged for the same opaque session model with `patient_portal` scope.
- OTP is 6 digits, hashed at rest, 5-minute expiry, max 5 attempts, per-identifier and per-IP rate limits.
- A patient session can access only `patient_id` values linked to that user via verified `patient_portal_access`. Authorized representatives are explicit records with scope and expiry.
- No patient MRN or `patientName` may be accepted from the URL to select a record.

### 8.3 Authorization model

- Platform permissions: `platform.*` (manage plans, tenants, subscriptions, payments, support, audit).
- Tenant permissions: `tenant.*` (manage staff, settings, patients, appointments, encounters, prescriptions, labs, billing).
- Roles are bundles of permissions; tenant membership assigns one role. Explicit per-user grants/denials may refine, but are audited.
- Every API route declares required permissions; every mutation re-checks server-side.
- Frontend guards use `/auth/me/permissions` only to shape UI; they are not enforcement.

---

## 9. Files, jobs, and notifications

### 9.1 Medical file storage

- Private S3 bucket with SSE-KMS, versioning, object lock where retention requires it, and no public ACLs.
- Upload flow: server authorizes → issues presigned PUT with max size and content-type → client uploads → server verifies checksum → ClamAV scan → object marked `scanned` → link created in DB.
- Download flow: server authorizes → issues short-lived presigned GET; URLs are never logged.
- Files are tenant-scoped and patient-scoped through `file_object` plus `patient_document_link`.

### 9.2 Background jobs

| Job | Trigger | Purpose |
|---|---|---|
| Appointment reminders | Scheduler | Email/SMS before appointment |
| Subscription expiry checks | Scheduler | Grace period, suspension, notifications |
| Payment reconciliation | Webhook + scheduler | Provider-neutral verified-event ledger exists; provider-specific reconciliation pending D-19 |
| Report/document generation | User action | Async PDF generation |
| Access-log retention | Scheduler | Archive/delete per retention policy |
| Audit anomaly alerts | Scheduler | Detect unusual access patterns |

Jobs use idempotency keys and retry with exponential backoff. Failed jobs are visible in the operations dashboard.

---

## 10. Observability, backup, and recovery

- **Logs:** Pino JSON with `requestId`, `tenantId`, `userId`, `route`, `duration`, `status`; PHI and raw tokens are redacted.
- **Traces:** OpenTelemetry from API and workers through DB/Redis/provider calls.
- **Errors:** Sentry with release/version tagging; alerts to on-call owner.
- **Metrics:** request latency, error rate, auth failure rate, RLS denial count, queue depth, DB connections, job failures, webhook lag.
- **Health:** `/health/live`, `/health/ready` (DB/Redis checks), `/health/jobs`.
- **Backups:** RDS PITR, daily snapshots retained 35 days, S3 versioning, encrypted cross-region snapshot copy after launch.
- **DR target (proposed, to confirm):** RPO ≤ 5 minutes, RTO ≤ 4 hours for Phase 10 launch; quarterly restore drill is an acceptance criterion.

---

## 11. Deployment topology

```mermaid
flowchart TB
  R53[Route 53] --> ACM[ACM TLS]
  ACM --> ALB[Application Load Balancer]
  ALB --> Web[ECS: Web assets / Nginx]
  ALB --> API[ECS: Fastify API]
  API --> RDS[(RDS PostgreSQL)]
  API --> Cache[(ElastiCache Redis)]
  API --> S3[(S3 private)]
  API --> SM[Secrets Manager]
  Worker[ECS: BullMQ Worker] --> RDS
  Worker --> Cache
  Worker --> Providers[SES/SMS/Payment]
  CF[CloudFront] --> R53
```

- API and worker are separate ECS services with independent scaling.
- Static frontend assets are built in CI and served via CloudFront/S3 or the web ECS service initially; either way HTTPS and cache headers are enforced.
- Staging mirrors production topology at smaller instance sizes with synthetic data only.
- Infrastructure is defined in Terraform from Phase 2; no manual console-only production changes.

---

## 12. Testing and CI/CD strategy

| Test layer | Tooling | Requirement |
|---|---|---|
| Unit | Vitest | Services, permission checks, adapters, pure helpers |
| Integration | Vitest + Testcontainers Postgres/Redis | Repositories, migrations, RLS policies, queue behavior |
| API contract | Supertest/Fastify inject + OpenAPI validator | Every endpoint, error shape, auth/permission denial |
| Tenant isolation | Dedicated test suite | Cross-tenant reads/writes must fail at DB layer, even with buggy repo code |
| E2E | Playwright | Login, OTP, doctor queue, owner plan/stop, portal tabs, record print flow |
| Accessibility | axe + Playwright | Labels, focus, dialogs, RTL semantics |
| Security | OWASP ZAP baseline + dependency audit | CI gating for high/critical findings |
| Load | k6 | Core API latency under expected concurrent users |

CI pipeline: install → typecheck → lint → unit → integration → build → contract check → E2E on staging → security scan → deploy with approvals. Database migrations run as a separate gated job before application rollout; rollbacks are tested.

---

## 13. Compatibility during migration

- Keep current hash URLs until the browser-history router switch; preserve route titles and visible labels.
- Keep page file names and component structure; inject data through hooks instead of rewriting markup.
- Preserve these interactions exactly in behavior if not in underlying data: doctor call/start/complete, owner 5-row pagination and confirmed stop, portal account switch and tabs, record tabs/print, reception/patients filters.
- Remove fake success notices only when a real mutation replaces them; until then, keep honest "not connected" notices.
- Never seed production with current demo records; use a separate synthetic seed generator with obvious fictional names.

---

## 14. Assumptions and open questions

| Item | Status |
|---|---|
| Data residency country/region | **Open** — legal/business decision required before region lock-in. |
| Payment provider | **Open (D-19)** — provider-neutral adapter/registry implemented; no concrete provider, credentials, signature algorithm or settlement terms selected. |
| SMS/email provider | **Open** — SES/SNS or Twilio to be decided. |
| Whether nurses/accountants are required in first release | Assumed optional roles included in permission matrix; confirm with product owner. |
| Multi-branch launch scope | Assumed support in schema, UI may defer. |
| Compliance claims (NPHIES/HIPAA/CBAHI) | **Not claimed**; require separate legal/technical certification work. |
| Existing domain/DNS ownership | **Not Verified**; planning uses `eyadatypro.com` as a placeholder. |

All open questions must be resolved in the phase where they first block delivery; they are not to be silently invented.


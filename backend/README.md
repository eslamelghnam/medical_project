# Eyadaty Pro Backend — Phase 5 Tenant Clinic Management

This backend implements the Phase 2 foundation, Phase 3 identity/access foundation, Phase 4 platform management, and Phase 5 tenant clinic management described in `docs/production-planning/`, `docs/PHASE3_STATUS.md`, `docs/PHASE4_STATUS.md`, and `docs/PHASE5_STATUS.md`. Clinical workflows, billing/payment integration, patient-portal expansion, and deployment remain out of scope.

## Stack

- Node.js 22 LTS target (verified locally on Node 26), TypeScript, Fastify, Zod
- PostgreSQL 16 with shared-schema `tenant_id`, `FORCE ROW LEVEL SECURITY`, and transaction-scoped context
- `pg` pools; explicit platform/tenant/migration separation; no superuser runtime roles
- Argon2id (`@node-rs/argon2`), opaque server-side sessions, HMAC-SHA1/TOTP from `node:crypto`
- Signed CSRF cookie + `X-CSRF-Token`; HttpOnly session cookies (`__Host-` prefixed when Secure)
- Vitest with real embedded PostgreSQL 16 for integration tests

## Layout

- `src/config/env.ts` — strict environment validation; no default secrets
- `src/app.ts`, `src/server.ts` — assembly, plugins, startup, graceful shutdown
- `src/auth/` — permissions, context, guards, CSRF, service, store
- `src/cli/bootstrapOwner.ts` — secure one-time Platform Owner CLI
- `src/db/` — pools, RLS transactions, schema, migrations, role bootstrap, owner bootstrap, synthetic seed
- `src/lib/` — crypto, cookies, Argon2id password hashing, TOTP
- `src/routes/` — health, OpenAPI, auth, portal, protected context, platform-management, and tenant clinic-management routes
- `src/services/platform.ts` — Phase 4 tenant, plan, subscription, owner-provisioning, user-administration, and audit logic
- `src/services/clinic.ts`, `src/schemas/tenant.ts` — Phase 5 tenant settings, branches, departments, staff, doctors, roles/permissions, and audit logic with strict Zod validation
- `src/schemas/` — Zod request schemas and validation error mapping
- `migrations/` — `0001_foundation.sql`, `0002_rls.sql`, additive `0003_identity_access.sql`, `0004_platform_management.sql`, `0005_clinic_management.sql`, and `0006_owner_clinician.sql`
- `tests/` — unit, API, and embedded-PostgreSQL integration tests

## Setup

1. Copy `.env.example` to `.env`. Generate and set real `SESSION_PEPPER` and `MFA_ENCRYPTION_KEY`; all example values are placeholders and production startup rejects them. Never commit real credentials.
2. Start PostgreSQL 16 (Docker Compose is provided as a convenience):

   ```bash
   docker compose up -d
   ```

3. Bootstrap roles and apply migrations:

   ```bash
   npm run db:roles
   npm run db:migrate
   ```

4. Create the one-time Platform Owner from an interactive terminal. Passwords are entered with echo disabled and are never printed or accepted as CLI arguments:

   ```bash
   npm run bootstrap:owner
   ```

   The service refuses a second bootstrap and refuses to elevate an existing user. The created owner must enroll TOTP before platform privileges are effective.

5. Optional synthetic seed (refuses `NODE_ENV=production`):

   ```bash
   # set SEED_ALLOWED=true in .env first
   npm run db:seed
   ```

6. Start the API:

   ```bash
   npm run dev
   ```

## Environment variables

Phase 2 variables remain documented in `.env.example`. Phase 3 additions:

| Variable | Purpose |
|---|---|
| `SESSION_PEPPER` | HMAC pepper for token hashes and CSRF signatures; at least 32 characters, no default |
| `MFA_ENCRYPTION_KEY` | Base64-encoded 32-byte key for TOTP secrets at rest; no default |
| `COOKIE_SECURE` | Enables `Secure`; production forces it and uses `__Host-eyadaty_session` |
| `SESSION_IDLE_MINUTES` | Idle timeout (default 30) |
| `SESSION_ABSOLUTE_HOURS` | Absolute session lifetime (default 12) |
| `LOGIN_MAX_ATTEMPTS` | Per-identifier login attempts per in-memory window (default 5) |
| `LOGIN_LOCK_MINUTES` | Login rate-limit window (default 15) |
| `ARGON2_MEMORY_KIB`, `ARGON2_TIME_COST`, `ARGON2_PARALLELISM` | Argon2id cost parameters |
| `PORTAL_OTP_MODE` | `disabled` (default) or `test`; real SMS/email delivery is not implemented |

The frontend reads `VITE_API_BASE_URL` from the project-root `.env`; see `../.env.example`.

## API endpoints

All paths below are relative to `/api/v1`.

| Method | Path | Description |
|---|---|---|
| GET | `/health` | Liveness; no dependency or configuration details |
| GET | `/ready` | Readiness; verifies both runtime pools |
| GET | `/openapi.json` | Generated OpenAPI 3.1 document |
| GET | `/auth/csrf` | Issues the signed CSRF cookie |
| POST | `/auth/login` | Password login; generic errors; returns `mfa_required` with `challengeId` when enrolled |
| POST | `/auth/mfa/verify` | Completes a TOTP or recovery-code challenge and rotates the session |
| POST | `/auth/mfa/totp/enroll` | Starts TOTP enrollment (authenticated) |
| POST | `/auth/mfa/totp/activate` | Activates TOTP after verifying a code (authenticated) |
| POST | `/auth/mfa/recovery-codes` | Regenerates one-time recovery codes (authenticated) |
| POST | `/auth/logout` | Revokes the current session and clears cookies |
| POST | `/auth/logout-all` | Revokes all sessions for the current user |
| GET | `/auth/me` | Current identity, scope, memberships, MFA state, and effective permissions |
| GET | `/auth/me/tenants` | Server-derived tenant memberships only |
| GET | `/auth/me/permissions` | Effective platform/tenant permissions |
| POST | `/auth/tenant` | Selects a tenant from verified active memberships; empty body selects a safe single candidate |
| GET | `/auth/sessions` | Lists current user sessions without token material |
| DELETE | `/auth/sessions/:sessionId` | Revokes one session |
| POST | `/portal/auth/otp/request` | Patient-portal OTP request; returns 503 unless `PORTAL_OTP_MODE=test` and a delivery record exists |
| POST | `/portal/auth/otp/verify` | Patient-portal OTP verification |
| GET | `/portal/me` | Verified patient-portal access only; never trusts patient IDs from URLs |
| GET | `/platform/context` | Authenticated platform admin id and effective platform permissions |
| GET | `/tenant/context` | Tenant permission guard example |
| GET | `/platform/dashboard` | Platform counts derived from database state; no clinical or patient data |
| GET | `/platform/plans` | Paginated subscription plans with features and limits |
| POST | `/platform/plans` | Create an active subscription plan |
| PATCH | `/platform/plans/:id` | Update plan metadata/limits or archive a plan |
| GET | `/platform/tenants` | Paginated, searchable, filterable tenant list |
| POST | `/platform/tenants` | Atomically create tenant, main branch, settings, and trial subscription; optional `ownerClinician` flag |
| GET | `/platform/tenants/:tenantId` | Tenant detail with counts and owner summary |
| PATCH | `/platform/tenants/:tenantId` | Update permitted tenant fields with an audited reason |
| POST | `/platform/tenants/:tenantId/status` | Activate or suspend a tenant with a validated, audited transition |
| POST | `/platform/tenants/:tenantId/owner-clinician` | Platform-only enable/disable of an owner's resolved clinical permissions, with reason and before/after audit |
| POST | `/platform/owners` | Provision a clinic owner with a single-use activation token |
| POST | `/platform/owners/activate` | Public one-time activation-token redemption and password creation |
| GET | `/platform/subscriptions` | Paginated tenant subscriptions with derived effective status |
| GET | `/platform/tenants/:tenantId/subscriptions` | Subscriptions belonging to one tenant |
| POST | `/platform/tenants/:tenantId/subscriptions` | Assign/replace a plan; no payment state is created |
| GET | `/platform/tenants/:tenantId/subscriptions/history` | Append-only subscription history for a tenant |
| GET | `/platform/subscriptions/:subscriptionId/history` | Append-only history for one subscription |
| POST | `/platform/subscriptions/:subscriptionId/status` | Validated subscription state transition with reason |
| GET | `/platform/users` | Paginated platform/tenant accounts with permitted fields only |
| GET | `/platform/users/:id` | Account detail without password/MFA/token secrets |
| POST | `/platform/users/:id/status` | Activate or suspend an account; suspension revokes sessions |
| GET | `/platform/audit` | Paginated platform audit records |
| GET/PATCH | `/tenant/settings` | Read/update permitted clinic profile, contact, working hours, branding metadata, and preferences |
| GET/POST | `/tenant/branches` | Paginated/searchable branches and branch creation with per-tenant codes |
| GET/PATCH | `/tenant/branches/:id` | Branch detail and permitted edits |
| POST | `/tenant/branches/:id/status` | Validated branch activation/closure; main branch is protected |
| POST | `/tenant/branches/:branchId/departments` | Create a department under a verified branch |
| POST | `/tenant/branches/:branchId/staff` | Assign an approved staff member to a verified branch |
| GET/POST | `/tenant/departments` | Paginated/searchable departments and department creation |
| GET/PATCH | `/tenant/departments/:id` | Department detail and permitted edits |
| POST | `/tenant/departments/:id/status` | Validated department activation/closure preserving history |
| POST | `/tenant/staff/invitations` | Invite an approved tenant role; returns a single-use activation token once |
| POST | `/tenant/staff/invitations/activate` | Public token redemption and initial password creation; no temporary password |
| GET | `/tenant/staff`, `/tenant/staff/:membershipId` | Paginated/filtered staff and permitted detail without secrets |
| PATCH/POST | `/tenant/staff/:membershipId`, `/status`, `/revoke` | Edit membership, suspend/reactivate, or revoke tenant access |
| GET | `/tenant/roles`, `/tenant/permissions` | System tenant roles and tenant-scoped permission catalogue |
| POST/DELETE | `/tenant/staff/:membershipId/permission-overrides[/:permissionCode]` | Audited grant/deny overrides that never exceed the actor's own permissions |
| GET/POST | `/tenant/doctors` | Paginated/searchable doctor profiles and creation |
| GET/PATCH | `/tenant/doctors/:id` | Doctor detail and permitted edits |
| GET | `/tenant/audit` | Paginated tenant-scoped append-only audit records |

For `PATCH /tenant/settings`, omitted fields preserve stored values, explicit `null` clears a value, `workingHours: []` records no working hours, `preferences: {}` records no preferences, and a reason-only body is an audited no-op.

Errors use `application/problem+json` with `code`, `traceId`, and optional `fieldErrors`. `X-Request-Id` is echoed. `X-Tenant-Id` is validated as a UUID hint only; it is never trusted for authorization or used to set database context.

Mutating endpoints require an `Origin` matching `CORS_ORIGIN` and a valid `X-CSRF-Token` matching the signed `eyadaty_csrf` cookie.

## Identity and session model

- Passwords are hashed with Argon2id and verified in constant-time-safe library calls; plaintext passwords are never logged.
- Login errors are generic for unknown identifiers and wrong passwords; the same dummy hash path is used to reduce user enumeration.
- Session tokens are 32-byte cryptographically random values; only HMAC hashes are stored. Tokens are never in logs, URLs, API responses, or browser storage.
- Pending MFA sessions store only a challenge hash and become active sessions only after verification. Verification rotates the token and marks MFA verified in the session.
- `requireAuth` refreshes idle expiry, rejects revoked/expired sessions, and can revoke on invalid identity state.
- Role/permission changes rotate sessions; logout and logout-all revoke server-side state.

## Roles and permissions

- Platform: `platform_owner` (full) and `platform_super_admin` (no payment/support management).
- Tenant: `tenant_owner` (Clinic Owner/Administrator), `doctor`, `receptionist`, `nurse`, `accountant`.
- Patient portal is a separate scope, not a tenant role.
- Platform-management permissions are `platform.tenants.view/manage`, `platform.plans.view/manage`, `platform.subscriptions.view/manage`, `platform.users.view/manage`, and `platform.audit.view`.
- Guards resolve permissions from the authenticated platform admin's role name and database grants; a `platform_super_admin` without a grant is denied. No client-supplied role or permission is trusted.
- All authorization checks are server-side. Role names, tenant IDs, and permission claims sent by clients are ignored. Permission overrides apply explicit deny before allow.
- Phase 5 tenant profile, branch, department, staff, doctor, role, and audit endpoints require a verified tenant session plus the specific server-side tenant permission. Clinic owners cannot grant platform permissions, create custom roles, or modify system roles. `X-Tenant-Id` is only a validated UUID hint and never sets database context or authorizes access.
- `tenant_owner` never receives clinical permissions by role name. Platform admins control `tenants.owner_clinician_enabled` at creation or later via `/platform/tenants/:tenantId/owner-clinician`; the shared resolver adds clinical codes only for an active owner and both guards and `/auth/me` use it. Explicit tenant deny overrides still apply, and no `role_permissions` row is changed.

## Tenant context and RLS

- Tenant-owned tables have `tenant_id` and `FORCE ROW LEVEL SECURITY`.
- `withTenantTransaction(pool, tenantId, work)` sets `app.current_tenant_id` with `set_config(..., true)` inside a transaction; context is reset when the client is released.
- Tenant selection is derived from active memberships through a `SECURITY DEFINER` resolver. Revoked memberships and suspended tenants fail closed.
- Integration tests cover cross-tenant denial, missing/invalid context, pooled-connection context reset, platform-role denial, and append-only audit logs.

## MFA and patient portal

- TOTP secrets are encrypted at rest with `MFA_ENCRYPTION_KEY`; recovery codes are stored as one-time hashes.
- Platform Owners are forced to enroll and verify TOTP before platform privileges apply.
- TOTP step replay and reused recovery codes are rejected; failed verification does not mark a session verified.
- Portal OTP mode is `disabled` in every non-test configuration. `test` mode supports automated tests only and is not a real SMS/email provider.

## Phase 4 management model

- Tenant creation, owner provisioning, and subscription assignment run inside explicit transactions. Duplicate slugs, duplicate owner identities, and inactive plans are rejected before any partial state can be committed.
- Clinic owners are created with no password, MFA secret, or recovery codes. The activation token is returned once, stored only as an HMAC hash, never logged, and consumed once to set an Argon2id password and activate the tenant membership.
- Platform-only membership operations use controlled `SECURITY DEFINER` functions granted only to `eyadaty_platform_role`. No runtime database role has `SUPERUSER` or `BYPASSRLS`.
- Subscription status is administrative/derived from plan dates. No payment gateway, invoice, payment record, or paid status without verified payment is introduced.
- Audit records capture actor, target, reason, and timestamp for tenant lifecycle, owner activation, subscription changes, and account status changes. Audit rows are append-only and do not store clinical or patient data.

## Tests

```bash
npm run typecheck
npm run lint
npm test
npm run openapi
```

Integration tests use embedded PostgreSQL 16 binaries in an ignored `.test-pg/` directory. The suite covers migrations, RLS/context reset, password policy and generic login errors, session lifecycle and CSRF, tenant membership selection, Platform Owner bootstrap CLI and one-time enforcement, MFA enrollment/challenge/replay/recovery, patient-portal scope boundaries, and Phase 4 tenant/owner/subscription/user/audit management. Latest observed result: 11 files, 70 tests passing, including the Phase 5 gap-closure settings semantics, owner-clinician toggle/audit, permission-resolution parity, doctor user linking, and migration-list checks.

## Known limitations

- Real SMS/email delivery of owner activation tokens is not implemented; the backend returns the token once to the authenticated platform admin for approved out-of-band handoff. No public clinic registration exists.
- Real SMS/email OTP delivery, password reset, clinical records, appointments, billing/payment gateways, and paid subscriptions are not implemented. Subscription management is administrative only.
- Rate limiting is in-memory and per process; shared Redis limiting is deferred.
- No down migrations are provided; rollbacks must be explicit reviewed forward migrations.
- Production deployment, Terraform, DNS, and managed infrastructure remain out of scope.
- Docker was unavailable in the execution environment; verification used embedded PostgreSQL 16 instead.

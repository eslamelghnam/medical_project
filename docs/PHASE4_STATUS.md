# Phase 4 Status — Platform Management

## Scope

Phase 4 implements real Super Admin platform management on top of the completed Phase 2 foundation and Phase 3 identity/access foundation: tenant lifecycle, clinic-owner provisioning and activation, subscription plans/history, platform dashboard metrics, platform account administration, audit logging, frontend API integration, tests, and documentation.

The following remain explicitly out of scope and were not started: clinical records, appointments, patient portal expansion, payment gateways/invoices/paid-status claims, broad impersonation, and Phase 5 infrastructure/deployment work.

## Verified state

| Area | Status | Notes |
|---|---|---|
| Platform authorization | Implemented | Every platform route uses `requireAuth` plus a server-side `requirePlatformPermission` check. Permissions are resolved from the authenticated admin's role name and database grants; client claims are ignored. Fix applied so `platform_super_admin` is not automatically treated as a full owner. |
| Tenant lifecycle | Implemented | Paginated/searchable/sortable/filterable list, detail, create, edit, activate, suspend, and reactivate. Safe status transitions require a reason and write append-only status history. Duplicate slugs are rejected. |
| Atomic provisioning | Implemented | Tenant creation writes tenant + main branch + default settings + trial subscription in one transaction; owner provisioning writes user, identity, membership, activation hash, and audit in one transaction. No partial clinics are left behind. |
| Clinic-owner provisioning | Implemented | Admin creates the owner with no password. A one-time opaque activation token is returned once, stored only as an HMAC hash, never logged, and never used as a session token. Redemption sets an Argon2id password and activates a verified tenant-owner membership. No public registration exists. |
| Subscription foundation | Implemented | Plans store features, limits, interval, price metadata, trial days, and status. Tenant subscriptions store plan, start/expiry, stored status, and reason; effective status is derived from dates. Status transitions are validated and history is append-only. No payment, invoice, or verified-paid state is introduced. |
| Platform dashboard | Implemented | Metrics are counted from database tables. Loading, empty, and error states are implemented in the UI. No tenant clinical or patient data is exposed. |
| Platform user administration | Implemented | Paginated/filtered platform and tenant accounts with permitted fields only. Suspension revokes sessions; the critical platform owner and self-suspension are protected. No impersonation endpoint exists. |
| Audit | Implemented | Actor, target, reason, and timestamp recorded for tenant lifecycle, owner provisioning/activation, subscription changes, and account status changes. Audit rows are append-only and exclude secrets and clinical data. |
| RLS/runtime roles | Preserved | Tenant tables keep `tenant_id` and forced RLS. Platform-only membership operations use controlled `SECURITY DEFINER` functions granted to `eyadaty_platform_role`; no runtime superuser or `BYPASSRLS` was added. |
| Frontend integration | Implemented | Super Admin UI now reads/writes real APIs with Arabic RTL, existing layout, hash routes, responsive navigation, confirmation dialogs, validation, and clear success/error feedback. Owner activation is available from the login page. |
| OpenAPI/docs | Implemented | OpenAPI 3.1 regenerated with all Phase 4 paths and schemas; backend README and this status report updated. |

## Files added or materially changed

Backend:

- `migrations/0004_platform_management.sql` — plans, subscriptions, subscription history, tenant status history, activations, grants, permissions, and controlled `SECURITY DEFINER` functions.
- `src/db/schema.ts` — `platformAdmins.roleName` and Phase 4 tables.
- `src/auth/guards.ts` — permission resolution fix for `platform_super_admin`.
- `src/auth/store.ts` — audit writes accept `Pool | PoolClient`.
- `src/schemas/platform.ts`, `src/services/platform.ts`, `src/routes/platform.ts` — strict validation, business logic, and guarded endpoints.
- `src/app.ts` — platform route registration and secret redaction for `token`/`activationToken`.
- `src/openapi/spec.ts`, `docs/openapi.json` — regenerated API contract.
- `tests/integration/platformManagement.test.ts` — tenant lifecycle, duplicates, provisioning/activation, subscriptions/history/expiry, user protection, dashboard/audit, and permission-denial tests.
- `tests/integration/helpers.ts`, `tests/integration/tenantIsolation.test.ts` — PATCH helper and migration-list update.
- `README.md`.

Frontend:

- `src/lib/authApi.ts` — exported reusable `apiRequest`, added `PATCH`, normalized backend `fieldErrors` arrays.
- `src/lib/platformApi.ts` — typed Phase 4 client.
- `src/hooks/usePlatformResource.ts` — loading/empty/error state helper.
- `src/auth/types.ts`, `src/auth/access.ts` — platform permissions on `Me` and UI permission helper.
- `src/pages/PlatformOwnerDashboardPage.tsx` — real API-backed platform sections, forms, confirmations, tables, pagination, and one-time token display.
- `src/pages/LoginPage.tsx` — public owner-activation form.
- `src/components/layout/OwnerShell.tsx` — users/audit navigation; payments alias resolves to audit.
- `tests/platformApi.test.ts`, `tests/platformOwnerDashboard.test.tsx`.

`src/data/platform.ts` is no longer imported by the Super Admin page. It remains only because the unrelated patient-portal demo page still uses it for a demo phone number; no platform-management UI reads mock platform data.

## Actual verification results

Commands were run locally in this workspace; results below are the observed output.

| Command | Result |
|---|---|
| `npm --prefix clinic_saas/backend run typecheck` | Passed, no errors |
| `npm --prefix clinic_saas/backend run lint` | Passed, no warnings |
| `npm --prefix clinic_saas/backend test` | Passed: 10 files, 57 tests |
| `npm --prefix clinic_saas/backend run openapi` | Passed; `backend/docs/openapi.json` regenerated |
| `npm --prefix clinic_saas run lint` | Passed, no warnings |
| `npm --prefix clinic_saas test` | Passed: 5 files, 19 tests |
| `npm --prefix clinic_saas run build` | Passed; Vite emitted only the existing >500 kB chunk-size warning |

Backend integration tests used real embedded PostgreSQL 16 binaries because Docker/system `psql` were unavailable. The synthetic test database role password is separate from the synthetic user password used for policy-compliant accounts.

## Endpoint coverage

Tenants: `GET /platform/tenants`, `POST /platform/tenants`, `GET /platform/tenants/:tenantId`, `PATCH /platform/tenants/:tenantId`, `POST /platform/tenants/:tenantId/status`.

Owners: `POST /platform/owners`, `POST /platform/owners/activate`.

Plans/subscriptions: `GET/POST /platform/plans`, `PATCH /platform/plans/:id`, `GET /platform/subscriptions`, `GET/POST /platform/tenants/:tenantId/subscriptions`, `GET /platform/tenants/:tenantId/subscriptions/history`, `GET /platform/subscriptions/:subscriptionId/history`, `POST /platform/subscriptions/:subscriptionId/status`.

Users/audit/dashboard: `GET /platform/dashboard`, `GET /platform/users`, `GET /platform/users/:id`, `POST /platform/users/:id/status`, `GET /platform/audit`.

Backend tests cover invalid/duplicate tenant creation, atomic branch/settings/trial creation, lifecycle transitions and reasons, owner token hashing/replay/password policy/no-secret exposure, subscription replacement/expiry/history/transition validation, account suspension and session revocation, protected platform-owner accounts, database-derived dashboard metrics, audit contents, and denial when an authenticated `platform_super_admin` lacks a specific grant. Frontend tests cover loading/error/empty states, permission-aware action visibility, client validation before API calls, admin-created tenant submission with reason, one-time token display, API CSRF behavior, query filtering, and no browser-storage token persistence.

## Explicit limitations / incomplete criteria

- Owner activation tokens are returned once to the authenticated platform admin; there is no SMS/email delivery provider and no public clinic registration.
- Subscription management is administrative only. There is no payment provider, invoice, verified payment, or paid-status claim.
- Rate limiting remains in-memory and per process; shared Redis limiting is deferred.
- Real SMS/email OTP delivery, password reset, clinical records, appointments, patient-portal expansion, production deployment, Terraform, DNS, and managed infrastructure remain outside Phase 4.
- Phase 5 was not started.

# Phase 5 Status — Tenant Clinic Management

## Scope

Phase 5 implements real clinic-level profile/settings, branch, department, staff/doctor, tenant role/permission, and audit administration on top of the completed Phase 2 foundation, Phase 3 identity/access foundation, and Phase 4 platform management. Existing clinic UI is connected to real tenant APIs, and demo data was removed from the Phase 5 features only.

The following remain explicitly out of scope and were not started: patient records/history, appointments, reception workflows, diagnoses, prescriptions, labs, patient-portal expansion, payment gateways, deployment, domains, infrastructure, and unrelated redesign/refactors.

A Phase 5 gap-closure pass was then completed without starting Phase 6: a platform-controlled owner-clinician capability, shared server-side permission resolution for guards and `/auth/me`, permission-driven frontend route guards, consistent settings null/empty semantics, optional doctor-user linking, and matching backend/frontend tests. No clinical API or patient workflow was introduced.

## Verified state

| Area | Status | Notes |
|---|---|---|
| Tenant profile/settings | Implemented | Permitted profile, contact, address, location, branding metadata, working hours, timezone, currency, and preferences are validated with Zod and written in a transaction. Platform-controlled fields (`status`, `slug`, subscription, identifiers) are ignored. Sensitive changes are audited with reason and actor. |
| Branches | Implemented | Create, paginated/searchable list, detail, edit, activate/deactivate, per-tenant code uniqueness, and main-branch protection. Branch/department/staff assignments are validated against the same tenant and active references. |
| Departments | Implemented | Create, paginated/searchable list, detail, edit, activate/deactivate, and branch association. Duplicate names and invalid branch references are rejected; deactivation preserves historical references. |
| Staff | Implemented | Approved roles only (`tenant_owner`, `doctor`, `receptionist`, `nurse`, `accountant`), paginated/filtered list, permitted detail, secure invitation, one-time opaque activation token shown once and stored only as a hash, branch/department memberships, edit, suspend/reactivate, and revoke. No plaintext temporary password is issued. |
| Tenant roles/permissions | Implemented | Deny-by-default backend guards on every tenant endpoint. Platform and tenant scopes are separated; system roles are preserved; only explicit grant/deny overrides are supported. Grants are rejected when the actor does not possess the permission, and platform permissions cannot be granted from a tenant route. Guards and `/auth/me` now share one resolver. |
| Owner-clinician capability | Implemented | Option B: `tenants.owner_clinician_enabled` defaults to false and is platform-controlled only, at creation or later via `POST /platform/tenants/:tenantId/owner-clinician`. Only an active `tenant_owner` receives the doctor clinical codes while the flag is true; `role_permissions` are unchanged, deny overrides still apply, and every toggle is audited with actor, reason, timestamp, and before/after values. |
| Doctors | Implemented | Tenant-scoped doctor profiles with license uniqueness, approved branch/department references, permitted create/list/search/detail/edit, and plan-limit checks. No clinical records are introduced. |
| Security | Preserved | Auth + specific tenant permission required on each endpoint; tenant context comes only from verified server-side active membership; `X-Tenant-Id` is validated as a UUID hint but never sets context or authorizes. Parameterized SQL, strict schemas, no mass assignment, transactions, RLS, session/CSRF/Origin/cookie/MFA behavior, and append-only audit are preserved. No runtime superuser or `BYPASSRLS` was added. |
| Multi-clinic isolation | Implemented | Global `users` lookups use the platform pool; tenant queries use the tenant pool with transaction-scoped RLS. Cross-tenant staff/doctor detail and unselected-tenant access are denied in integration tests. |
| Frontend integration | Implemented | Arabic RTL clinic settings page now reads/writes real APIs with hash-route sections, responsive layout, loading/empty/error/success states, client validation, confirmation dialogs, permission-aware controls, one-time token display, and no browser-storage secrets. Demo KPI/panel data for clinic features was replaced by database-derived counts and records. Route access now uses only server-provided `tenantPermissions` and denies missing active tenant/MFA enrollment. |
| Settings semantics | Implemented | Blank UI fields are omitted and preserve stored values; explicit API `null` clears; `workingHours: []` means no hours; `preferences: {}` means no preferences; reason-only patches are audited no-ops. |
| Doctor-user linking | Implemented | Optional `userId` can be selected from active staff and is validated server-side against an active membership in the same tenant; no global user data is exposed. |
| OpenAPI/docs | Implemented | OpenAPI `3.1.0` regenerated with 62 paths (23 `/tenant*` paths); backend README and this status report updated. |

## Files added or materially changed

Backend:

- `migrations/0005_clinic_management.sql` — additive settings fields, `branches.code`, `departments.description`, membership job/department fields, RLS-protected `doctors`, controlled `SECURITY DEFINER` platform functions, grants, and audit seed.
- `migrations/0006_owner_clinician.sql` — platform-controlled `tenants.owner_clinician_enabled`, default false, with no role-permission grant.
- `src/db/schema.ts` — Phase 5 fields, `doctors` table, and `tenants.ownerClinicianEnabled`.
- `src/auth/permissions.ts`, `src/auth/tenantPermissions.ts` — clinical capability codes and one resolver used by guards and `/auth/me`.
- `src/auth/guards.ts`, `src/auth/service.ts` — replaced duplicated permission computation with the shared resolver.
- `src/schemas/tenant.ts` — strict Zod schemas plus explicit null/empty-collection settings semantics.
- `src/schemas/platform.ts`, `src/services/platform.ts`, `src/routes/platform.ts` — optional creation flag and audited post-creation owner-clinician toggle.
- `src/services/clinic.ts` — settings merge/clear logic, branches, departments, staff, doctors, roles/permissions, audit, and entitlements.
- `src/routes/clinic.ts`, `src/app.ts` — guarded tenant routes plus public one-time staff activation; route registration.
- `src/openapi/spec.ts`, `docs/openapi.json` — regenerated API contract with the owner-clinician endpoint.
- `tests/integration/clinicManagement.test.ts` — integration tests for auth, settings semantics, owner-clinician permission parity, branches, departments, staff activation, escalation, suspension/revocation, multi-clinic isolation, doctors/entitlements, and audit/RLS.
- `tests/integration/platformManagement.test.ts` — platform-only toggle authorization, audit completeness, and unchanged role grants.
- `tests/integration/tenantIsolation.test.ts`, `tests/integration/helpers.ts` — migration-list update and test helpers.
- `README.md`.

Frontend:

- `src/lib/clinicApi.ts`, `src/lib/platformApi.ts` — typed tenant/platform clients using cookie/CSRF `apiRequest`, including the owner-clinician toggle.
- `src/pages/ClinicSettingsPage.tsx` — real API-backed sections for profile, branches, departments, staff, doctors, roles/permissions, audit, search, filters, forms, confirmations, states, blank-field omission, and optional doctor-user linking.
- `src/pages/PlatformOwnerDashboardPage.tsx` — creation and post-creation Super Admin controls for `ownerClinician` with confirmation and reason.
- `src/auth/access.ts` — permission-driven route access with deny-by-default, no role-name clinical grants, active-tenant and MFA checks.
- `src/components/settings/SettingsHeader.tsx`, `ClinicKpis.tsx`, `ClinicStatusPanels.tsx` — database-derived navigation, counts, and overview panels replacing Phase 5 demo data.
- `src/components/layout/AppShell.tsx` — optional real clinic/user props with backward-compatible defaults for unrelated pages.
- `tests/clinicApi.test.ts`, `tests/platformApi.test.ts`, `tests/ClinicSettingsPage.test.tsx`, `tests/platformOwnerDashboard.test.tsx`, `tests/access.test.ts`.

## Actual verification results

Commands were run locally in this workspace; results below are the observed output.

| Command | Result |
|---|---|
| `npm --prefix clinic_saas/backend run typecheck` | Passed, no errors |
| `npm --prefix clinic_saas/backend run lint` | Passed, no warnings |
| `npm --prefix clinic_saas/backend test` | Passed: 11 files, 70 tests |
| `npm --prefix clinic_saas/backend run openapi` | Passed; `backend/docs/openapi.json` regenerated as OpenAPI 3.1 |
| `npm --prefix clinic_saas run lint` | Passed, no warnings |
| `npx tsc -b --pretty false` in `clinic_saas` | Passed, no errors |
| `npm --prefix clinic_saas test` | Passed: 8 files, 38 tests |
| `npm --prefix clinic_saas run build` | Passed; Vite emitted only the existing >500 kB chunk-size warning |

Backend integration tests used real embedded PostgreSQL 16 binaries because Docker/system `psql` were unavailable. The synthetic test database role password is separate from the synthetic user password used for policy-compliant accounts.

## Endpoint coverage

Settings: `GET/PATCH /tenant/settings`.

Platform owner-clinician: `POST /platform/tenants/:tenantId/owner-clinician`; the flag may also be set via optional `ownerClinician` in `POST /platform/tenants`.

Branches: `GET/POST /tenant/branches`, `GET/PATCH /tenant/branches/:id`, `POST /tenant/branches/:id/status`, `POST /tenant/branches/:branchId/departments`, `POST /tenant/branches/:branchId/staff`.

Departments: `GET/POST /tenant/departments`, `GET/PATCH /tenant/departments/:id`, `POST /tenant/departments/:id/status`.

Staff: `POST /tenant/staff/invitations`, `POST /tenant/staff/invitations/activate`, `GET /tenant/staff`, `GET/PATCH /tenant/staff/:membershipId`, `POST /tenant/staff/:membershipId/status`, `POST /tenant/staff/:membershipId/revoke`.

Roles/permissions: `GET /tenant/roles`, `GET /tenant/permissions`, `POST /tenant/staff/:membershipId/permission-overrides`, `DELETE /tenant/staff/:membershipId/permission-overrides/:permissionCode`.

Doctors/audit: `GET/POST /tenant/doctors`, `GET/PATCH /tenant/doctors/:id`, `GET /tenant/audit`.

Backend tests cover unauthenticated and unauthorized access, invalid tenant hints, cross-tenant denial, settings validation and audit, branch/department status transitions and duplicate/invalid references, secure invitation activation and replay prevention, privilege escalation rejection, staff suspension/revocation and tenant-scoped session revocation, doctor license uniqueness and plan entitlements, multi-clinic isolation, RLS behavior, and audit visibility. Gap-closure tests additionally cover omitted/null/empty settings semantics, reason-only no-ops, doctor-user linking, platform-only owner-clinician toggles with complete audit records, unchanged `role_permissions`, and identical clinical permissions from guards and `/auth/me`.

Frontend tests cover loading/error/empty/success states, real data rendering, profile validation, invalid JSON rejection, one-time token display without browser storage, permission-aware control visibility, partial availability when other tenant endpoints return 403, confirmation-dialog reason enforcement, API filtering/CSRF behavior, and token-in-body activation requests. Gap-closure tests additionally cover blank-field omission, doctor-user selection, Super Admin post-creation toggles, permission-driven route access, and denial without active tenant, permissions, or MFA enrollment.

## Explicit limitations / incomplete criteria

- There is no SMS/email delivery provider; invitation tokens are returned once to the authenticated clinic administrator and must be transferred securely out of band.
- Branch/department closure preserves history instead of deleting records; no hard-delete workflow exists.
- Tenant role customization is limited to explicit grant/deny permission overrides; creating/editing system roles or granting platform permissions is intentionally unsupported.
- The owner-clinician flag grants the doctor clinical codes used by the shared resolver; it does not grant `tenant.vitals.record`, platform permissions, or any new clinical API. Nurse and other role permissions remain unchanged.
- In-memory sensitive-operation rate limiting remains per process; shared Redis limiting is deferred.
- Data residency region, payment provider, DNS/domain ownership, RPO/RTO, and formal compliance scope remain unresolved outside Phase 5.
- Patient records, appointments, reception workflows, diagnoses, prescriptions, labs, patient-portal expansion, payment gateways, deployment, and infrastructure were not started.
- Phase 6 has **NOT** started.

# Phase 3 Status — Identity & Access Foundation

## Scope

Phase 3 is limited to backend-enforced identity, authentication, sessions, authorization, tenant membership/context, Platform Owner bootstrap, MFA foundation, patient-portal identity foundation, frontend login integration, tests, and documentation. Phase 4 workflows (clinical records, appointments, billing/subscriptions, full clinic onboarding) were not started.

## Verified state

| Area | Status | Notes |
|---|---|---|
| Password security | Implemented | Argon2id hashing, policy validation, generic login errors, dummy-hash path, no plaintext or password logging. |
| Sessions | Implemented | Opaque random tokens, DB hash only, HttpOnly/CSRF cookies, Secure + `__Host-` in production, idle/absolute expiry, revocation, logout, logout-all, session listing/deletion, rotation on MFA/tenant/recovery changes. |
| Authentication endpoints | Implemented | `login`, `logout`, `logout-all`, `me`, `sessions`, `sessions/:id`, plus CSRF and MFA endpoints. |
| CSRF/origin validation | Implemented | Signed `eyadaty_csrf` cookie + `X-CSRF-Token`; mutating requests require an allowed `Origin`. |
| Brute-force protection | Implemented (limited) | In-memory per-identifier attempts; shared Redis limiter deferred. |
| Authorization | Implemented | Server-derived permissions, deny-before-allow overrides, explicit guards; no client role/permission claims accepted. |
| Roles | Implemented | `platform_owner`, `platform_super_admin`, `tenant_owner`, `doctor`, `receptionist`, `nurse`, `accountant`, separate patient-portal scope. |
| Tenant membership/context | Implemented | Active membership resolver, multiple clinics, suspended/revoked membership denial, safe single-clinic selection, `SECURITY DEFINER` lookup, RLS transaction context. |
| RLS context reset | Verified | Integration tests cover cross-tenant denial and pooled-connection context reset with `set_config(..., true)`. |
| Platform Owner bootstrap | Implemented | One-time CLI with hidden password input, reason, audit entry, duplicate/existing-user refusal, no secrets in argv/logs/output. |
| MFA foundation | Implemented | Encrypted TOTP secrets, enrollment/activation, challenge verification, recovery-code hashes, replay/reuse rejection, Platform Owner enforcement. |
| Patient portal foundation | Implemented (foundation only) | Verified portal scope, no patient ID from URL trusted, demo portal session kept in memory with no localStorage auth. OTP delivery disabled by default; `test` mode is only for tests. |
| Frontend login | Implemented | Real API login, MFA step, role/scope landing, guarded routes, expired-session message, accurate errors, no localStorage auth token. Demo dashboards remain demo data. |
| OpenAPI/docs | Implemented | Generated OpenAPI 3.1 includes Phase 3 endpoints; backend README and `.env.example` updated. |

## Files added or materially changed

Backend:

- `src/auth/` (permissions, context, guards, CSRF, service, store)
- `src/cli/bootstrapOwner.ts`
- `src/db/bootstrapOwner.ts`
- `src/lib/` crypto/cookies/password/TOTP helpers
- `src/routes/auth.ts`, `src/routes/portalAuth.ts`
- `src/schemas/auth.ts`, `src/schemas/validation.ts`
- `src/openapi/spec.ts`, `docs/openapi.json`
- `migrations/0003_identity_access.sql`
- `src/config/env.ts`, `src/app.ts`, `src/server.ts`
- `README.md`, `.env.example`
- `vitest.config.ts`, `tests/config.ts`, `tests/integration/*`, `tests/unit/authPrimitives.test.ts`

Frontend:

- `src/auth/` (provider, context store, access rules, hook, types)
- `src/lib/authApi.ts`
- `src/components/LoginForm.tsx`
- `src/pages/LoginPage.tsx`
- `src/App.tsx`
- `.env.example`
- `vitest.config.ts`, `tests/setup.ts`, `tests/authApi.test.ts`, `tests/LoginForm.test.tsx`, `tests/AppGuards.test.tsx`
- `package.json`

## Actual verification results

Commands were run locally in this workspace; results below are the observed output.

| Command | Result |
|---|---|
| `npm --prefix clinic_saas/backend run typecheck` | Passed, no errors |
| `npm --prefix clinic_saas/backend run lint` | Passed, no warnings |
| `npm --prefix clinic_saas/backend test` | Passed: 9 files, 49 tests |
| `npm --prefix clinic_saas run lint` | Passed, no warnings |
| `npm --prefix clinic_saas test` | Passed: 3 files, 8 tests |
| `npm --prefix clinic_saas run build` | Passed; Vite emitted only the existing >500 kB chunk-size warning |

Integration tests used real embedded PostgreSQL 16 binaries because Docker/system `psql` were unavailable. The test database role password is separate from the synthetic user password used for policy-compliant user accounts.

## Endpoint coverage

Auth: `POST /api/v1/auth/login`, `POST /api/v1/auth/logout`, `POST /api/v1/auth/logout-all`, `GET /api/v1/auth/me`, `GET /api/v1/auth/me/tenants`, `GET /api/v1/auth/me/permissions`, `POST /api/v1/auth/tenant`, `GET /api/v1/auth/sessions`, `DELETE /api/v1/auth/sessions/:sessionId`, `GET /api/v1/auth/csrf`.

MFA: `POST /api/v1/auth/mfa/verify`, `POST /api/v1/auth/mfa/totp/enroll`, `POST /api/v1/auth/mfa/totp/activate`, `POST /api/v1/auth/mfa/recovery-codes`.

Portal/protected: `POST /api/v1/portal/auth/otp/request`, `POST /api/v1/portal/auth/otp/verify`, `GET /api/v1/portal/me`, `GET /api/v1/platform/context`, `GET /api/v1/tenant/context`.

Tests cover login success/failure/generic errors, CSRF and origin enforcement, rate limits, session listing/revocation/logout-all/expiry, tenant selection and forged-hint rejection, RLS isolation, Platform Owner bootstrap and enforcement, MFA enrollment/challenge/replay/recovery, and patient-portal scope boundaries.

## Explicit limitations / incomplete criteria

- Real SMS/email OTP delivery is not operational. `PORTAL_OTP_MODE=disabled` by default and `test` mode exists only for automated tests. No production provider is configured.
- Password reset, public registration, clinic onboarding/CRUD, patient CRUD, appointments, records, prescriptions, labs, subscriptions, billing/payment gateways, and production deployment remain out of scope.
- Role/permission management endpoints are not part of Phase 3. Session rotation is implemented for MFA verification, tenant selection, and recovery-code regeneration, but there is no admin API that changes roles yet.
- Rate limiting is in-memory and process-local; Redis/shared limiting is deferred.
- No down migrations; rollbacks must be explicit reviewed forward migrations.
- Frontend dashboards still use the existing demo data; this phase only replaces the fake login with server-verified sessions and route guards. It does not connect clinical/demo screens to backend workflows.
- Open decisions remain: data residency, payment provider, SMS/email provider, DNS/domain ownership, RPO/RTO, and compliance scope.

## Next phase

Phase 4 should begin only after the open decisions above are resolved. Candidate work is clinical/module APIs, real clinic onboarding and membership management, real patient portal OTP delivery, shared Redis rate limiting, generated OpenAPI client adoption in the frontend, and deployment/infrastructure work. None of that was started in Phase 3.

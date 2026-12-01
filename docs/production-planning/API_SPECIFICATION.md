# API Specification — Eyadaty Pro Production Platform

**Status:** Proposed API contract; no endpoints are implemented in Phase 1.  
**Depends on:** `ARCHITECTURE.md`, `DATABASE_SCHEMA.md`, `SECURITY_MODEL.md`, `DECISIONS.md` D-10/D-19.  
**Base URL (planned):** `https://api.eyadatypro.com/api/v1` — domain is a placeholder pending DNS verification.

---

## 1. Conventions

- REST JSON over HTTPS only. UTF-8, `Content-Type: application/json`.
- OpenAPI 3.1 is generated from shared Zod schemas; the frontend uses a generated TypeScript client.
- IDs are UUIDs (UUIDv7). Timestamps are ISO-8601 UTC (`2026-11-26T10:30:00Z`).
- Request/response field names are `camelCase`; database `snake_case` is mapped in repositories.
- Authentication uses opaque session cookies, never bearer JWT in localStorage.
- Tenant selection uses an optional `X-Tenant-Id: <uuid>` **hint**; the server verifies membership and resolves the real tenant. It is never authoritative.
- State-changing requests require `X-CSRF-Token` and pass `Origin`/`Referer` checks.
- Mutating endpoints that can be retried accept `Idempotency-Key: <uuid>`; replay returns the original result.
- Every response includes `X-Request-Id`. Clients may send their own `X-Request-Id` for correlation.
- Errors use Problem+JSON (RFC 9457 style) with stable `code` values in Arabic-safe UI mapping.

### 1.1 Error format

```json
{
  "type": "https://errors.eyadatypro.com/tenant/forbidden",
  "title": "Forbidden",
  "status": 403,
  "code": "TENANT_FORBIDDEN",
  "message": "لا تملك صلاحية الوصول إلى هذه العيادة.",
  "traceId": "req_01J9...",
  "fieldErrors": []
}
```

Rules: no stack traces, SQL text, PHI, or raw tokens in errors. Message text may be Arabic; `code` is stable English for client logic.

### 1.2 Pagination, filtering, sorting

- Collection endpoints accept `page` (default 1), `pageSize` (default 25, max 100), `sort` (`field:asc|desc`), and `q`.
- Date filters: `from`, `to` (ISO date or timestamp). Status filters use enum codes, not Arabic labels.
- Response shape:

```json
{
  "items": [],
  "page": 1,
  "pageSize": 25,
  "total": 48,
  "sort": "createdAt:desc"
}
```

The owner dashboard's current 5-row clinic pagination maps to `pageSize=5`; server returns real totals instead of client slicing.

### 1.3 Versioning and compatibility

- Version is in the URL path (`/api/v1`). Breaking changes require `/api/v2`.
- Deprecated endpoints return `Deprecation` and `Sunset` headers.
- Additive fields are non-breaking; clients must ignore unknown fields.

### 1.4 Rate limits (proposed defaults)

| Scope | Limit |
|---|---|
| `/auth/login` | 5 attempts / 15 min per identifier hash + IP |
| `/portal/auth/otp/request` | 3 requests / 10 min per identifier hash; 20 / hour per IP |
| `/portal/auth/otp/verify` | 5 attempts per code; 20 / hour per IP |
| Authenticated tenant reads | 300 requests / min per tenant/user |
| Mutations | 60 requests / min per user |
| File upload signing | 20 requests / min per user |
| Platform endpoints | 120 requests / min per admin |

429 responses include `Retry-After`. Limits trigger audit events for auth/OTP abuse.

---

## 2. Endpoint catalog

Permission codes match `SECURITY_MODEL.md` §3.2. `T` = tenant scope, `P` = platform scope, `PORTAL` = patient portal scope.

### 2.1 Authentication and identity

| Method | Path | Scope / permission | Purpose |
|---|---|---|---|
| POST | `/auth/login` | public | Email/phone + password; sets opaque session cookie; generic failure response |
| POST | `/auth/refresh` | public cookie | Rotates refresh token and issues new short-lived session |
| POST | `/auth/logout` | session | Revokes current session; clears cookies |
| GET | `/auth/me` | session | Current user profile, status, MFA state |
| GET | `/auth/me/permissions` | session | Effective platform/tenant permission codes (UI shaping only) |
| GET | `/auth/me/tenants` | session | Active memberships available to session |
| POST | `/auth/password/forgot` | public | Single-use reset token; generic response |
| POST | `/auth/password/replace` | reset token | Applies new password and revokes sessions |
| POST | `/auth/mfa/totp/enroll` | session | Returns secret/URI for TOTP setup |
| POST | `/auth/mfa/totp/activate` | session + enrollment | Activates TOTP with valid code |
| POST | `/auth/mfa/verify` | session | Step-up verification for privileged actions |
| GET | `/auth/mfa/recovery-codes` | session + MFA | Returns newly generated single-use codes once |
| POST | `/auth/otp/request` | public | Email/phone verification code (staff activation flows) |
| POST | `/auth/otp/verify` | public | Consumes verification code |

No route exists to create a `platform_admins` record.

### 2.2 Platform administration (`P`)

All endpoints require a platform session and the listed `platform.*` permission.

| Method | Path | Permission | Purpose |
|---|---|---|---|
| GET | `/platform/overview` | `platform.tenants.view` + `platform.payments.view` | Stats derived from DB: tenants, active/expired/suspended, paid revenue |
| GET | `/platform/clinics` | `platform.tenants.view` | Filter/sort/paginate tenants with derived status |
| POST | `/platform/clinics` | `platform.tenants.manage` | Provision tenant + initial subscription + owner invitation |
| GET | `/platform/clinics/:tenantId` | `platform.tenants.view` | Tenant detail |
| PATCH | `/platform/clinics/:tenantId/status` | `platform.tenants.manage` | Activate/suspend with required `reason`; writes platform audit |
| GET | `/platform/plans` | `platform.plans.view` | Plans and entitlements |
| POST | `/platform/plans` | `platform.plans.manage` | Create plan with validation (name, interval, price) |
| PATCH | `/platform/plans/:planId` | `platform.plans.manage` | Update price/entitlements/active state |
| GET | `/platform/subscriptions` | `platform.subscriptions.view` | Subscription list with status/dates |
| POST | `/platform/subscriptions` | `platform.subscriptions.manage` | Start/renew subscription for tenant |
| PATCH | `/platform/subscriptions/:id` | `platform.subscriptions.manage` | Cancel, grace, suspend, reactivate |
| GET | `/platform/invoices` | `platform.payments.view` | Invoice list |
| GET | `/platform/payments` | `platform.payments.view` | Payment list; revenue from `status='paid'` only |
| POST | `/platform/payments/:id/refund` | `platform.payments.manage` | Refund with reason; MFA step-up |
| GET | `/platform/audit-logs` | `platform.audit.view` | Immutable platform action history |
| POST | `/platform/impersonation` | `platform.support.manage` | Time-limited tenant support access with reason |
| DELETE | `/platform/impersonation/:id` | `platform.support.manage` | End impersonation early |
| GET | `/platform/support-tickets` | `platform.support.manage` | Support queue |
| PATCH | `/platform/support-tickets/:id` | `platform.support.manage` | Assign/close ticket |

### 2.3 Tenant settings, branches, staff, and permissions (`T`)

| Method | Path | Permission | Purpose |
|---|---|---|---|
| GET | `/tenant/settings` | `tenant.settings.view` | Clinic config, timezone, working hours, feature flags |
| PATCH | `/tenant/settings` | `tenant.settings.manage` | Update config; audit before/after |
| GET | `/tenant/branches` | `tenant.settings.view` | Branch list |
| POST | `/tenant/branches` | `tenant.settings.manage` | Create branch (entitlement checked) |
| PATCH | `/tenant/branches/:id` | `tenant.settings.manage` | Update/close branch |
| GET | `/tenant/departments` | `tenant.settings.view` | Departments |
| POST | `/tenant/departments` | `tenant.settings.manage` | Create department |
| GET | `/tenant/roles` | `tenant.staff.view` | Roles and permission bundles |
| GET | `/tenant/permissions` | `tenant.staff.view` | Available tenant permission codes |
| GET | `/tenant/staff` | `tenant.staff.view` | Staff list with role/branch/status |
| POST | `/tenant/invitations` | `tenant.staff.manage` | Invite user to tenant with role; no password in request |
| POST | `/tenant/invitations/:id/accept` | public token | Accept invitation; create identity/password |
| PATCH | `/tenant/staff/:id` | `tenant.staff.manage` | Change role/branch/status; audited |
| POST | `/tenant/staff/:id/permission-overrides` | `tenant.staff.manage` | Grant/deny specific permission; audited |
| GET | `/tenant/doctors` | `tenant.doctors.view` | Doctor directory |
| POST | `/tenant/doctors` | `tenant.doctors.manage` | Add doctor profile/license |
| PATCH | `/tenant/doctors/:id` | `tenant.doctors.manage` | Update doctor profile/status |

Settings page (current `#/settings`) maps primarily to `/tenant/settings`, `/tenant/branches`, and `/tenant/departments`.

### 2.4 Patients (`T`)

| Method | Path | Permission | Purpose |
|---|---|---|---|
| GET | `/patients` | `tenant.patients.read` | Search/filter/paginate patients; no PHI in query string logs beyond hashed q |
| POST | `/patients` | `tenant.patients.create` | Register patient; MRN assigned server-side |
| GET | `/patients/:id` | `tenant.patients.read` | Demographics + current summary |
| PATCH | `/patients/:id` | `tenant.patients.update` | Demographic update; clinical fields rejected by schema |
| GET | `/patients/:id/contacts` | `tenant.patients.read` | Contact list |
| POST | `/patients/:id/contacts` | `tenant.patients.update` | Add verified contact |
| GET | `/patients/:id/timeline` | `tenant.patients.read` | Append-only clinical timeline with access log |
| POST | `/patients/duplicate-review` | `tenant.patients.update` | Report/merge-review candidate; never auto-merge |
| GET | `/patients/:id/documents` | `tenant.patients.read` | Document metadata list |

`patientId` is always from the path and still object-checked against tenant context. MRN is an output field for display only.

### 2.5 Appointments and queue (`T`)

| Method | Path | Permission | Purpose |
|---|---|---|---|
| GET | `/appointments` | `tenant.appointments.read` | Filters: `date`, `doctorId`, `status`, `branchId`, `q` |
| POST | `/appointments` | `tenant.appointments.create` | Book slot; double-booking prevented by DB constraint |
| GET | `/appointments/:id` | `tenant.appointments.read` | Detail with status history |
| PATCH | `/appointments/:id` | `tenant.appointments.update` | Reschedule, room, reason; optimistic `version` |
| POST | `/appointments/:id/check-in` | `tenant.queue.manage` | Set `waiting` and queue number |
| POST | `/appointments/:id/status` | `tenant.appointments.update` | Transition to `waiting`/`in_examination`/`completed`/`cancelled`/`no_show` |
| GET | `/appointments/queue` | `tenant.appointments.read` | Doctor queue for date; derived counts |
| GET | `/appointments/:id/events` | `tenant.appointments.read` | Status event history |

Doctor dashboard current tabs map to `status=all|waiting|in_examination|completed`; counts come from the API, not hardcoded 18/4/1/13.

### 2.6 Encounters, diagnoses, and allergies (`T`)

| Method | Path | Permission | Purpose |
|---|---|---|---|
| GET | `/encounters` | `tenant.encounters.read` | Filters: patient, doctor, date, status |
| POST | `/encounters` | `tenant.encounters.create` | Start encounter from appointment or walk-in |
| GET | `/encounters/:id` | `tenant.encounters.read` | Full encounter with notes/diagnoses |
| PATCH | `/encounters/:id/draft` | `tenant.encounters.update` | Edit only while status `draft`/`in_progress` |
| POST | `/encounters/:id/sign` | `tenant.encounters.sign` | Immutable signature event with MFA step-up |
| POST | `/encounters/:id/notes` | `tenant.encounters.create` | Append-only note; cannot edit after sign |
| POST | `/encounters/:id/diagnoses` | `tenant.diagnoses.manage` | Add ICD-10 diagnosis |
| GET | `/patients/:id/allergies` | `tenant.patients.read` | Allergy list with verification state |
| POST | `/patients/:id/allergies` | `tenant.allergies.manage` | Record allergy |
| POST | `/allergies/:id/verify` | `tenant.allergies.verify` | Mark verified by authorized clinician |

Patient record page (`#/record`) maps to `/patients/:id`, `/encounters`, `/diagnoses`, `/allergies`, and document endpoints. URL `patientName`/`patient` params are removed.

### 2.7 Prescriptions and medications (`T`)

| Method | Path | Permission | Purpose |
|---|---|---|---|
| GET | `/medications` | `tenant.prescriptions.read` | Tenant medication catalog search |
| GET | `/prescriptions` | `tenant.prescriptions.read` | Filters: patient, prescriber, status |
| POST | `/prescriptions` | `tenant.prescriptions.create` | Draft prescription linked to signed encounter |
| GET | `/prescriptions/:id` | `tenant.prescriptions.read` | Detail with items and check result |
| POST | `/prescriptions/:id/items` | `tenant.prescriptions.create` | Add item; draft only |
| POST | `/prescriptions/:id/contraindication-check` | `tenant.prescriptions.check` | Run/check allergy interaction; returns `clear|conflict|unknown` |
| POST | `/prescriptions/:id/sign` | `tenant.prescriptions.sign` | Sign; blocked if `conflict` unresolved |
| POST | `/prescriptions/:id/amend` | `tenant.prescriptions.create` | Create new version linked via `amendsPrescriptionId` |
| PATCH | `/prescriptions/:id/status` | `tenant.prescriptions.update` | Complete/discontinue/void with reason |

The UI may display "معتمد" only when `signedBy` and `signedAt` exist; "فحص التعارضات" only when a check row exists with `result=clear`.

### 2.8 Laboratory (`T`)

| Method | Path | Permission | Purpose |
|---|---|---|---|
| GET | `/lab-orders` | `tenant.labs.read` | Filters: patient, encounter, status |
| POST | `/lab-orders` | `tenant.labs.order` | Order tests from encounter |
| GET | `/lab-orders/:id` | `tenant.labs.read` | Order + results |
| POST | `/lab-orders/:id/results` | `tenant.labs.record` | Record result rows |
| POST | `/lab-results/:id/verify` | `tenant.labs.verify` | Verify result; immutable afterward |
| POST | `/lab-results/:id/amend` | `tenant.labs.verify` | Append corrected version |

### 2.9 Billing and payments (`T` / `P` / `WEBHOOK`)

Provider-neutral foundation implemented in Phase 9; concrete provider operations remain blocked on D-19. The generated OpenAPI file is authoritative.

| Method | Path | Permission | Purpose |
|---|---|---|---|
| GET | `/billing/summary` | platform/tenant invoice or billing view | Scope-aware counts and `providerConfigured` |
| GET | `/billing/invoices` | platform/tenant invoice or billing view | Paginated invoices; tenant scope enforced server-side |
| GET | `/billing/invoices/:id` | platform/tenant invoice or billing view | Invoice detail with append-only attempts/refunds |
| POST | `/billing/invoices` | `platform.invoices.manage` or `platform.payments.manage` | Owner creates plan-snapshot invoice; no client amount |
| POST | `/billing/invoices/:id/checkout` | platform/tenant invoice or billing manage | Delegates to adapter; `503` before D-19 |
| POST | `/billing/refunds` | `platform.invoices.manage` or `platform.payments.manage` | Owner refund request; capped by DB trigger; `503` before D-19 |
| GET | `/billing/revenue` | platform invoice/payments view | Gross, refunded and net minor units |
| POST | `/billing/subscriptions/expire` | `platform.subscriptions.manage` | Expire overdue subscriptions and enqueue notices |
| POST | `/billing/subscriptions/generate-renewals` | `platform.subscriptions.manage` | Create one renewal invoice per upcoming period |
| POST | `/billing/subscriptions/:id/transition` | `platform.subscriptions.manage` | Reasoned transition; only billing may reinstate expired |
| POST | `/billing/notifications/process` | `platform.subscriptions.manage` | Honest scan; no delivery claimed |
| POST | `/payments/webhooks/:providerCode` | adapter signature only | Raw-body webhook; idempotent, digest-only ledger |

### 2.10 Patient portal (`PORTAL`)

All endpoints resolve patient IDs from `patient_portal_access`, never from query params.

| Method | Path | Permission | Purpose |
|---|---|---|---|
| POST | `/portal/auth/otp/request` | public | Request real OTP for registered phone/email; generic response |
| POST | `/portal/auth/otp/verify` | public | Verify OTP; sets `scope=patient_portal` session cookie |
| POST | `/portal/session/renew` | portal session | Renew active server session |
| GET | `/portal/me` | portal session | Masked identity, session expiry, authorized patient list |
| GET | `/portal/patients/:id/summary` | `portal.self.read` | Four summary cards from signed records |
| GET | `/portal/patients/:id/instructions` | `portal.instructions.read` | Approved physician instructions from signed encounter notes |
| GET | `/portal/patients/:id/prescriptions` | `portal.prescriptions.read` | Signed prescriptions only |
| GET | `/portal/patients/:id/labs` | `portal.labs.read` | Verified lab results only |
| GET | `/portal/patients/:id/appointments` | `portal.self.read` | Upcoming appointments |
| GET | `/portal/patients/:id/billing` | `portal.billing.read` | Billing records or explicit empty state |
| GET | `/portal/patients/:id/messages` | `portal.self.read` | Message thread |
| POST | `/portal/patients/:id/messages` | `portal.messages.send` | Send draft/message; no real delivery claimed until wired |

### 2.11 Files, notifications, audit, health

| Method | Path | Scope / permission | Purpose |
|---|---|---|---|
| POST | `/files/presign-upload` | tenant or portal, upload permission | Returns short-lived presigned PUT and file ID |
| POST | `/files/:id/complete` | upload owner | Verify checksum, trigger scan, mark `pending` |
| GET | `/files/:id/download-url` | authorized file reader | Authorize then return short-lived presigned GET |
| POST | `/patients/:id/documents` | `tenant.patients.update` | Link scanned file to patient |
| GET | `/notifications` | session | Current user's notifications |
| PATCH | `/notifications/:id/read` | session | Mark read |
| GET | `/notification-preferences` | session | Channel/event preferences |
| PATCH | `/notification-preferences` | session | Update preferences |
| GET | `/audit/logs` | `tenant.audit.view` | Tenant audit trail |
| GET | `/audit/access-logs` | `tenant.audit.view` | PHI access history |
| GET | `/health/live` | public | Process liveness |
| GET | `/health/ready` | internal | DB/Redis readiness |
| GET | `/health/jobs` | internal | Queue/worker health |

---

## 3. Security requirements by endpoint group

| Group | Required checks |
|---|---|
| Auth | Rate limit, generic errors, password/OTP hashing, session cookie flags, CSRF on POST, audit login/logout/failure |
| Platform | Platform session, `platform.*` permission, MFA step-up for refunds/admin grants, platform audit entry |
| Tenant settings/staff | Tenant session, membership, permission, entitlement checks, before/after audit |
| Patients/appointments | Tenant session, patient-level service check for PHI, RLS transaction, access log |
| Encounters/prescriptions/labs | Tenant session, clinical role check, signed-record immutability, contraindication truth rule |
| Portal | Portal session scope, `patient_portal_access` check, no URL identity, minimized payload |
| Files | Upload authorization, size/MIME limits, checksum, scan status, presigned URL expiry, audit download |
| Billing | Tenant or platform scope, paid-only revenue rule, webhook signature/idempotency in Phase 9 |

---

## 4. Frontend page-to-API mapping

| Current route/page | Primary endpoints | Required change |
|---|---|---|
| `#/login` | `/auth/login`, `/auth/me`, `/auth/me/tenants`, `/auth/me/permissions` | Replace setTimeout and unconditional navigation with role-based landing |
| `#/dashboard` | `/appointments/queue`, `/appointments/:id/status`, `/encounters` | Derived counts, real queue workflow, exam panel from encounter |
| `#/reception` | `/patients`, `/appointments`, `/tenant/settings` | Real stats/quick booking/filters/pagination |
| `#/patients` | `/patients` | Real CRUD/search/filter |
| `#/record` | `/patients/:id`, `/encounters`, `/allergies`, `/files` | Remove URL patientName/MRN selection; real print data |
| `#/prescriptions`, `#/labs` | `/prescriptions`, `/lab-orders`, `/lab-results` | Replace placeholders with real lists |
| `#/settings` | `/tenant/settings`, `/tenant/branches`, `/tenant/departments` | Persist forms; remove false NPHIES/HIPAA claims |
| `#/owner` | `/platform/*` | Replace localStorage with real platform APIs; owner guard server-side |
| `#/portal` | `/portal/*` | Replace client session with OTP server session and access records |

All routes retain their current labels and visual shell during migration; only data sources and guards change.



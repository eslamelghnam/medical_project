# Security Model — Eyadaty Pro Production Platform

**Status:** Proposed security architecture and threat model; not implemented in Phase 1.  
**Depends on:** `ARCHITECTURE.md`, `DATABASE_SCHEMA.md`, `API_SPECIFICATION.md`.  
**Critical note:** The current prototype is not safe for real patient data. See `EYADATY_PRO_FULL_AUDIT.md` sections 6 and 8.3.

---

## 1. Security objectives

1. No user can read or modify a tenant's data without an active, verified membership in that tenant.
2. No user can read a patient's medical data without an explicit patient-level authorization rule.
3. No client-side value (URL, localStorage, hidden field, header alone) is trusted for identity, role, tenant, or patient selection.
4. Clinical facts are attributable, immutable after approval, and reconstructable through append-only history.
5. Secrets, PHI, and authentication tokens never appear in logs, error responses, analytics, or support tools.
6. Every sensitive read/write is auditable; every platform-level action has a separate immutable audit trail.
7. Compliance certifications are not claimed unless independently verified; see `DECISIONS.md` D-14.

---

## 2. Authentication and session security

### 2.1 Staff/platform authentication

| Step | Control |
|---|---|
| Identifier | Email or E.164 phone; normalized and unique in `users`. Responses must not reveal whether an account exists. |
| Password | Argon2id salted hash in `identities.password_hash`; plaintext never logged or stored. |
| Login | `POST /auth/login`; rate-limited per identifier hash and IP; constant generic error on failure. |
| Session | Opaque 256-bit random token; only SHA-256 hash stored in `sessions`; cookie `HttpOnly; Secure; SameSite=Strict; Path=/`; `__Host-` prefix on production. |
| Expiry | Idle 30 minutes, absolute 12 hours; refresh cookie 7 days with rotation; reused refresh token revokes the family. |
| Revocation | Logout deletes the session row; admin can revoke all sessions for a user; password change revokes existing sessions. |
| CSRF | `SameSite=Strict`, `Origin`/`Referer` validation, and required `X-CSRF-Token` header on state-changing requests. |
| MFA | TOTP mandatory for Platform Owner and Clinic Owner/Administrator; optional for doctors; recovery codes single-use and hashed. |
| Password reset | Single-use hashed token, 15-minute expiry, per-identifier cooldown,强制 revoke sessions on use. |
| Email/phone verification | Required before doctor/owner activation; OTP codes hashed, 5-minute expiry, 5 attempts max. |

### 2.2 Patient portal authentication

- `POST /portal/auth/otp/request` accepts registered phone or email only; response is identical for known/unknown identifiers.
- `POST /portal/auth/otp/verify` exchanges a 6-digit code for the same opaque session model with `scope='patient_portal'`.
- OTP is bound to `purpose='portal_login'`, hashed, single-use, and rate-limited per identifier hash and IP.
- A portal session contains no patient ID chosen by the client. Authorized patients are resolved from `patient_portal_access` after the session is authenticated.
- Account switching is a server-authorized selection among records in `patient_portal_access`; it is not `switchPortalAccount(patientId)` in localStorage.
- Session renew requires an active server session; the UI countdown is informational only.
- Patient cannot reach staff routes even if they guess a hash route; API returns 403 and frontend redirects.

### 2.3 Platform-owner provisioning

- No public registration route can create `platform_admins`.
- Initial owner is created by an operator-run CLI with a break-glass procedure, exactly one bootstrap owner, `grant_reason`, and an immutable `platform_audit_logs` entry.
- Subsequent owners are granted only by an existing active owner with MFA re-authentication.
- Owner account suspension/revocation is audited and immediately invalidates sessions.
- Production owner credentials are never used in development or staging; secrets are rotated after any exposure.

---

## 3. Authorization model

### 3.1 Layers

1. **Route guard (UX only):** hides/locks pages based on `/auth/me/permissions`.
2. **API middleware (enforcement):** every route declares a required scope (`platform` or `tenant`) and permission code.
3. **Service layer (object-level):** verifies doctor/patient/branch ownership before read/write.
4. **Database (last line):** RLS and composite FKs prevent cross-tenant rows.

A denial at any layer fails closed with a generic 403; no layer may be skipped because "the UI already checked."

### 3.2 Permission matrix

Role bundles are defaults. `user_permission_overrides` may refine tenant permissions but are audited and deny wins. Platform and tenant permissions are never mixed in one role.

| Role | Scope | Allowed | Explicitly denied / notes |
|---|---|---|---|
| Platform Owner / Super Admin | Platform | `platform.*` (tenants, plans, subscriptions, payments, support, admins, audit), time-limited tenant impersonation with reason/approval | No routine access to clinical data; impersonation sets normal tenant context, is logged, expires, and cannot use `BYPASSRLS`. |
| Clinic Owner / Administrator | Tenant | `tenant.settings.manage`, `tenant.staff.manage`, `tenant.doctors.manage`, `tenant.patients.*`, `tenant.appointments.manage`, `tenant.billing.view`, `tenant.reports.view`, `tenant.portal.manage` | No `platform.*`; cannot sign clinical notes unless separately licensed/granted as doctor. |
| Doctor | Tenant | `tenant.patients.read` (assigned/current encounter), `tenant.appointments.read/update` (own), `tenant.encounters.create/sign` (own), `tenant.diagnoses.manage`, `tenant.prescriptions.create/sign`, `tenant.labs.order/read` | No staff management, settings, subscription, or other doctors' notes. |
| Receptionist | Tenant | `tenant.patients.create/update` (demographics/contact), `tenant.appointments.manage`, `tenant.queue.manage` | No encounter notes, diagnoses, prescriptions, lab results, or billing configuration. |
| Nurse (optional phase) | Tenant | `tenant.patients.read`, `tenant.vitals.record`, `tenant.appointments.update` (waiting/room), `tenant.encounters.support` | No prescribing, diagnosis signing, or plan/billing management unless explicitly granted. |
| Accountant (optional phase) | Tenant | `tenant.billing.view/manage`, `tenant.invoices.*`, `tenant.payments.view`, `tenant.reports.financial` | Minimum patient fields only; no clinical notes, prescriptions, or lab values. |
| Patient | Patient portal | `portal.self.read`, `portal.instructions.read`, `portal.prescriptions.read`, `portal.labs.read`, `portal.messages.send`, `portal.billing.read` (if enabled) | Only records in `patient_portal_access`; no staff endpoints and no other patient's data. |

### 3.3 Object-level rules

- Doctor appointment access requires `appointment.doctor_id = doctor.id` or an explicit clinic-assignment override recorded in DB.
- Receptionist patient edits are limited to demographic columns; clinical columns are rejected by schema validation at the API.
- Portal prescription/lab visibility requires `patient_portal_access.status='active'` and verified/signed source records.
- Owner support access requires an `impersonation_session` with expiry, reason, and audit entry; no silent role switching.

---

## 4. Tenant isolation controls

### 4.1 Enforcement chain

1. Session cookie → `user_id` and `scope`.
2. Active membership lookup → allowed `tenant_id` list.
3. Optional `X-Tenant-Id` header is only a selection hint; if absent, use the single active tenant or return 409 for ambiguity.
4. `tenant_app_role` transaction sets `app.current_tenant_id` with `set_config(..., true)`.
5. RLS filters every tenant table; repositories still add explicit `tenant_id` predicates.
6. Composite FKs block cross-tenant references.
7. Audit middleware records `tenantId`, `userId`, `requestId`, route, and action.

### 4.2 Required isolation tests

| Test | Expected result |
|---|---|
| User with membership in Tenant A sends `X-Tenant-Id: B` | 403; no rows returned. |
| Repository query "forgets" `WHERE tenant_id` | RLS still returns only current tenant rows. |
| Attempt to create appointment with patient UUID from Tenant B | 400/403 via composite FK and service check. |
| Doctor from Tenant A guesses appointment UUID from Tenant B | 404 (not 403) to avoid existence disclosure. |
| Revoked membership used on next request | 403; session still valid but tenant context denied. |
| Platform owner lists tenant patients without impersonation | 403; no clinical endpoint access. |
| Impersonation after expiry | 403; audit entry shows expired session. |
| Concurrent requests with different tenant headers on one session | Each transaction sets its own verified context; no bleed. |

These tests are non-negotiable CI gates in Phases 3 and 10.

---

## 5. Threat model and mitigations

| ID | Threat | Impact | Mitigation | Verification test |
|---|---|---|---|---|
| T-01 | Cross-tenant data leakage via forged header or wrong repository query | Critical PHI breach | Server resolves tenant from session membership; RLS + composite FKs; `X-Tenant-Id` is hint only | Isolation suite §4.2; repository test with predicate removed |
| T-02 | Unauthorized medical record access by another staff member | Critical privacy breach | Patient-level service checks, role permissions, `access_logs`, doctor-assignment checks | API denials for doctor/receptionist/patient roles; access-log assertion |
| T-03 | Privilege escalation via role/permission tampering | Full tenant or platform compromise | Server-side permission catalog; system roles immutable; overrides audited; no role from client payload | Unit permission matrix; API mutation with forged body role field |
| T-04 | Forged Platform Owner account | Platform-wide compromise | CLI bootstrap only; no public owner registration; MFA; immutable platform audit; session revocation | Attempt owner signup via API returns 404/403; audit row asserted |
| T-05 | Client-side authorization bypass | PHI access through direct API call | Every endpoint declares required permission; frontend guards UX-only | Contract tests call every endpoint with low-privilege session |
| T-06 | Insecure patient portal session / client-controlled OTP | Any patient record readable | Real OTP hashed/expiring; opaque server session; `patient_portal_access`; no URL patient ID | Portal E2E with tampered localStorage and URL params |
| T-07 | IDOR on appointment/prescription/result IDs | Cross-tenant or cross-patient disclosure | UUIDv7 IDs plus object-level ownership checks; RLS; 404 for foreign objects | Guess/generated ID tests with tenant A vs B sessions |
| T-08 | SQL injection via search/filter fields | Data exfiltration/corruption | Drizzle parameterized queries; Zod validation; no string-concatenated SQL | Static scan + integration tests with SQL payloads |
| T-09 | Stored/reflected XSS in notes, patient names, messages | Session theft, UI compromise | React escaping; CSP; sanitize allowed rich text; encode file names; no raw HTML | XSS payload E2E; CSP header check; axe scan |
| T-10 | CSRF on state-changing endpoints | Unauthorized mutations | `SameSite=Strict`, Origin/Referer validation, required `X-CSRF-Token` header | Cross-origin form POST test returns 403 |
| T-11 | Brute force / credential stuffing | Account takeover | Per-identifier/IP rate limits, exponential backoff, lockout, generic errors, MFA for privileged roles | k6/auth-abuse script asserts throttling |
| T-12 | Session theft via XSS or token leakage | Account impersonation | HttpOnly/Secure cookies, no token in JS storage, token hash in DB, rotation, device revocation | Verify no token in localStorage; rotate/revoke tests |
| T-13 | Malicious upload (malware, wrong MIME, oversized file) | Worker/device compromise, storage abuse | Presigned PUT limits, MIME allowlist, checksum, ClamAV scan before link activation, private bucket | Upload EICAR test file and oversized/wrong-type files |
| T-14 | Payment webhook abuse/replay | False paid state/revenue fraud | Signature verification, timestamp tolerance, event ID idempotency, amount/invoice consistency check | Replay same event twice; invalid signature test |
| T-15 | Sensitive PHI/token exposure in logs/error trackers | Compliance/privacy incident | Redaction allowlist; log `requestId` not payloads; Sentry beforeSend scrubbing; no URL PHI | Log scan for names/MRNs/tokens in test fixtures |
| T-16 | Secrets committed to source or CI logs | Cloud/database compromise | No `.env` in git; Secrets Manager; pre-commit secret scan; CI mask; rotation runbook | TruffleHog/Gitleaks gate; history scan |
| T-17 | False compliance, signature, or allergy-safety claims | Clinical harm, legal liability | Remove claims; require DB-backed verification records; legal review before any external claim | UI assertion tests for removed strings; contraindication-check test |
| T-18 | Insider abuse / bulk PHI export | Mass privacy breach | Minimum-necessary access, export permission, rate limits, anomaly alerts, append-only audit | Simulate unusual export volume and assert alert |
| T-19 | Availability attack / queue flooding | Service outage | Rate limits, request size limits, worker concurrency caps, DB connection pooling, health checks | Load test with k6; queue saturation alert test |
| T-20 | Insecure backup/DR handling | Data loss or exposure | Encrypted PITR/snapshots, restricted IAM, restore drills, retention policy | Quarterly restore drill evidence; IAM policy review |

All Critical/High items are launch blockers under D-18.

---

## 6. Medical data safety and integrity rules

### 6.1 Creation and update

- Patients are created only from verified registration or an approved migration/import job with source provenance. No demo records are imported.
- Demographic edits by reception are schema-limited; clinical field edits require clinical roles.
- Every change records `created_by/updated_by`, `reason` where applicable, and an `audit_logs` row with before/after JSON.
- Duplicate identity candidates (same national ID hash or close name/DOB) enter a review queue; they are never auto-merged.

### 6.2 History and immutability

- Encounter notes, verified lab results, and signed prescriptions cannot be updated or deleted by the application role.
- Corrections append a new version and link via `superseded_by_id` / `amends_prescription_id`.
- "Current" views filter to latest non-superseded rows with explicit effective-time ordering.

### 6.3 Consultation, diagnosis, prescription, allergy

- A diagnosis requires an encounter, code system, recorded_by, and recorded_at.
- A prescription requires a signed encounter and prescriber; items reference tenant medication catalog entries.
- A prescription may display an approved/signed label only when `signed_by` and `signed_at` exist.
- An allergy may be labeled verified only when `verified_by` and `verified_at` exist.
- Drug/allergy statements must come from `contraindication_checks`; the hardcoded "آمن تماماً" string in `src/components/patient/PrescriptionSection.tsx:120` is removed in Stage 0.

### 6.4 Access and portal authorization

- Every PHI read writes `access_logs` with endpoint, purpose, patient ID, and request ID.
- Portal reads require an active `patient_portal_access` row and server-resolved patient ID; URL params and localStorage are ignored.
- Approved physician instructions in the portal come only from signed encounter notes; no fabricated approval/signature labels.
- Patient messages are server-persisted drafts; no SMS/email/WhatsApp delivery is claimed because no delivery provider is configured. Phase 9 billing notices likewise remain pending until a real transport exists.

### 6.5 Uploads and retention

- Uploads are private, scanned, checksum-verified, and linked to a tenant/patient after scan success.
- Retention/deletion policies must be approved by legal/product owner. Default: soft-delete clinical records, retain audit logs per policy, purge unreferenced failed uploads after 30 days.
- Hard deletion of PHI requires a documented legal/erasure workflow with dual approval and an audit entry; it is not a normal CRUD button.

---

## 7. Secure development and operations

| Area | Requirement |
|---|---|
| Secrets | AWS Secrets Manager/SSM; no secrets in git, `.env` files, or CI logs; rotate after exposure; scan history. |
| Headers | HSTS, `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, CSP without unsafe-inline. |
| Password input | `autocomplete` attributes, no password in logs, generic errors, server-side length/complexity policy. |
| Error handling | Problem+JSON with `code`, `message`, `traceId`; never stack traces or SQL errors to client. |
| Dependencies | Dependabot/Renovate; CI fails on high/critical advisories; lockfile committed. |
| Code review | Security checklist for new endpoints: auth, tenant, object-level check, validation, audit, tests. |
| Data encryption | TLS 1.2+ in transit; KMS encryption for RDS, S3, backups, secrets; encrypted DB columns for national ID/TOTP. |
| Incident response | Runbook for tenant breach, owner account compromise, webhook abuse, and credential exposure; on-call owner; postmortem template. |
| Logging redaction | Allowlist log fields; PHI/token/payload redaction tested with fixtures. |

---

## 8. Verification gates (launch blockers)

1. PostgreSQL RLS isolation suite passes for every tenant-owned table.
2. Every API endpoint has an auth + permission denial test; no endpoint relies on frontend guards.
3. Portal E2E proves URL/localStorage tampering cannot expose another patient's data.
4. Owner account cannot be created via public API; impersonation is audited and expires.
5. OWASP ZAP baseline and dependency audit show no unresolved high/critical findings.
6. Secret scan passes on working tree and git history.
7. Log/error-tracker scan finds no PHI, tokens, or raw OTP codes.
8. Upload malware/idempotency tests pass for clean, infected, wrong-type, and oversized files.
9. Payment webhook signature/replay tests pass once Phase 9 is implemented.
10. Restore drill and health/metrics/alerts evidence are recorded before launch.

No gate may be waived without documented product/legal risk acceptance; tenant isolation and portal authorization gates are non-waivable.


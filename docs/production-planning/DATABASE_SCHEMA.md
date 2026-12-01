# Database Schema — Eyadaty Pro Production Platform

**Status:** Proposed normalized schema; no migrations have been created or run in Phase 1.  
**Depends on:** `ARCHITECTURE.md` decisions (PostgreSQL 16, shared schema with RLS, Drizzle ORM, UUIDv7 IDs).  
**Related:** `SECURITY_MODEL.md`, `API_SPECIFICATION.md`, `MIGRATION_PLAN.md`.

---

## 1. Conventions and invariants

### 1.1 Naming and types

- Database identifiers use `snake_case`; the REST API maps them to `camelCase`.
- Primary keys are `UUID` (UUIDv7 for time-ordered index locality), named `<entity>_id` except the tenant key which is uniformly `tenant_id`.
- All timestamps are `timestamptz` stored in UTC and rendered in the clinic's configured timezone at the API boundary.
- Money is stored as integer minor units (`amount_minor`, `currency_code` ISO-4217); no floating point for billing.
- Every table has `created_at`, `updated_at`, `created_by`, and `updated_by` unless it is an append-only log.
- Soft-deletable tables have `deleted_at TIMESTAMPTZ NULL` and a partial unique index on the natural key with `WHERE deleted_at IS NULL`.
- Clinical facts are append-only/versioned: corrections create a new row with `superseded_by_id`; approved encounters, prescriptions, and lab results are immutable.

### 1.2 Universal invariants

1. Every tenant-owned table has `tenant_id UUID NOT NULL` and is protected by PostgreSQL RLS.
2. `app.current_tenant_id` is set per transaction from a server-verified membership. The client cannot set it.
3. Platform-owned tables are queried with a separate platform DB role and are never joined into tenant queries without an explicit, audited service path.
4. Any row that references a patient also references the same `tenant_id` and has a composite foreign key `(tenant_id, patient_id)`.
5. MRN is tenant-scoped: `UNIQUE (tenant_id, mrn)` among active records. Internal identity is `patient_id`; URLs never carry patient identity.
6. Status fields are enums implemented as `CHECK` constraints or lookup tables, never free text.
7. No current prototype demo value may be imported as real patient data.

---

## 2. Ownership summary

| Table group | Owner | RLS | Notes |
|---|---|---|---|
| `platform_admins`, `subscription_plans`, `plan_entitlements`, `tenants`, `tenant_subscriptions`, `platform_audit_logs`, `support_tickets` | Platform | Platform-role access; no tenant RLS needed | Platform-wide SaaS operations |
| `billing_invoices`, `payment_attempts`, `payment_webhook_events`, `billing_refunds`, `billing_notification_outbox` | Shared billing | RLS + FORCE RLS with composite tenant FKs | Provider-neutral billing ledger (Phase 9 `0011`) |
| `users`, `identities`, `roles`, `permissions`, `role_permissions` | Global shared | No; accessed only through scoped services | Identity and permission definitions |
| `branches`, `tenant_memberships`, `user_permission_overrides`, `clinic_settings`, `doctors`, `specialties`, `doctor_specialties`, `departments`, `staff` | Tenant | Yes | Tenant configuration and people |
| `patients`, `patient_identifiers`, `patient_contacts`, `patient_portal_access`, `encounters`, `encounter_notes`, `diagnoses`, `allergies`, `medications`, `prescriptions`, `prescription_items`, `lab_orders`, `lab_results`, `appointments`, `appointment_status_events`, `patient_documents` | Tenant + patient | Yes, plus patient-level service check | PHI; additional access logging |
| `file_objects` | Tenant | Yes | Metadata only; bytes live in private S3 |
| `audit_logs`, `access_logs`, `notifications`, `notification_preferences` | Tenant or platform | Audit logs append-only | See retention policy |

---

## 3. Platform and identity tables

### 3.1 `users`
Global human identity. One row per person, not per tenant role.

| Column | Type | Constraint / note |
|---|---|---|
| `user_id` | UUID PK | UUIDv7 |
| `primary_email` | CITEXT NULL | Globally unique when not null |
| `primary_phone_e164` | VARCHAR(20) NULL | Globally unique when not null |
| `full_name` | TEXT NOT NULL | Display name |
| `preferred_locale` | VARCHAR(10) NOT NULL DEFAULT 'ar' | `ar` base |
| `status` | VARCHAR(20) NOT NULL | `active`, `suspended`, `locked` |
| `email_verified_at`, `phone_verified_at` | TIMESTAMPTZ NULL | Verification facts |
| `mfa_enabled_at` | TIMESTAMPTZ NULL | TOTP activation time |
| `created_at`, `updated_at` | TIMESTAMPTZ NOT NULL | Audit timestamps |

### 3.2 `identities`
Authentication credentials and provider links.

| Column | Type | Constraint / note |
|---|---|---|
| `identity_id` | UUID PK | |
| `user_id` | UUID FK → `users` | |
| `provider` | VARCHAR(20) NOT NULL | `password`, `otp`, `external` (future) |
| `provider_key` | TEXT NULL | Email/phone hash or normalized identifier |
| `password_hash` | TEXT NULL | Argon2id; only for `password` |
| `password_changed_at` | TIMESTAMPTZ NULL | |
| `failed_attempts`, `locked_until` | INT, TIMESTAMPTZ | Brute-force control |
| `created_at`, `updated_at` | TIMESTAMPTZ | |

### 3.3 `platform_admins`
Platform-level identities. **Never created by public registration.**

| Column | Type | Constraint / note |
|---|---|---|
| `platform_admin_id` | UUID PK | |
| `user_id` | UUID FK → `users` UNIQUE | One admin record per user |
| `status` | VARCHAR(20) NOT NULL | `active`, `suspended` |
| `grant_reason` | TEXT NOT NULL | Provisioning justification |
| `granted_by_admin_id` | UUID FK → `platform_admins` NULL | Bootstrap row may be null; audit required |
| `mfa_required` | BOOLEAN NOT NULL DEFAULT true | Enforced at auth |
| `created_at`, `updated_at` | TIMESTAMPTZ | |

Bootstrap is performed by an operator-run CLI against the database with a break-glass procedure, exactly one initial owner, no HTTP registration route, and an immutable `platform_audit_logs` entry.

### 3.4 `roles`, `permissions`, `role_permissions`, `user_permission_overrides`

- `roles(role_id, scope, name, description, is_system)` where `scope` is `platform` or `tenant`, and system roles cannot be deleted.
- `permissions(permission_id, code, scope, description)` with codes such as `platform.plans.manage`, `tenant.patients.read`, `tenant.prescriptions.approve`.
- `role_permissions(role_id, permission_id)` PK composite.
- `user_permission_overrides(tenant_id, user_id, permission_id, effect)` with `effect` = `grant` or `deny`; tenant-scoped and RLS-protected. Deny overrides win. All overrides are audited.

### 3.5 `sessions` and `otp_codes`

| Table | Key fields | Notes |
|---|---|---|
| `sessions` | `session_id`, `user_id`, `token_hash` UNIQUE, `scope`, `created_at`, `last_seen_at`, `expires_at`, `absolute_expires_at`, `revoked_at`, `user_agent`, `ip_hash` | Opaque token; only SHA-256 hash stored. `scope` = `staff`, `patient_portal`, `platform`. |
| `otp_codes` | `otp_id`, `provider_key_hash`, `code_hash`, `purpose`, `attempts`, `expires_at`, `consumed_at` | 6-digit code, hashed, max 5 attempts, 5-minute expiry. |
| `mfa_totp` | `user_id`, `secret_encrypted`, `enabled_at`, `last_used_step` | TOTP secret encrypted with KMS-managed key. |
| `recovery_codes` | `code_id`, `user_id`, `code_hash`, `used_at` | Single-use. |

---

## 4. Tenancy and subscription tables

### 4.1 `tenants`
The billing and isolation boundary. A tenant may be a doctor practice, clinic, or medical organization.

| Column | Type | Constraint / note |
|---|---|---|
| `tenant_id` | UUID PK | UUIDv7; immutable |
| `display_name` | TEXT NOT NULL | Clinic/organization name |
| `slug` | CITEXT UNIQUE NOT NULL | Used for friendly URLs only, never auth |
| `default_timezone` | VARCHAR(64) NOT NULL DEFAULT 'Asia/Riyadh' | Configurable |
| `default_currency` | CHAR(3) NOT NULL DEFAULT 'SAR' | |
| `status` | VARCHAR(20) NOT NULL | `trial`, `active`, `grace`, `suspended`, `expired`, `closed` |
| `country_code` | CHAR(2) | Data residency reporting |
| `created_at`, `updated_at`, `deleted_at` | TIMESTAMPTZ | Soft close supported |

### 4.2 `branches`

- `branch_id`, `tenant_id`, `name`, `address`, `phone`, `is_main BOOLEAN`, `status`, timestamps.
- Unique `(tenant_id, name)` where `deleted_at IS NULL`.
- Tenant RLS applies.

### 4.3 `tenant_memberships`

| Column | Type | Constraint / note |
|---|---|---|
| `membership_id` | UUID PK | |
| `tenant_id` | UUID FK → `tenants` | RLS protected |
| `user_id` | UUID FK → `users` | |
| `role_id` | UUID FK → `roles` (`scope='tenant'`) | |
| `branch_id` | UUID FK → `branches` NULL | Null = all branches |
| `status` | VARCHAR(20) | `invited`, `active`, `suspended` |
| `invited_by`, `accepted_at`, `revoked_at` | UUID/TIMESTAMPTZ | Lifecycle |
| Unique | `(tenant_id, user_id)` where active | Prevent duplicate active membership |

A user may hold multiple memberships across tenants, but each request resolves exactly one active membership as tenant context.

### 4.4 `subscription_plans`, `plan_entitlements`

- `subscription_plans(plan_id, code UNIQUE, name, billing_interval, price_minor, currency_code, trial_days, grace_days, is_active, created_at, updated_at)`.
- `billing_interval` = `monthly` or `annual`.
- `plan_entitlements(plan_id, entitlement_code, limit_value, is_unlimited)` for `doctors`, `branches`, `staff`, `storage_gb`, `appointments_per_month`, `patient_portal`.

### 4.5 `tenant_subscriptions`

Implemented table name is `tenant_subscriptions` (the original planning name `subscriptions` was reserved). It stores `subscription_id`, `tenant_id`, `plan_id`, `status`, `starts_at`, `expires_at`, `reason`, `created_at`, `updated_at`. Status values are `trial`, `active`, `grace`, `cancelled`, `expired`, `suspended`; `cancelled` is terminal and spelled with one “l”. `effectiveSubscriptionStatus()` treats an overdue stored `trial`/`active`/`grace` row as `expired` for reads. `0011` adds `UNIQUE (tenant_id, subscription_id)` to support tenant-scoped billing foreign keys.

### 4.6 `billing_invoices`, `payment_attempts`, `payment_webhook_events`, `billing_refunds`, `billing_notification_outbox`

- `billing_invoices` snapshots plan name, amount, currency and period; `UNIQUE (subscription_id, period_start, period_end)` prevents duplicate cycle invoices. Status: `draft`, `open`, `paid`, `failed`, `cancelled`, `refunded`, `partially_refunded`.
- `payment_attempts` records provider-neutral attempt state and failure codes; no card number, expiry or CVV column exists.
- `payment_webhook_events` records `(provider_code, provider_event_id)` unique, SHA-256 `payload_digest`, status, reason and timestamps. Raw provider payloads are never stored.
- `billing_refunds` records succeeded refunds with amount and reason; a trigger rejects deletion and refunds above `invoice.amount - refunded`.
- `billing_notification_outbox` records deterministic `dedupe_key` rows; the job leaves them pending and reports `unavailable: true` until a real delivery transport exists.
- Revenue is reported server-side from paid invoices minus succeeded refunds, never from client state.

### 4.7 `platform_audit_logs`, `support_tickets`

- `platform_audit_logs(audit_id, admin_id, action, target_type, target_id, reason, before_json, after_json, ip_hash, created_at)` append-only.
- `support_tickets(ticket_id, tenant_id, subject, status, opened_by, assigned_admin_id, created_at, closed_at)` for owner support workflows.

---

## 5. Tenant clinical directory tables

### 5.1 `departments`, `specialties`, `doctors`, `doctor_specialties`, `staff`

- `departments(department_id, tenant_id, name, branch_id, head_doctor_id NULL, status, timestamps)` unique `(tenant_id, branch_id, name)`.
- `specialties(specialty_id, tenant_id, code, name, timestamps)` unique `(tenant_id, code)`.
- `doctors(doctor_id, tenant_id, user_id NULL, branch_id NULL, department_id NULL, license_number, display_name, bio, status, timestamps)`. Unique `(tenant_id, license_number)` where not null. `user_id` links login identity when the doctor has one.
- `doctor_specialties(doctor_id, specialty_id, is_primary)` composite PK.
- `staff(staff_id, tenant_id, user_id, branch_id, department_id, job_title, status, timestamps)` unique `(tenant_id, user_id)` active.

### 5.2 `clinic_settings`

One row per tenant (or per branch when `branch_id` is set): working hours, slot duration, booking window, cancellation policy, reminder offsets, lab/prescription templates, timezone overrides, feature flags. Sensitive integration secrets are not stored here; they live in Secrets Manager.

---

## 6. Patients and medical record tables

### 6.1 `patients`

The single authoritative patient identity per tenant. All clinical tables reference `patient_id`, never a name string or URL parameter.

| Column | Type | Constraint / note |
|---|---|---|
| `patient_id` | UUID PK | Internal identity; UUIDv7 |
| `tenant_id` | UUID FK → `tenants` NOT NULL | RLS key |
| `mrn` | VARCHAR(32) NOT NULL | Immutable human-facing MRN |
| `full_name` | TEXT NOT NULL | Canonical display name |
| `date_of_birth` | DATE NULL | Structured date, not text |
| `gender_code` | VARCHAR(20) NULL | `male`, `female`, `other`, `unknown` |
| `blood_type_code` | VARCHAR(5) NULL | `A+`, `O-`, etc.; null if not verified |
| `national_id_hash` | BYTEA NULL | Deterministic hash for duplicate detection |
| `national_id_encrypted` | BYTEA NULL | Encrypted at rest with KMS key |
| `status` | VARCHAR(20) NOT NULL | `active`, `inactive`, `deceased`, `merged` |
| `merged_into_patient_id` | UUID FK → `patients` NULL | Identity reconciliation only; audited |
| `primary_physician_id` | UUID FK → `doctors` NULL | Tenant-scoped |
| `registered_at` | TIMESTAMPTZ NOT NULL | |
| `created_at`, `updated_at`, `created_by`, `updated_by` | TIMESTAMPTZ/UUID | |
| `deleted_at` | TIMESTAMPTZ NULL | Soft delete; never hard delete clinical history |

Constraints:

- `UNIQUE (tenant_id, mrn) WHERE deleted_at IS NULL`.
- `UNIQUE (tenant_id, national_id_hash) WHERE national_id_hash IS NOT NULL AND deleted_at IS NULL`.
- Composite FK from clinical tables: `(tenant_id, patient_id) → patients(tenant_id, patient_id)`; requires matching unique index.

### 6.2 `patient_identifiers`, `patient_contacts`, `patient_portal_access`

- `patient_identifiers(identifier_id, tenant_id, patient_id, identifier_type, value_hash, value_encrypted, issuer, verified_at, timestamps)` unique `(tenant_id, identifier_type, value_hash)` active.
- `patient_contacts(contact_id, tenant_id, patient_id, kind, value_e164_or_email, is_primary, verified_at, timestamps)`.
- `patient_portal_access(access_id, tenant_id, patient_id, user_id, relationship_code, scope_json, status, granted_at, expires_at, verified_by_staff_id, revoked_at)`. `relationship_code` = `self`, `guardian`, `authorized_representative`. This table is the **only** server-side source for which patient records a portal session may read.

### 6.3 `encounters` and `encounter_notes`

`encounters` columns: `encounter_id`, `tenant_id`, `patient_id`, `appointment_id NULL`, `branch_id`, `department_id`, `doctor_id`, `encounter_type`, `reason`, `status` (`draft`, `in_progress`, `signed`, `amended`), `started_at`, `ended_at`, `signed_by`, `signed_at`, `amended_by`, timestamps.

`encounter_notes` columns: `note_id`, `tenant_id`, `encounter_id`, `note_type`, `template_code`, `body`, `authored_by`, `authored_at`, `signed_at`, `superseded_by_id NULL`.

Rule: after `signed_at`, UPDATE/DELETE on encounter note rows is denied to the application role. Corrections insert a new note with `superseded_by_id` and an audit entry.

### 6.4 `diagnoses`, `allergies`, `medications`

- `diagnoses(diagnosis_id, tenant_id, patient_id, encounter_id, code_system, code, description, clinical_status, certainty_code, onset_date, recorded_by, recorded_at, superseded_by_id)`.
- `allergies(allergy_id, tenant_id, patient_id, substance, reaction, severity_code, critical_flag, verified_by, verified_at, recorded_by, recorded_at, superseded_by_id)`. A current allergy must have `verified_by` and `verified_at` before the UI may label it "معتمدة".
- `medications(medication_id, tenant_id, code_system, code, name, form, strength, manufacturer, status)`. Shared global catalog may be added later via a nullable `global_medication_id`; tenant copy remains authoritative.

### 6.5 `prescriptions`, `prescription_items`, `contraindication_checks`

- `prescriptions(prescription_id, tenant_id, patient_id, encounter_id, prescriber_id, status, prescribed_at, signed_by, signed_at, expires_at, notes, amends_prescription_id NULL, timestamps)`. Statuses: `draft`, `active`, `completed`, `discontinued`, `void`.
- `prescription_items(item_id, tenant_id, prescription_id, medication_id, dose, frequency_code, route_code, duration_days, quantity, refills_allowed, instructions, substitution_allowed)`.
- `contraindication_checks(check_id, tenant_id, patient_id, prescription_id, checked_by, checked_at, source_system, result_code, details_json)` where `result_code` = `clear`, `conflict`, `unknown`.

**Truthfulness rule:** a UI may display "تم فحص التعارضات" only when a `contraindication_checks` row exists with `result_code='clear'`. It must never display a hardcoded "آمن تماماً" claim. A conflict blocks signing until reviewed and documented.

### 6.6 `lab_orders`, `lab_results`

- `lab_orders(lab_order_id, tenant_id, patient_id, encounter_id, ordered_by, ordered_at, status, priority_code, notes, timestamps)`.
- `lab_results(result_id, tenant_id, lab_order_id, test_code, test_name, value_text, unit, reference_range, abnormal_flag, resulted_by, resulted_at, verified_by, verified_at, status, superseded_by_id)`.

Lab results are immutable after `verified_at`; corrections append a new version. Portal visibility requires both tenant membership/patient access and a verified result.

---

## 7. Appointment and queue tables

### 7.1 `appointments`

| Column | Type | Constraint / note |
|---|---|---|
| `appointment_id` | UUID PK | |
| `tenant_id` | UUID FK → `tenants` NOT NULL | RLS key |
| `patient_id` | UUID FK → `patients` NOT NULL | Composite tenant FK |
| `doctor_id` | UUID FK → `doctors` NOT NULL | Composite tenant FK |
| `branch_id` | UUID FK → `branches` NULL | |
| `department_id` | UUID FK → `departments` NULL | |
| `start_at`, `end_at` | TIMESTAMPTZ NOT NULL | `end_at > start_at` CHECK |
| `duration_minutes` | INT NOT NULL | Derived or explicit |
| `status` | VARCHAR(24) NOT NULL | `scheduled`, `waiting`, `in_examination`, `completed`, `cancelled`, `no_show` |
| `queue_number` | VARCHAR(16) NULL | Per tenant/branch/date sequence |
| `room` | VARCHAR(32) NULL | |
| `reason` | TEXT NULL | |
| `booked_by`, `checked_in_at`, `started_at`, `completed_at`, `cancelled_at` | UUID/TIMESTAMPTZ | Workflow timestamps |
| `cancellation_reason` | TEXT NULL | Required when status `cancelled` |
| `version` | INT NOT NULL DEFAULT 1 | Optimistic concurrency |

Statuses map directly to the existing doctor dashboard workflow: `waiting` = بالانتظار, `in_examination` = قيد الكشف, `completed` = المكتملة. Counts are derived with `GROUP BY status`; no hardcoded numbers.

Constraints:

- Partial unique index on `(tenant_id, doctor_id, start_at)` for statuses not in (`cancelled`, `no_show`) to prevent double-booking.
- Unique queue sequence per `(tenant_id, branch_id, doctor_id, local_date)`.

### 7.2 `appointment_status_events`

`appointment_status_events(event_id, tenant_id, appointment_id, from_status, to_status, actor_id, reason, request_id, created_at)` is append-only and powers queue audit/history.

---

## 8. Files, notifications, and audit tables

### 8.1 `file_objects` and `patient_documents`

- `file_objects(file_id, tenant_id, storage_bucket, storage_key UNIQUE, mime_type, size_bytes, checksum_sha256, scan_status, upload_status, uploaded_by, created_at)`. `scan_status` = `pending`, `clean`, `infected`, `failed`.
- `patient_documents(document_id, tenant_id, patient_id, file_id, category_code, title, document_date, is_confidential, uploaded_by, timestamps)`.
- Bytes live only in private S3-compatible storage. The DB stores metadata; URLs are presigned and short-lived.

### 8.2 `notifications`, `notification_preferences`

- `notifications(notification_id, tenant_id NULL, user_id, channel, event_code, template_code, payload_json, status, scheduled_at, sent_at, attempts, last_error, created_at)`.
- `notification_preferences(preference_id, tenant_id NULL, user_id, channel, event_code, enabled, timestamps)`.
- PHI in notification payloads is minimized: appointment reminders use patient display name and time only; no diagnosis or result values in SMS/email bodies.

### 8.3 `audit_logs` and `access_logs`

- `audit_logs(audit_id, tenant_id NULL, user_id, action, entity_type, entity_id, patient_id NULL, before_json, after_json, reason, request_id, ip_hash, user_agent_hash, created_at)`.
- `access_logs(access_id, tenant_id, user_id, patient_id, endpoint, purpose_code, request_id, created_at)` for every PHI read.
- Both are append-only. The application DB role receives `INSERT` only; no `UPDATE`/`DELETE`. Retention/archive jobs run with a separate privileged role and are themselves audited.

---

## 9. RLS and index strategy

### 9.1 RLS policy pattern

```sql
ALTER TABLE patients ENABLE ROW LEVEL SECURITY;
ALTER TABLE patients FORCE ROW LEVEL SECURITY;

CREATE POLICY tenant_patients_isolation ON patients
  FOR ALL
  TO tenant_app_role
  USING (tenant_id = current_setting('app.current_tenant_id')::uuid)
  WITH CHECK (tenant_id = current_setting('app.current_tenant_id')::uuid);
```

Every tenant-owned table gets an equivalent policy. Platform tables are granted only to `platform_app_role`. Impersonation sets a normal tenant context and never uses `BYPASSRLS`.

### 9.2 Composite foreign keys

For patient-linked tables, add:

```sql
ALTER TABLE appointments
  ADD CONSTRAINT appointments_patient_fk
  FOREIGN KEY (tenant_id, patient_id)
  REFERENCES patients (tenant_id, patient_id);
```

This prevents a doctor in tenant A from attaching an appointment to a patient UUID from tenant B even if RLS were misconfigured.

### 9.3 Recommended indexes

| Table | Index | Purpose |
|---|---|---|
| `patients` | `(tenant_id, mrn)` UNIQUE, `(tenant_id, national_id_hash)` partial, `(tenant_id, full_name)` GIN trigram, `(tenant_id, created_at DESC)` | Identity lookup, duplicate detection, search, list |
| `appointments` | `(tenant_id, start_at DESC)`, `(tenant_id, doctor_id, status, start_at)`, `(tenant_id, branch_id, queue_number)`, partial active-slot unique | Doctor queue, calendar, double-booking |
| `encounters` | `(tenant_id, patient_id, started_at DESC)`, `(tenant_id, doctor_id, started_at DESC)` | Patient timeline, doctor workload |
| `prescriptions` | `(tenant_id, patient_id, prescribed_at DESC)`, `(tenant_id, status)` | Portal and pharmacy lists |
| `lab_results` | `(tenant_id, lab_order_id)`, `(tenant_id, patient_id, resulted_at DESC)` | Result lookup |
| `billing_invoices` | `(tenant_id, status, issued_at DESC)`, `(subscription_id, period_start, period_end)` UNIQUE | Invoice lookup and duplicate-cycle prevention |
| `payment_webhook_events` | `(provider_code, provider_event_id)` UNIQUE | Webhook idempotency |
| `billing_notification_outbox` | `(status, dedupe_key)` | Pending notice scan |
| `audit_logs` | `(tenant_id, created_at DESC)`, `(tenant_id, patient_id, created_at DESC)` | Investigations |
| `access_logs` | `(tenant_id, patient_id, created_at DESC)` | PHI access review |
| `tenant_memberships` | `(user_id, status)`, `(tenant_id, role_id)` | Tenant resolution |

Use `EXPLAIN ANALYZE` on the top 20 queries in Phase 2; add or remove indexes only with measured evidence.

---

## 10. ER diagram

### 10.1 Platform, identity, and tenancy

```mermaid
erDiagram
  USERS ||--o{ IDENTITIES : has
  USERS ||--o{ PLATFORM_ADMINS : "may be"
  USERS ||--o{ SESSIONS : owns
  USERS ||--o{ TENANT_MEMBERSHIPS : joins
  TENANTS ||--o{ BRANCHES : has
  TENANTS ||--o{ TENANT_MEMBERSHIPS : grants
  ROLES ||--o{ TENANT_MEMBERSHIPS : assigned
  ROLES ||--o{ ROLE_PERMISSIONS : includes
  PERMISSIONS ||--o{ ROLE_PERMISSIONS : "included in"
  TENANTS ||--o{ USER_PERMISSION_OVERRIDES : refines
  TENANTS ||--o{ CLINIC_SETTINGS : configures
  TENANTS ||--o{ SUBSCRIPTIONS : has
  SUBSCRIPTION_PLANS ||--o{ SUBSCRIPTIONS : "used by"
  SUBSCRIPTION_PLANS ||--o{ PLAN_ENTITLEMENTS : defines
  SUBSCRIPTIONS ||--o{ INVOICES : generates
  INVOICES ||--o{ PAYMENTS : settled_by
  PLATFORM_ADMINS ||--o{ PLATFORM_AUDIT_LOGS : performs

  USERS {
    UUID user_id PK
    CITEXT primary_email
    VARCHAR primary_phone_e164
    TEXT full_name
    VARCHAR status
  }
  TENANTS {
    UUID tenant_id PK
    TEXT display_name
    CITEXT slug
    VARCHAR status
    CHAR default_currency
  }
  TENANT_MEMBERSHIPS {
    UUID membership_id PK
    UUID tenant_id FK
    UUID user_id FK
    UUID role_id FK
    UUID branch_id FK
    VARCHAR status
  }
  SUBSCRIPTIONS {
    UUID subscription_id PK
    UUID tenant_id FK
    UUID plan_id FK
    VARCHAR status
    TIMESTAMPTZ ends_at
  }
  PAYMENTS {
    UUID payment_id PK
    UUID invoice_id FK
    BIGINT amount_minor
    CHAR currency_code
    VARCHAR status
  }
```

### 10.2 Clinical and operational

```mermaid
erDiagram
  TENANTS ||--o{ PATIENTS : owns
  TENANTS ||--o{ DOCTORS : employs
  TENANTS ||--o{ DEPARTMENTS : has
  DOCTORS ||--o{ APPOINTMENTS : sees
  PATIENTS ||--o{ APPOINTMENTS : books
  PATIENTS ||--o{ PATIENT_PORTAL_ACCESS : grants
  USERS ||--o{ PATIENT_PORTAL_ACCESS : uses
  APPOINTMENTS ||--o{ APPOINTMENT_STATUS_EVENTS : records
  APPOINTMENTS ||--o{ ENCOUNTERS : produces
  PATIENTS ||--o{ ENCOUNTERS : has
  DOCTORS ||--o{ ENCOUNTERS : documents
  ENCOUNTERS ||--o{ ENCOUNTER_NOTES : contains
  PATIENTS ||--o{ DIAGNOSES : has
  ENCOUNTERS ||--o{ DIAGNOSES : records
  PATIENTS ||--o{ ALLERGIES : has
  ENCOUNTERS ||--o{ PRESCRIPTIONS : issues
  PATIENTS ||--o{ PRESCRIPTIONS : receives
  PRESCRIPTIONS ||--o{ PRESCRIPTION_ITEMS : contains
  MEDICATIONS ||--o{ PRESCRIPTION_ITEMS : identifies
  PRESCRIPTIONS ||--o{ CONTRAINDICATION_CHECKS : verified_by
  ENCOUNTERS ||--o{ LAB_ORDERS : orders
  LAB_ORDERS ||--o{ LAB_RESULTS : yields
  PATIENTS ||--o{ PATIENT_DOCUMENTS : has
  FILE_OBJECTS ||--o{ PATIENT_DOCUMENTS : backs
  PATIENTS ||--o{ ACCESS_LOGS : accessed_in

  PATIENTS {
    UUID patient_id PK
    UUID tenant_id FK
    VARCHAR mrn
    TEXT full_name
    DATE date_of_birth
    VARCHAR blood_type_code
    VARCHAR status
  }
  APPOINTMENTS {
    UUID appointment_id PK
    UUID tenant_id FK
    UUID patient_id FK
    UUID doctor_id FK
    TIMESTAMPTZ start_at
    VARCHAR status
    VARCHAR queue_number
  }
  ENCOUNTERS {
    UUID encounter_id PK
    UUID patient_id FK
    UUID appointment_id FK
    UUID doctor_id FK
    VARCHAR status
    TIMESTAMPTZ signed_at
  }
  PRESCRIPTIONS {
    UUID prescription_id PK
    UUID patient_id FK
    UUID encounter_id FK
    VARCHAR status
    TIMESTAMPTZ signed_at
  }
  LAB_RESULTS {
    UUID result_id PK
    UUID lab_order_id FK
    VARCHAR test_code
    VARCHAR abnormal_flag
    TIMESTAMPTZ verified_at
  }
```

---

## 11. Prototype-to-schema notes

| Current source | Problem | Target handling |
|---|---|---|
| `src/data/patients.ts` `MRN-9201` = عبدالله صالح القحطاني, O+, penicillin allergy | Conflicts with doctor/reception `9201` = طارق عبد الرحمن الهاشمي, A+ in other datasets | Do **not** import. Generate synthetic patients in staging; production patients only via verified registration/import. |
| `src/components/doctor/appointmentsData.ts` 18 appointments and separate reception 6 rows | Two incompatible appointment datasets | Merge into `appointments` with one status model; derive counts. |
| `src/data/platform.ts` localStorage `eyadaty.platform.demo.v1` | Client-controlled clinic/plan/payment state; 48 synthetic clinics and revenue 33,550 | Replace with `tenants`, `tenant_subscriptions`, `billing_invoices` APIs. No localStorage writes in production. |
| `src/data/patientPortal.ts` `eyadaty.patient.portal.session.v1` | Client-created session with `otpVerified: true` | Replace with server session + `patient_portal_access`; no patient ID from URL. |
| Hardcoded "safe" allergy statement in `src/components/patient/PrescriptionSection.tsx:120` | Clinically unsafe and false | Remove; only show results from `contraindication_checks`. |
| Hardcoded compliance/SSL text in `LoginPage.tsx` and settings panels | Unverified claims | Remove or replace with real, verified settings after legal/security review. |

All current demo records are considered synthetic and non-clinical. The seed data used for staging must be generated from a separate synthetic generator with obviously fictional identities and an always-visible demo banner.

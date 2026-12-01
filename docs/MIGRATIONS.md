# Database migrations

Migrations live in `backend/migrations/*.sql` and are applied in filename order by `backend/src/db/migrate.ts` inside a single transaction. The runner records a SHA-256 checksum per file in `schema_migrations`, refuses to start if an already-applied file changed, takes `pg_advisory_xact_lock(1_164_805_828)`, enforces a 5-minute statement timeout and rejects gaps in migration numbering. A read-only `--status` mode is available. **Never edit applied migrations `0001`–`0011`.** Phase 6 remediation is `0008_clinical_hardening.sql`; Phase 7 is `0009_phase7_records.sql`; Phase 8 is `0010_phase8_clinical_portal.sql`; Phase 9 is `0011_phase9_billing_foundation.sql`; Phase 10 hardening is forward-only in `0012_phase10_hardening.sql`; the focused security remediation is forward-only in `0013_actor_context_hardening.sql`.

## Current chain

| File | Purpose |
| --- | --- |
| `0001_foundation.sql` | Roles, `app` schema, base tables, `app.current_tenant_id()` and `app.set_updated_at()` |
| `0002_rls.sql` | RLS/least-privilege grants for base tenant tables |
| `0003_identity_access.sql` | Identity/session/MFA tables |
| `0004_platform_management.sql` | Platform plans/subscriptions/audit |
| `0005_clinic_management.sql` | Branches, departments, doctors, staff activation |
| `0006_owner_clinician.sql` | Platform-controlled owner-clinician flag |
| `0007_clinical_core.sql` | Phase 6 clinical tables, triggers, RLS and grants |
| `0008_clinical_hardening.sql` | Phase 6 remediation M-1/M-2/M-3 |
| `0009_phase7_records.sql` | Phase 7 allergies, observations, file objects, document links, permissions, RLS and guards |
| `0010_phase8_clinical_portal.sql` | Phase 8 medication catalog, contraindication checks, lab results, portal messages, permissions, RLS and guards |
| `0011_phase9_billing_foundation.sql` | Phase 9 provider-neutral invoices, attempts, webhook ledger, refunds, notification outbox, permissions, RLS and guards |
| `0012_phase10_hardening.sql` | Phase 10 composite tenant FKs for `0007` child tables and invoice-row locking for the refund cap |
| `0013_actor_context_hardening.sql` | Verified transaction admin context for platform `SECURITY DEFINER` writes |

## What 0008 changes

**M-1 — tenant-scoped primary physician**

- Drops the accidental `patients_primary_physician_id_fkey` only when that constraint name exists.
- Validates every non-null `primary_physician_id`: the doctor must exist and belong to the same tenant. Any invalid/cross-tenant row aborts the migration with an exception; no silent `NULL`-ing occurs.
- Adds `patients_primary_physician_fk` on `(tenant_id, primary_physician_id)` → `doctors(tenant_id, doctor_id)` with `ON DELETE SET NULL (primary_physician_id)`, so `tenant_id` remains NOT NULL.
- Adds partial index `patients_tenant_primary_physician_idx` on `(tenant_id, primary_physician_id) WHERE primary_physician_id IS NOT NULL`.

**M-2 — appointment deletion revoked**

- `REVOKE DELETE ON TABLE public.appointments FROM eyadaty_tenant_role;` with no change to `SELECT`, `INSERT` or `UPDATE`. No runtime query deletes appointments; status changes are `UPDATE` + append-only events.

**M-3 — explicit DELETE rejection**

- Creates `app.reject_delete()` which always raises; it never reads `NEW`.
- Replaces the combined `BEFORE UPDATE OR DELETE` triggers on signed encounters, signed prescriptions and terminal lab orders with an UPDATE-only state guard plus a dedicated `BEFORE DELETE` trigger calling `app.reject_delete()`.
- For append-only tables (`encounter_notes`, `diagnoses`, `prescription_items`, `appointment_status_events`, `lab_order_events`, `access_logs`), keeps `<table>_append_only` for `BEFORE UPDATE` and adds `<table>_reject_delete` for `BEFORE DELETE`.
- The original 0007 `BEFORE UPDATE` functions and their immutability semantics are unchanged.

Idempotency: function creation uses `CREATE OR REPLACE`, index uses `IF NOT EXISTS`, constraint drops/creates and trigger drops/creates guard by catalog name, and the `REVOKE` is idempotent. Re-running `0008` on a database where it already applied (via a fresh run of the runner that skips recorded migrations) is safe.

## What 0009 changes (Phase 7)

- New tables `allergies`, `observations`, `file_objects` and `patient_documents`, all with `ENABLE ROW LEVEL SECURITY` and `FORCE ROW LEVEL SECURITY`.
- Tenant isolation policies use `app.current_tenant_id()`; grants to `eyadaty_tenant_role` are least-privilege and append-only tables have no `UPDATE`/`DELETE` grant.
- Composite tenant foreign keys keep allergies, observations and document links tied to the same tenant and patient/encounter. Self-referencing correction links use named composite FKs `allergies_supersedes_fk` and `observations_supersedes_fk`.
- `app.allow_allergy_verification_only()` allows only the verification fields to be updated, only once, and only when `coalesce(current_setting('app.allergy_verification', true), '') = '1'`. The service sets that flag with `set_config(..., true)` inside the verification transaction; the guard is not a client-supplied setting.
- Append-only `UPDATE`/`DELETE` guards reject in-place rewriting of allergy and observation content; corrections are new rows linked with `supersedes_id`.
- New permission codes `tenant.allergies.manage`, `tenant.allergies.verify` and `tenant.vitals.record`, with doctor/nurse grants and inclusion in the platform-controlled owner-clinician capability. No global `tenant_owner` clinical grant was introduced.
- Drizzle mirror and `clinicalIntegrityTriggers` metadata were extended; the migration test compares the mirror with `pg_catalog` and exercises direct writes as the runtime role.

## What 0010 changes (Phase 8)

- New tables `medications`, `contraindication_checks`, `lab_results` and `portal_messages`, plus `prescription_items.medication_id`; all new tables use `ENABLE ROW LEVEL SECURITY` and `FORCE ROW LEVEL SECURITY` and tenant policies use `app.current_tenant_id()`.
- Least-privilege grants: catalog `SELECT`; checks/messages `SELECT, INSERT`; lab results `SELECT, INSERT, UPDATE`; no `DELETE` grant on any new table.
- Append-only `UPDATE`/`DELETE` guards on checks, results and messages. Lab-result updates are permitted only by `app.allow_lab_verification_only()` with transaction-local `app.lab_verification = '1'`, and only for the attestation columns.
- New permission codes `tenant.prescriptions.check`, `tenant.labs.record` and `tenant.labs.verify`, with doctor/nurse grants and inclusion in the platform-controlled owner-clinician capability where appropriate. No global `tenant_owner` clinical grant was introduced.
- Drizzle mirror and `clinicalIntegrityTriggers` metadata were extended; migration tests compare the mirror with `pg_catalog` and exercise direct writes as the runtime role.

## What 0011 changes (Phase 9)

- New tables `billing_invoices`, `payment_attempts`, `payment_webhook_events`, `billing_refunds` and `billing_notification_outbox`. All have `ENABLE ROW LEVEL SECURITY` and `FORCE ROW LEVEL SECURITY`; tenant policies use `app.current_tenant_id()`.
- Composite tenant foreign keys bind invoices, attempts, webhook events, refunds and notices to the same tenant. A forward-only unique key `(tenant_id, subscription_id)` on `tenant_subscriptions` supports the tenant-scoped outbox reference without editing applied migrations.
- `billing_invoices` snapshots plan price/currency/period; `(subscription_id, period_start, period_end)` is unique so repeated owner requests cannot create duplicate cycle invoices. No card, CVV, expiry or raw provider payload column exists.
- `payment_webhook_events` stores SHA-256 payload digest, provider code/event id, status and reason only. `(provider_code, provider_event_id)` is unique for idempotent processing.
- Append-only `UPDATE`/`DELETE` triggers guard invoices, attempts, webhook events and refunds; `billing_refunds_reject_delete` and a refund-limit trigger prevent deletion or refunds above the invoice total minus previous refunds.
- New permissions `platform.invoices.view` and `platform.invoices.manage`, granted to `platform_owner`; `platform_super_admin` receives view only. Existing tenant `tenant.billing.view` / `tenant.billing.manage` and `tenant.invoices.*` codes are reused rather than duplicated.
- Drizzle mirror and `billingIntegrityTriggers` metadata were extended; migration tests compare the mirror with `pg_catalog`, verify RLS/grants/triggers, scan for forbidden card columns and exercise immutability plus refund-cap enforcement.

## What 0012 changes (Phase 10)

- Replaces single-column parent FKs with composite `(tenant_id, parent_id)` FKs and `ON DELETE RESTRICT` on `appointment_status_events`, `encounter_notes`, `diagnoses`, `prescriptions`, `prescription_items`, `lab_orders` and `lab_order_events`. This closes cross-tenant relational links left by `0007`.
- Rewrites `app.enforce_billing_refund_limit()` to lock the invoice row with `SELECT ... FOR UPDATE` before summing settled refunds, so concurrent refund transactions cannot both observe the same remaining balance.
- Updates the Drizzle schema mirrors for the new composite FKs. Earlier migration files are not edited.

## What 0013 changes (focused security remediation)

- Adds `app.current_admin_id()`, which reads only the transaction-local `app.current_admin_id` GUC set by the verified platform session.
- Rewrites `app.platform_create_tenant_base`, `app.platform_provision_owner_membership` and `app.platform_set_user_status` so the supplied admin id must equal that GUC **and** reference an active `platform_admins` row. Mismatch, missing context and inactive admins raise `insufficient_privilege`.
- `platform_provision_owner_membership` also rejects an inactive inviter rather than only a missing row.
- Existing grants and function signatures are unchanged; no request body can supply the trusted admin id. Earlier migration files are not edited.

## Migration role requirement

The validation query uses `SET LOCAL row_security = off` so `FORCE ROW LEVEL SECURITY` cannot hide existing rows from the check. The migration role must therefore be a superuser or have `BYPASSRLS`; otherwise PostgreSQL raises "query would be subject to row-level security" and the migration fails loudly instead of silently validating an empty view. The embedded test database uses the `postgres` superuser through `pools.migration`.

## Verification

`backend/tests/integration/migrations.test.ts` starts a clean embedded PostgreSQL 16 database through `startTestDatabase()`, applies 0001–0013 in order, and asserts:

1. `schema_migrations` contains the exact ordered chain through 0013.
2. `schemaMirrorVerification`: `national_id_encrypted` is `bytea` in both Drizzle metadata and `pg_catalog`; the composite FK exists with `SET NULL (primary_physician_id)` and the old single-column FK does not; partial/partial-unique indexes exist in mirror and catalog; the tenant role lacks `DELETE` but retains `INSERT/SELECT/UPDATE` on appointments; trigger names/events/functions match `clinicalIntegrityTriggers`.
3. Cross-tenant physician links are rejected and doctor deletion clears only the physician column.
4. Direct `DELETE` attempts as the runtime role fail for signed encounter, signed prescription, final lab order and append-only events; owner-role attempts hit `app.reject_delete()`; signed/append-only `UPDATE` attempts still fail.
5. Phase 7 tables exist with RLS/FORCE RLS and the expected grants/triggers; direct allergy/observation rewrites and direct verifier timestamp writes are rejected without the verification workflow flag.
6. Phase 8 tables exist with RLS/FORCE RLS and the expected grants/triggers; direct contraindication/message rewrites and direct lab content/verifier writes are rejected without the verification workflow flag.
7. Phase 9 tables exist with RLS/FORCE RLS and the expected grants/triggers; the Drizzle mirror matches columns/FKs/indexes, no card-like column exists, invoice/attempt/webhook/refund rewrites and deletes are rejected, and a refund above the remaining invoice amount is rejected by the database trigger.
8. Phase 10 composite tenant FKs and the invoice-locking refund trigger are present; two concurrent oversized refund attempts cannot both succeed.
9. `platformManagement.test.ts` proves that direct `SECURITY DEFINER` tenant provisioning fails without the verified admin context and when the supplied admin id differs from the transaction context.

Run only this file when checking remediation (the main agent runs the full suite): `npm --prefix clinic_saas/backend exec vitest run tests/integration/migrations.test.ts`.

## Rollback notes (manual, forward-only)

There is no automatic down migration; do not delete a checksummed file. If 0008 must be undone in an emergency, prepare a **new** numbered migration and, after confirming no cross-tenant data can be reintroduced:

1. Re-grant `DELETE ON appointments TO eyadaty_tenant_role` only if the application truly needs it (it currently does not).
2. Drop `patients_primary_physician_fk` and the new partial index; restore a single-column FK only as a deliberate, reviewed decision, because it weakens tenant isolation.
3. Drop the new `*_reject_delete` triggers and recreate the 0007 combined `BEFORE UPDATE OR DELETE` triggers if the old trigger layout is specifically required (not recommended: it relies on `NEW` semantics for DELETE).
4. Leave `app.reject_delete()` in place unless it conflicts; it is unreferenced harmlessness once triggers are removed.

If `0009` must be undone in an emergency, prepare a **new** numbered migration that drops the Phase 7 tables/triggers/policies/permissions and restores only the `0008` state after confirming no clinical data must be retained; never delete or edit the checksummed `0009` file.

If `0010` must be undone in an emergency, prepare a **new** numbered migration that drops the Phase 8 tables/triggers/policies/permissions and the `prescription_items.medication_id` column after confirming no clinical data must be retained; never delete or edit the checksummed `0010` file.

If `0012` must be undone in an emergency, prepare a **new** numbered migration only after confirming no cross-tenant links can be reintroduced. Restoring the old single-column FKs or the unlocked refund trigger weakens tenant isolation and financial integrity; do not delete or edit the checksummed `0012` file.

If `0013` must be undone in an emergency, prepare a **new** numbered migration that restores the older permissive function bodies only after an explicit security review; doing so reopens the caller-supplied admin-id trust boundary. Do not delete or edit the checksummed `0013` file.

Any rollback migration must itself be applied through the normal runner and recorded in `schema_migrations`; never edit history.

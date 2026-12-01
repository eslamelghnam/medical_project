-- Phase 6 remediation: clinical hardening. Additive/forward-only; 0001-0007 are
-- never edited. Applied after 0007_clinical_core.sql by the normal runner.
--
-- M-1: patients.primary_physician_id is tenant-scoped. Replace the accidental
-- single-column doctor reference with a composite tenant FK, and index it.
-- M-2: appointments are stateful workflow records; the runtime tenant role must
-- not be able to delete them.
-- M-3: DELETE attempts on signed/append-only clinical records are rejected by
-- an unconditional trigger function instead of relying on NEW in DELETE context.
--
-- Rollback notes: this file is intentionally forward-only. See docs/MIGRATIONS.md
-- for the manual restore procedure (re-grant appointment DELETE, recreate the
-- 0007 combined triggers, and restore the single-column patient FK only after
-- verifying that no cross-tenant link can be reintroduced).

-- Validation below must see every row. If the migration role is not allowed to
-- bypass RLS, PostgreSQL raises instead of silently validating an empty view.
SET LOCAL row_security = off;

DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM pg_catalog.pg_constraint
    WHERE conrelid = 'public.patients'::regclass
      AND contype = 'f'
      AND conname = 'patients_primary_physician_id_fkey'
  ) THEN
    ALTER TABLE public.patients DROP CONSTRAINT patients_primary_physician_id_fkey;
  END IF;
END $$;

DO $$
DECLARE
  invalid_links integer;
BEGIN
  SELECT count(*)::integer
    INTO invalid_links
    FROM public.patients p
    LEFT JOIN public.doctors d
      ON d.doctor_id = p.primary_physician_id
   WHERE p.primary_physician_id IS NOT NULL
     AND (d.doctor_id IS NULL OR d.tenant_id <> p.tenant_id);

  IF invalid_links > 0 THEN
    RAISE EXCEPTION
      'Refusing 0008: % patient row(s) reference a missing or cross-tenant primary_physician_id',
      invalid_links
      USING ERRCODE = 'integrity_constraint_violation';
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_catalog.pg_constraint
    WHERE conrelid = 'public.patients'::regclass
      AND contype = 'f'
      AND conname = 'patients_primary_physician_fk'
  ) THEN
    ALTER TABLE public.patients
      ADD CONSTRAINT patients_primary_physician_fk
      FOREIGN KEY (tenant_id, primary_physician_id)
      REFERENCES public.doctors (tenant_id, doctor_id)
      -- Only the optional physician is cleared; tenant_id is NOT NULL.
      ON DELETE SET NULL (primary_physician_id);
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS patients_tenant_primary_physician_idx
  ON public.patients (tenant_id, primary_physician_id)
  WHERE primary_physician_id IS NOT NULL;

-- M-2: appointments may be updated through the documented status workflow but
-- never deleted by the tenant runtime role. Idempotent and scoped to the exact
-- role used by the 0007 grants.
REVOKE DELETE ON TABLE public.appointments FROM eyadaty_tenant_role;

-- M-3: a DELETE trigger never has a NEW row. Keep the 0007 UPDATE guards for
-- their original state checks, but route every DELETE to an unconditional
-- raiser so no trigger can silently skip the deletion.
CREATE OR REPLACE FUNCTION app.reject_delete() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'DELETE is not permitted on clinical record %', TG_TABLE_NAME
    USING ERRCODE = 'insufficient_privilege';
  RETURN NULL;
END $$;

-- Signed encounters: UPDATE guard remains; DELETE is explicitly rejected.
DROP TRIGGER IF EXISTS encounters_signed_immutable ON public.encounters;
DROP TRIGGER IF EXISTS encounters_reject_delete ON public.encounters;
CREATE TRIGGER encounters_signed_immutable BEFORE UPDATE ON public.encounters
  FOR EACH ROW EXECUTE FUNCTION app.reject_signed_encounter_mutation();
CREATE TRIGGER encounters_reject_delete BEFORE DELETE ON public.encounters
  FOR EACH ROW EXECUTE FUNCTION app.reject_delete();

-- Signed prescriptions: UPDATE guard remains; DELETE is explicitly rejected.
DROP TRIGGER IF EXISTS prescriptions_signed_immutable ON public.prescriptions;
DROP TRIGGER IF EXISTS prescriptions_reject_delete ON public.prescriptions;
CREATE TRIGGER prescriptions_signed_immutable BEFORE UPDATE ON public.prescriptions
  FOR EACH ROW EXECUTE FUNCTION app.reject_signed_prescription_mutation();
CREATE TRIGGER prescriptions_reject_delete BEFORE DELETE ON public.prescriptions
  FOR EACH ROW EXECUTE FUNCTION app.reject_delete();

-- Terminal lab orders: UPDATE guard remains; DELETE is explicitly rejected.
DROP TRIGGER IF EXISTS lab_orders_terminal_immutable ON public.lab_orders;
DROP TRIGGER IF EXISTS lab_orders_reject_delete ON public.lab_orders;
CREATE TRIGGER lab_orders_terminal_immutable BEFORE UPDATE ON public.lab_orders
  FOR EACH ROW EXECUTE FUNCTION app.reject_terminal_lab_order_mutation();
CREATE TRIGGER lab_orders_reject_delete BEFORE DELETE ON public.lab_orders
  FOR EACH ROW EXECUTE FUNCTION app.reject_delete();

-- Append-only tables: keep the existing always-raising UPDATE guard and add a
-- dedicated DELETE guard that does not depend on a NEW row.
DO $$
DECLARE
  protected_table text;
BEGIN
  FOREACH protected_table IN ARRAY ARRAY[
    'encounter_notes', 'diagnoses', 'prescription_items',
    'appointment_status_events', 'lab_order_events', 'access_logs'
  ]::text[]
  LOOP
    EXECUTE format(
      'DROP TRIGGER IF EXISTS %I ON public.%I',
      protected_table || '_append_only', protected_table
    );
    EXECUTE format(
      'CREATE TRIGGER %I BEFORE UPDATE ON public.%I FOR EACH ROW EXECUTE FUNCTION app.reject_append_only_mutation()',
      protected_table || '_append_only', protected_table
    );
    EXECUTE format(
      'DROP TRIGGER IF EXISTS %I ON public.%I',
      protected_table || '_reject_delete', protected_table
    );
    EXECUTE format(
      'CREATE TRIGGER %I BEFORE DELETE ON public.%I FOR EACH ROW EXECUTE FUNCTION app.reject_delete()',
      protected_table || '_reject_delete', protected_table
    );
  END LOOP;
END $$;

SET LOCAL row_security = on;

COMMENT ON CONSTRAINT patients_primary_physician_fk ON public.patients IS
  'Tenant-scoped primary physician; deleting a doctor clears only primary_physician_id.';
COMMENT ON FUNCTION app.reject_delete() IS
  'Unconditional DELETE guard for signed and append-only clinical records.';
COMMENT ON TABLE public.appointments IS
  'Tenant-scoped appointment workflow. UPDATE is allowed for state transitions; DELETE is revoked from the runtime role.';

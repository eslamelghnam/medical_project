-- Phase 8 — prescriptions with catalog/contraindication checks, verified lab
-- results, and patient-portal data. Forward-only; migrations 0001-0009 are never
-- edited. Every new table is tenant-owned, RLS-protected and reachable only by
-- the tenant runtime role with least-privilege grants. Clinical content remains
-- append-only; verification is a separate, trigger-guarded transition.

INSERT INTO permissions (code, scope, description)
VALUES
  ('tenant.prescriptions.check', 'tenant', 'Run contraindication checks for a prescription'),
  ('tenant.labs.record', 'tenant', 'Record laboratory results'),
  ('tenant.labs.verify', 'tenant', 'Verify laboratory results')
ON CONFLICT (code) DO NOTHING;

INSERT INTO role_permissions (role_id, permission_id)
SELECT r.role_id, p.permission_id
  FROM roles r
  JOIN permissions p
    ON (r.scope = 'tenant' AND r.name = 'doctor' AND p.code IN (
         'tenant.prescriptions.check', 'tenant.labs.record', 'tenant.labs.verify'
       ))
    OR (r.scope = 'tenant' AND r.name = 'nurse' AND p.code = 'tenant.labs.record')
ON CONFLICT (role_id, permission_id) DO NOTHING;

-- Tenant-scoped medication catalog. The application ships no drug catalogue and
-- imports no demo data: an empty catalog yields honest 'unknown' checks.
CREATE TABLE medications (
  medication_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(tenant_id) ON DELETE RESTRICT,
  code varchar(64) NOT NULL,
  display_name varchar(200) NOT NULL,
  generic_name varchar(200) NOT NULL,
  strength varchar(100),
  form_code varchar(40),
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT medications_tenant_medication_uq UNIQUE (tenant_id, medication_id),
  CONSTRAINT medications_tenant_code_uq UNIQUE (tenant_id, code),
  CONSTRAINT medications_code_chk CHECK (code ~ '^[A-Za-z0-9._-]{2,64}$'),
  CONSTRAINT medications_display_name_chk CHECK (length(btrim(display_name)) > 0),
  CONSTRAINT medications_generic_name_chk CHECK (length(btrim(generic_name)) > 0)
);

CREATE INDEX medications_tenant_active_idx
  ON medications (tenant_id, is_active, display_name);

-- Catalog linkage is optional so existing free-text prescription items remain
-- valid. A missing link is reported as 'unknown', never as 'clear'.
ALTER TABLE prescription_items ADD COLUMN medication_id uuid;
ALTER TABLE prescription_items
  ADD CONSTRAINT prescription_items_medication_fk FOREIGN KEY (tenant_id, medication_id)
  REFERENCES medications (tenant_id, medication_id) ON DELETE RESTRICT;
CREATE INDEX prescription_items_tenant_medication_idx
  ON prescription_items (tenant_id, medication_id) WHERE medication_id IS NOT NULL;

-- Append-only decision rows. detail_code records the narrow rule used so the UI
-- cannot claim a broader safety guarantee than the system actually checked.
CREATE TABLE contraindication_checks (
  check_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(tenant_id) ON DELETE RESTRICT,
  patient_id uuid NOT NULL,
  prescription_id uuid NOT NULL,
  medication_id uuid,
  medication_name varchar(200) NOT NULL,
  result_code varchar(10) NOT NULL,
  detail_code varchar(40) NOT NULL,
  reason text,
  checked_by uuid,
  checked_at timestamptz NOT NULL DEFAULT now(),
  request_id varchar(128),
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT contraindication_checks_tenant_check_uq UNIQUE (tenant_id, check_id),
  CONSTRAINT contraindication_checks_patient_fk FOREIGN KEY (tenant_id, patient_id)
    REFERENCES patients (tenant_id, patient_id) ON DELETE RESTRICT,
  CONSTRAINT contraindication_checks_prescription_fk FOREIGN KEY (tenant_id, prescription_id)
    REFERENCES prescriptions (tenant_id, prescription_id) ON DELETE RESTRICT,
  CONSTRAINT contraindication_checks_medication_fk FOREIGN KEY (tenant_id, medication_id)
    REFERENCES medications (tenant_id, medication_id) ON DELETE RESTRICT,
  CONSTRAINT contraindication_checks_result_chk
    CHECK (result_code IN ('clear', 'conflict', 'unknown'))
);

CREATE INDEX contraindication_checks_tenant_prescription_idx
  ON contraindication_checks (tenant_id, prescription_id, checked_at DESC);
CREATE INDEX contraindication_checks_tenant_patient_idx
  ON contraindication_checks (tenant_id, patient_id, checked_at DESC);

CREATE TRIGGER contraindication_checks_append_only BEFORE UPDATE ON contraindication_checks
  FOR EACH ROW EXECUTE FUNCTION app.reject_append_only_mutation();
CREATE TRIGGER contraindication_checks_reject_delete BEFORE DELETE ON contraindication_checks
  FOR EACH ROW EXECUTE FUNCTION app.reject_delete();

-- Laboratory results are separate from orders. Verification is the only allowed
-- update, guarded by a transaction-local flag set by the service, never by a
-- client-supplied setting. Corrections insert superseding versions.
CREATE UNIQUE INDEX lab_orders_tenant_lab_order_uq ON lab_orders (tenant_id, lab_order_id);

CREATE TABLE lab_results (
  result_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(tenant_id) ON DELETE RESTRICT,
  patient_id uuid NOT NULL,
  lab_order_id uuid NOT NULL,
  test_code varchar(40),
  value_text text NOT NULL,
  unit varchar(40),
  reference_range varchar(120),
  flag_code varchar(16) NOT NULL DEFAULT 'normal',
  status varchar(16) NOT NULL DEFAULT 'preliminary',
  recorded_by uuid,
  recorded_at timestamptz NOT NULL DEFAULT now(),
  verified_by uuid,
  verified_at timestamptz,
  supersedes_id uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT lab_results_tenant_result_uq UNIQUE (tenant_id, result_id),
  CONSTRAINT lab_results_patient_fk FOREIGN KEY (tenant_id, patient_id)
    REFERENCES patients (tenant_id, patient_id) ON DELETE RESTRICT,
  CONSTRAINT lab_results_order_fk FOREIGN KEY (tenant_id, lab_order_id)
    REFERENCES lab_orders (tenant_id, lab_order_id) ON DELETE RESTRICT,
  CONSTRAINT lab_results_supersedes_fk FOREIGN KEY (tenant_id, supersedes_id)
    REFERENCES lab_results (tenant_id, result_id) ON DELETE RESTRICT,
  CONSTRAINT lab_results_value_chk CHECK (length(btrim(value_text)) > 0),
  CONSTRAINT lab_results_flag_chk CHECK (flag_code IN ('normal', 'abnormal', 'critical')),
  CONSTRAINT lab_results_status_chk CHECK (status IN ('preliminary', 'verified')),
  CONSTRAINT lab_results_verification_chk CHECK ((verified_by IS NULL) = (verified_at IS NULL)),
  CONSTRAINT lab_results_verified_status_chk CHECK (
    (status = 'verified' AND verified_by IS NOT NULL AND verified_at IS NOT NULL)
    OR (status = 'preliminary' AND verified_by IS NULL AND verified_at IS NULL)
  )
);

CREATE INDEX lab_results_tenant_patient_idx
  ON lab_results (tenant_id, patient_id, recorded_at DESC);
CREATE INDEX lab_results_tenant_order_idx
  ON lab_results (tenant_id, lab_order_id, recorded_at DESC);
CREATE INDEX lab_results_tenant_supersedes_idx
  ON lab_results (tenant_id, supersedes_id) WHERE supersedes_id IS NOT NULL;

CREATE FUNCTION app.allow_lab_result_verification_only() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.status = 'verified' OR OLD.verified_at IS NOT NULL THEN
    RAISE EXCEPTION 'Verified laboratory result is immutable'
      USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF NEW.status <> 'verified' OR NEW.verified_by IS NULL OR NEW.verified_at IS NULL THEN
    RAISE EXCEPTION 'Laboratory result content is append-only; insert a correcting version'
      USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF coalesce(current_setting('app.lab_verification', true), '') <> '1' THEN
    RAISE EXCEPTION 'Laboratory result verification requires the verification workflow'
      USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF NEW.test_code IS DISTINCT FROM OLD.test_code
     OR NEW.value_text IS DISTINCT FROM OLD.value_text
     OR NEW.unit IS DISTINCT FROM OLD.unit
     OR NEW.reference_range IS DISTINCT FROM OLD.reference_range
     OR NEW.flag_code IS DISTINCT FROM OLD.flag_code
     OR NEW.patient_id IS DISTINCT FROM OLD.patient_id
     OR NEW.lab_order_id IS DISTINCT FROM OLD.lab_order_id
     OR NEW.recorded_by IS DISTINCT FROM OLD.recorded_by
     OR NEW.recorded_at IS DISTINCT FROM OLD.recorded_at
     OR NEW.supersedes_id IS DISTINCT FROM OLD.supersedes_id
     OR NEW.tenant_id IS DISTINCT FROM OLD.tenant_id
     OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
    RAISE EXCEPTION 'Laboratory result content is append-only; only verification may be updated'
      USING ERRCODE = 'insufficient_privilege';
  END IF;
  NEW.result_id := OLD.result_id;
  RETURN NEW;
END $$;

CREATE TRIGGER lab_results_verification_only BEFORE UPDATE ON lab_results
  FOR EACH ROW EXECUTE FUNCTION app.allow_lab_result_verification_only();
CREATE TRIGGER lab_results_reject_delete BEFORE DELETE ON lab_results
  FOR EACH ROW EXECUTE FUNCTION app.reject_delete();

-- Portal messages are tenant-owned but authorized through app.portal_access in
-- the service. sender_role records the origin without trusting a client role.
CREATE TABLE portal_messages (
  message_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(tenant_id) ON DELETE RESTRICT,
  patient_id uuid NOT NULL,
  sender_role varchar(16) NOT NULL,
  sender_user_id uuid,
  subject varchar(200),
  body text NOT NULL,
  is_read boolean NOT NULL DEFAULT false,
  sent_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT portal_messages_tenant_message_uq UNIQUE (tenant_id, message_id),
  CONSTRAINT portal_messages_patient_fk FOREIGN KEY (tenant_id, patient_id)
    REFERENCES patients (tenant_id, patient_id) ON DELETE RESTRICT,
  CONSTRAINT portal_messages_sender_chk CHECK (sender_role IN ('clinic', 'patient')),
  CONSTRAINT portal_messages_body_chk CHECK (length(btrim(body)) > 0)
);

CREATE INDEX portal_messages_tenant_patient_idx
  ON portal_messages (tenant_id, patient_id, sent_at DESC);

CREATE TRIGGER portal_messages_append_only BEFORE UPDATE ON portal_messages
  FOR EACH ROW EXECUTE FUNCTION app.reject_append_only_mutation();
CREATE TRIGGER portal_messages_reject_delete BEFORE DELETE ON portal_messages
  FOR EACH ROW EXECUTE FUNCTION app.reject_delete();

ALTER TABLE medications ENABLE ROW LEVEL SECURITY;
ALTER TABLE medications FORCE ROW LEVEL SECURITY;
ALTER TABLE contraindication_checks ENABLE ROW LEVEL SECURITY;
ALTER TABLE contraindication_checks FORCE ROW LEVEL SECURITY;
ALTER TABLE lab_results ENABLE ROW LEVEL SECURITY;
ALTER TABLE lab_results FORCE ROW LEVEL SECURITY;
ALTER TABLE portal_messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE portal_messages FORCE ROW LEVEL SECURITY;

CREATE POLICY tenant_isolation ON medications
  FOR ALL TO eyadaty_tenant_role
  USING (tenant_id = app.current_tenant_id())
  WITH CHECK (tenant_id = app.current_tenant_id());
CREATE POLICY tenant_isolation ON contraindication_checks
  FOR ALL TO eyadaty_tenant_role
  USING (tenant_id = app.current_tenant_id())
  WITH CHECK (tenant_id = app.current_tenant_id());
CREATE POLICY tenant_isolation ON lab_results
  FOR ALL TO eyadaty_tenant_role
  USING (tenant_id = app.current_tenant_id())
  WITH CHECK (tenant_id = app.current_tenant_id());
CREATE POLICY tenant_isolation ON portal_messages
  FOR ALL TO eyadaty_tenant_role
  USING (tenant_id = app.current_tenant_id())
  WITH CHECK (tenant_id = app.current_tenant_id());

GRANT SELECT ON medications TO eyadaty_tenant_role;
GRANT SELECT, INSERT ON contraindication_checks TO eyadaty_tenant_role;
GRANT SELECT, INSERT, UPDATE ON lab_results TO eyadaty_tenant_role;
GRANT SELECT, INSERT ON portal_messages TO eyadaty_tenant_role;

COMMENT ON TABLE public.medications IS
  'Tenant medication catalog. Empty by default; no drug catalogue or demo import is shipped.';
COMMENT ON TABLE public.contraindication_checks IS
  'Append-only, narrowly scoped allergy-conflict decisions. clear means no match in the checked data, never a general safety guarantee.';
COMMENT ON TABLE public.lab_results IS
  'Append-only laboratory results. Only the verification attestation is mutable and requires the verification workflow.';
COMMENT ON TABLE public.portal_messages IS
  'Tenant-owned portal messages. Access is authorized by app.portal_access before any tenant context is set.';

-- Phase 6 clinical core: patients, appointments, encounters, diagnoses,
-- prescriptions and lab orders. Additive only; no previous migration is changed.
-- All tables are tenant-owned, RLS-protected and reachable only by the tenant
-- runtime role. Signed clinical rows are append-only: corrections insert a new
-- version linked with supersedes_id / amends_prescription_id.

-- Composite-reference support for tenant-scoped clinical foreign keys.
CREATE UNIQUE INDEX doctors_tenant_id_uq ON doctors (tenant_id, doctor_id);
CREATE UNIQUE INDEX branches_tenant_id_uq ON branches (tenant_id, branch_id);
CREATE UNIQUE INDEX departments_tenant_id_uq ON departments (tenant_id, department_id);

CREATE TABLE mrn_counters (
  tenant_id uuid PRIMARY KEY REFERENCES tenants(tenant_id) ON DELETE RESTRICT,
  next_value bigint NOT NULL DEFAULT 1 CHECK (next_value > 0)
);

CREATE TABLE patients (
  patient_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(tenant_id) ON DELETE RESTRICT,
  mrn varchar(32) NOT NULL,
  full_name text NOT NULL,
  phone_e164 varchar(20),
  email varchar(254),
  address text,
  date_of_birth date,
  gender_code varchar(20),
  blood_type_code varchar(5),
  national_id_hash varchar(64),
  national_id_encrypted bytea,
  status varchar(20) NOT NULL DEFAULT 'active',
  primary_physician_id uuid REFERENCES doctors(doctor_id) ON DELETE SET NULL,
  registered_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid,
  updated_by uuid,
  deleted_at timestamptz,
  CONSTRAINT patients_mrn_chk CHECK (mrn ~ '^MRN-[0-9]{6,}$'),
  CONSTRAINT patients_status_chk CHECK (status IN ('active', 'inactive', 'deceased', 'merged')),
  CONSTRAINT patients_gender_chk CHECK (gender_code IS NULL OR gender_code IN ('male', 'female', 'other', 'unknown')),
  CONSTRAINT patients_blood_chk CHECK (blood_type_code IS NULL OR blood_type_code IN ('A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-')),
  CONSTRAINT patients_tenant_patient_uq UNIQUE (tenant_id, patient_id)
);

CREATE UNIQUE INDEX patients_tenant_mrn_uq ON patients (tenant_id, mrn) WHERE deleted_at IS NULL;
CREATE UNIQUE INDEX patients_tenant_national_id_uq ON patients (tenant_id, national_id_hash)
  WHERE national_id_hash IS NOT NULL AND deleted_at IS NULL;
CREATE INDEX patients_tenant_name_idx ON patients (tenant_id, lower(full_name));
CREATE INDEX patients_tenant_created_idx ON patients (tenant_id, created_at DESC, patient_id DESC);
CREATE INDEX patients_tenant_phone_idx ON patients (tenant_id, phone_e164);
CREATE INDEX patients_tenant_status_idx ON patients (tenant_id, status);

CREATE TABLE appointments (
  appointment_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(tenant_id) ON DELETE RESTRICT,
  patient_id uuid NOT NULL,
  doctor_id uuid,
  branch_id uuid,
  department_id uuid,
  start_at timestamptz NOT NULL,
  end_at timestamptz NOT NULL,
  duration_minutes integer NOT NULL,
  status varchar(24) NOT NULL DEFAULT 'scheduled',
  appointment_type varchar(40) NOT NULL DEFAULT 'consultation',
  reason text,
  notes text,
  room varchar(32),
  queue_number varchar(16),
  booked_by uuid,
  checked_in_at timestamptz,
  started_at timestamptz,
  completed_at timestamptz,
  cancelled_at timestamptz,
  cancellation_reason text,
  version integer NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid,
  updated_by uuid,
  CONSTRAINT appointments_time_chk CHECK (end_at > start_at),
  CONSTRAINT appointments_duration_chk CHECK (duration_minutes > 0 AND duration_minutes <= 1440),
  CONSTRAINT appointments_status_chk CHECK (
    status IN ('scheduled', 'waiting', 'in_examination', 'completed', 'cancelled', 'no_show')
  ),
  CONSTRAINT appointments_type_chk CHECK (length(appointment_type) BETWEEN 2 AND 40),
  CONSTRAINT appointments_cancel_reason_chk CHECK (status <> 'cancelled' OR cancellation_reason IS NOT NULL),
  CONSTRAINT appointments_patient_fk FOREIGN KEY (tenant_id, patient_id)
    REFERENCES patients (tenant_id, patient_id) ON DELETE RESTRICT,
  CONSTRAINT appointments_doctor_fk FOREIGN KEY (tenant_id, doctor_id)
    REFERENCES doctors (tenant_id, doctor_id) ON DELETE RESTRICT,
  CONSTRAINT appointments_branch_fk FOREIGN KEY (tenant_id, branch_id)
    REFERENCES branches (tenant_id, branch_id) ON DELETE RESTRICT,
  CONSTRAINT appointments_department_fk FOREIGN KEY (tenant_id, department_id)
    REFERENCES departments (tenant_id, department_id) ON DELETE RESTRICT,
  CONSTRAINT appointments_tenant_appointment_uq UNIQUE (tenant_id, appointment_id)
);

CREATE UNIQUE INDEX appointments_doctor_start_uq ON appointments (tenant_id, doctor_id, start_at)
  WHERE doctor_id IS NOT NULL AND status NOT IN ('cancelled', 'no_show');
CREATE INDEX appointments_tenant_start_idx ON appointments (tenant_id, start_at DESC);
CREATE INDEX appointments_tenant_doctor_status_idx ON appointments (tenant_id, doctor_id, status, start_at);
CREATE INDEX appointments_tenant_branch_queue_idx ON appointments (tenant_id, branch_id, queue_number);
CREATE INDEX appointments_tenant_patient_idx ON appointments (tenant_id, patient_id, start_at DESC);

CREATE TABLE appointment_status_events (
  event_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(tenant_id) ON DELETE RESTRICT,
  appointment_id uuid NOT NULL REFERENCES appointments(appointment_id) ON DELETE RESTRICT,
  from_status varchar(24),
  to_status varchar(24) NOT NULL,
  actor_id uuid,
  reason text,
  request_id varchar(128),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX appointment_status_events_appointment_idx ON appointment_status_events (tenant_id, appointment_id, created_at);

CREATE TABLE encounters (
  encounter_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(tenant_id) ON DELETE RESTRICT,
  patient_id uuid NOT NULL,
  appointment_id uuid,
  branch_id uuid,
  department_id uuid,
  doctor_id uuid,
  encounter_type varchar(40) NOT NULL DEFAULT 'consultation',
  reason text,
  status varchar(20) NOT NULL DEFAULT 'draft',
  started_at timestamptz NOT NULL DEFAULT now(),
  ended_at timestamptz,
  signed_by uuid,
  signed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid,
  updated_by uuid,
  CONSTRAINT encounters_status_chk CHECK (status IN ('draft', 'in_progress', 'signed')),
  CONSTRAINT encounters_signature_chk CHECK (
    (status = 'signed' AND signed_at IS NOT NULL AND signed_by IS NOT NULL)
    OR (status <> 'signed' AND signed_at IS NULL AND signed_by IS NULL)
  ),
  CONSTRAINT encounters_patient_fk FOREIGN KEY (tenant_id, patient_id)
    REFERENCES patients (tenant_id, patient_id) ON DELETE RESTRICT,
  CONSTRAINT encounters_appointment_fk FOREIGN KEY (tenant_id, appointment_id)
    REFERENCES appointments (tenant_id, appointment_id) ON DELETE RESTRICT,
  CONSTRAINT encounters_doctor_fk FOREIGN KEY (tenant_id, doctor_id)
    REFERENCES doctors (tenant_id, doctor_id) ON DELETE RESTRICT,
  CONSTRAINT encounters_branch_fk FOREIGN KEY (tenant_id, branch_id)
    REFERENCES branches (tenant_id, branch_id) ON DELETE RESTRICT,
  CONSTRAINT encounters_department_fk FOREIGN KEY (tenant_id, department_id)
    REFERENCES departments (tenant_id, department_id) ON DELETE RESTRICT
);
CREATE INDEX encounters_tenant_patient_idx ON encounters (tenant_id, patient_id, started_at DESC);
CREATE INDEX encounters_tenant_doctor_idx ON encounters (tenant_id, doctor_id, started_at DESC);
CREATE INDEX encounters_tenant_status_idx ON encounters (tenant_id, status, started_at DESC);
CREATE UNIQUE INDEX encounters_tenant_appointment_uq ON encounters (tenant_id, appointment_id)
  WHERE appointment_id IS NOT NULL;

CREATE TABLE encounter_notes (
  note_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(tenant_id) ON DELETE RESTRICT,
  encounter_id uuid NOT NULL REFERENCES encounters(encounter_id) ON DELETE RESTRICT,
  patient_id uuid NOT NULL,
  note_type varchar(40) NOT NULL,
  body text NOT NULL,
  authored_by uuid,
  authored_at timestamptz NOT NULL DEFAULT now(),
  signed_at timestamptz,
  supersedes_id uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT encounter_notes_type_chk CHECK (
    note_type IN ('chief_complaint', 'history', 'examination', 'assessment', 'plan', 'note', 'correction')
  ),
  CONSTRAINT encounter_notes_body_chk CHECK (length(btrim(body)) > 0),
  CONSTRAINT encounter_notes_supersedes_fk FOREIGN KEY (tenant_id, supersedes_id)
    REFERENCES encounter_notes (tenant_id, note_id) ON DELETE RESTRICT,
  CONSTRAINT encounter_notes_tenant_note_uq UNIQUE (tenant_id, note_id),
  CONSTRAINT encounter_notes_patient_fk FOREIGN KEY (tenant_id, patient_id)
    REFERENCES patients (tenant_id, patient_id) ON DELETE RESTRICT
);
CREATE INDEX encounter_notes_tenant_encounter_idx ON encounter_notes (tenant_id, encounter_id, created_at);
CREATE INDEX encounter_notes_tenant_patient_idx ON encounter_notes (tenant_id, patient_id, created_at DESC);

CREATE TABLE diagnoses (
  diagnosis_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(tenant_id) ON DELETE RESTRICT,
  patient_id uuid NOT NULL,
  encounter_id uuid NOT NULL REFERENCES encounters(encounter_id) ON DELETE RESTRICT,
  code_system varchar(20) NOT NULL DEFAULT 'ICD-10',
  code varchar(20),
  description text NOT NULL,
  clinical_status varchar(20) NOT NULL DEFAULT 'active',
  certainty_code varchar(20),
  onset_date date,
  is_primary boolean NOT NULL DEFAULT false,
  recorded_by uuid,
  recorded_at timestamptz NOT NULL DEFAULT now(),
  supersedes_id uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT diagnoses_code_chk CHECK (
    code IS NULL OR code ~ '^[A-TV-Z][0-9][0-9AB](\.[0-9A-Z]{1,4})?$'
  ),
  CONSTRAINT diagnoses_status_chk CHECK (clinical_status IN ('active', 'resolved', 'inactive')),
  CONSTRAINT diagnoses_certainty_chk CHECK (certainty_code IS NULL OR certainty_code IN ('confirmed', 'probable', 'possible', 'suspected')),
  CONSTRAINT diagnoses_description_chk CHECK (length(btrim(description)) > 0),
  CONSTRAINT diagnoses_supersedes_fk FOREIGN KEY (tenant_id, supersedes_id)
    REFERENCES diagnoses (tenant_id, diagnosis_id) ON DELETE RESTRICT,
  CONSTRAINT diagnoses_tenant_diagnosis_uq UNIQUE (tenant_id, diagnosis_id),
  CONSTRAINT diagnoses_patient_fk FOREIGN KEY (tenant_id, patient_id)
    REFERENCES patients (tenant_id, patient_id) ON DELETE RESTRICT
);
CREATE INDEX diagnoses_tenant_encounter_idx ON diagnoses (tenant_id, encounter_id, created_at);
CREATE INDEX diagnoses_tenant_patient_idx ON diagnoses (tenant_id, patient_id, recorded_at DESC);

CREATE TABLE prescriptions (
  prescription_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(tenant_id) ON DELETE RESTRICT,
  patient_id uuid NOT NULL,
  encounter_id uuid NOT NULL REFERENCES encounters(encounter_id) ON DELETE RESTRICT,
  prescriber_id uuid,
  status varchar(20) NOT NULL DEFAULT 'draft',
  prescribed_at timestamptz NOT NULL DEFAULT now(),
  signed_by uuid,
  signed_at timestamptz,
  notes text,
  reason text,
  amends_prescription_id uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT prescriptions_status_chk CHECK (status IN ('draft', 'active', 'completed', 'discontinued', 'void')),
  CONSTRAINT prescriptions_signature_chk CHECK (
    (status = 'draft' AND signed_at IS NULL AND signed_by IS NULL)
    OR (status <> 'draft' AND signed_at IS NOT NULL AND signed_by IS NOT NULL)
  ),
  CONSTRAINT prescriptions_amends_fk FOREIGN KEY (tenant_id, amends_prescription_id)
    REFERENCES prescriptions (tenant_id, prescription_id) ON DELETE RESTRICT,
  CONSTRAINT prescriptions_tenant_prescription_uq UNIQUE (tenant_id, prescription_id),
  CONSTRAINT prescriptions_patient_fk FOREIGN KEY (tenant_id, patient_id)
    REFERENCES patients (tenant_id, patient_id) ON DELETE RESTRICT
);
CREATE INDEX prescriptions_tenant_patient_idx ON prescriptions (tenant_id, patient_id, prescribed_at DESC);
CREATE INDEX prescriptions_tenant_status_idx ON prescriptions (tenant_id, status, prescribed_at DESC);
CREATE INDEX prescriptions_tenant_encounter_idx ON prescriptions (tenant_id, encounter_id);

CREATE TABLE prescription_items (
  item_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(tenant_id) ON DELETE RESTRICT,
  prescription_id uuid NOT NULL REFERENCES prescriptions(prescription_id) ON DELETE RESTRICT,
  medication_name text NOT NULL,
  strength text,
  dose text NOT NULL,
  route_code varchar(40) NOT NULL,
  frequency_code varchar(40) NOT NULL,
  duration_days integer,
  quantity integer,
  instructions text,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT prescription_items_name_chk CHECK (length(btrim(medication_name)) > 0),
  CONSTRAINT prescription_items_dose_chk CHECK (length(btrim(dose)) > 0),
  CONSTRAINT prescription_items_duration_chk CHECK (duration_days IS NULL OR duration_days > 0),
  CONSTRAINT prescription_items_quantity_chk CHECK (quantity IS NULL OR quantity > 0)
);
CREATE INDEX prescription_items_tenant_prescription_idx ON prescription_items (tenant_id, prescription_id);

CREATE TABLE lab_orders (
  lab_order_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(tenant_id) ON DELETE RESTRICT,
  patient_id uuid NOT NULL,
  encounter_id uuid REFERENCES encounters(encounter_id) ON DELETE RESTRICT,
  ordered_by uuid,
  test_name text NOT NULL,
  test_code varchar(40),
  priority_code varchar(20) NOT NULL DEFAULT 'routine',
  status varchar(20) NOT NULL DEFAULT 'ordered',
  notes text,
  ordered_at timestamptz NOT NULL DEFAULT now(),
  completed_at timestamptz,
  cancelled_at timestamptz,
  cancellation_reason text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT lab_orders_status_chk CHECK (status IN ('ordered', 'in_progress', 'completed', 'cancelled')),
  CONSTRAINT lab_orders_priority_chk CHECK (priority_code IN ('routine', 'urgent', 'stat')),
  CONSTRAINT lab_orders_name_chk CHECK (length(btrim(test_name)) > 0),
  CONSTRAINT lab_orders_terminal_chk CHECK (
    (status = 'completed' AND completed_at IS NOT NULL AND cancelled_at IS NULL)
    OR (status = 'cancelled' AND cancelled_at IS NOT NULL AND cancellation_reason IS NOT NULL)
    OR (status IN ('ordered', 'in_progress') AND completed_at IS NULL AND cancelled_at IS NULL)
  ),
  CONSTRAINT lab_orders_patient_fk FOREIGN KEY (tenant_id, patient_id)
    REFERENCES patients (tenant_id, patient_id) ON DELETE RESTRICT
);
CREATE INDEX lab_orders_tenant_patient_idx ON lab_orders (tenant_id, patient_id, ordered_at DESC);
CREATE INDEX lab_orders_tenant_status_idx ON lab_orders (tenant_id, status, ordered_at DESC);
CREATE INDEX lab_orders_tenant_encounter_idx ON lab_orders (tenant_id, encounter_id);

CREATE TABLE lab_order_events (
  event_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(tenant_id) ON DELETE RESTRICT,
  lab_order_id uuid NOT NULL REFERENCES lab_orders(lab_order_id) ON DELETE RESTRICT,
  from_status varchar(20),
  to_status varchar(20) NOT NULL,
  actor_id uuid,
  reason text,
  request_id varchar(128),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX lab_order_events_order_idx ON lab_order_events (tenant_id, lab_order_id, created_at);

CREATE TABLE access_logs (
  access_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(tenant_id) ON DELETE RESTRICT,
  user_id uuid,
  patient_id uuid NOT NULL,
  endpoint varchar(200) NOT NULL,
  purpose_code varchar(40) NOT NULL,
  request_id varchar(128),
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT access_logs_patient_fk FOREIGN KEY (tenant_id, patient_id)
    REFERENCES patients (tenant_id, patient_id) ON DELETE RESTRICT
);
CREATE INDEX access_logs_tenant_patient_idx ON access_logs (tenant_id, patient_id, created_at DESC);

-- Immutable-field and signed-record guards. The application role never receives
-- UPDATE/DELETE on append-only clinical tables; triggers are defence in depth.
CREATE FUNCTION app.reject_patient_identity_change() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.patient_id <> OLD.patient_id OR NEW.tenant_id <> OLD.tenant_id OR NEW.mrn <> OLD.mrn THEN
    RAISE EXCEPTION 'Patient identity and MRN are immutable';
  END IF;
  NEW.registered_at = OLD.registered_at;
  RETURN NEW;
END $$;

CREATE FUNCTION app.reject_signed_encounter_mutation() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.status = 'signed' THEN
    RAISE EXCEPTION 'Signed encounter is immutable';
  END IF;
  RETURN NEW;
END $$;

CREATE FUNCTION app.reject_signed_prescription_mutation() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.signed_at IS NOT NULL THEN
    RAISE EXCEPTION 'Signed prescription is immutable';
  END IF;
  RETURN NEW;
END $$;

CREATE FUNCTION app.reject_append_only_mutation() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'Clinical history is append-only';
END $$;

CREATE FUNCTION app.reject_terminal_lab_order_mutation() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.status IN ('completed', 'cancelled') THEN
    RAISE EXCEPTION 'Completed or cancelled lab order is immutable';
  END IF;
  RETURN NEW;
END $$;

CREATE TRIGGER patients_immutable_fields BEFORE UPDATE ON patients
  FOR EACH ROW EXECUTE FUNCTION app.reject_patient_identity_change();
CREATE TRIGGER patients_set_updated_at BEFORE UPDATE ON patients
  FOR EACH ROW EXECUTE FUNCTION app.set_updated_at();
CREATE TRIGGER appointments_set_updated_at BEFORE UPDATE ON appointments
  FOR EACH ROW EXECUTE FUNCTION app.set_updated_at();
CREATE TRIGGER encounters_set_updated_at BEFORE UPDATE ON encounters
  FOR EACH ROW EXECUTE FUNCTION app.set_updated_at();
CREATE TRIGGER encounters_signed_immutable BEFORE UPDATE OR DELETE ON encounters
  FOR EACH ROW EXECUTE FUNCTION app.reject_signed_encounter_mutation();
CREATE TRIGGER encounter_notes_append_only BEFORE UPDATE OR DELETE ON encounter_notes
  FOR EACH ROW EXECUTE FUNCTION app.reject_append_only_mutation();
CREATE TRIGGER diagnoses_append_only BEFORE UPDATE OR DELETE ON diagnoses
  FOR EACH ROW EXECUTE FUNCTION app.reject_append_only_mutation();
CREATE TRIGGER prescriptions_signed_immutable BEFORE UPDATE OR DELETE ON prescriptions
  FOR EACH ROW EXECUTE FUNCTION app.reject_signed_prescription_mutation();
CREATE TRIGGER prescription_items_append_only BEFORE UPDATE OR DELETE ON prescription_items
  FOR EACH ROW EXECUTE FUNCTION app.reject_append_only_mutation();
CREATE TRIGGER appointment_status_events_append_only BEFORE UPDATE OR DELETE ON appointment_status_events
  FOR EACH ROW EXECUTE FUNCTION app.reject_append_only_mutation();
CREATE TRIGGER lab_order_events_append_only BEFORE UPDATE OR DELETE ON lab_order_events
  FOR EACH ROW EXECUTE FUNCTION app.reject_append_only_mutation();
CREATE TRIGGER access_logs_append_only BEFORE UPDATE OR DELETE ON access_logs
  FOR EACH ROW EXECUTE FUNCTION app.reject_append_only_mutation();
CREATE TRIGGER lab_orders_terminal_immutable BEFORE UPDATE OR DELETE ON lab_orders
  FOR EACH ROW EXECUTE FUNCTION app.reject_terminal_lab_order_mutation();
CREATE TRIGGER lab_orders_set_updated_at BEFORE UPDATE ON lab_orders
  FOR EACH ROW EXECUTE FUNCTION app.set_updated_at();

-- Row-level security: every clinical table is forced to the transaction tenant.
ALTER TABLE mrn_counters ENABLE ROW LEVEL SECURITY;
ALTER TABLE mrn_counters FORCE ROW LEVEL SECURITY;
ALTER TABLE patients ENABLE ROW LEVEL SECURITY;
ALTER TABLE patients FORCE ROW LEVEL SECURITY;
ALTER TABLE appointments ENABLE ROW LEVEL SECURITY;
ALTER TABLE appointments FORCE ROW LEVEL SECURITY;
ALTER TABLE appointment_status_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE appointment_status_events FORCE ROW LEVEL SECURITY;
ALTER TABLE encounters ENABLE ROW LEVEL SECURITY;
ALTER TABLE encounters FORCE ROW LEVEL SECURITY;
ALTER TABLE encounter_notes ENABLE ROW LEVEL SECURITY;
ALTER TABLE encounter_notes FORCE ROW LEVEL SECURITY;
ALTER TABLE diagnoses ENABLE ROW LEVEL SECURITY;
ALTER TABLE diagnoses FORCE ROW LEVEL SECURITY;
ALTER TABLE prescriptions ENABLE ROW LEVEL SECURITY;
ALTER TABLE prescriptions FORCE ROW LEVEL SECURITY;
ALTER TABLE prescription_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE prescription_items FORCE ROW LEVEL SECURITY;
ALTER TABLE lab_orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE lab_orders FORCE ROW LEVEL SECURITY;
ALTER TABLE lab_order_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE lab_order_events FORCE ROW LEVEL SECURITY;
ALTER TABLE access_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE access_logs FORCE ROW LEVEL SECURITY;

CREATE POLICY tenant_mrn_counters_isolation ON mrn_counters
  FOR ALL TO eyadaty_tenant_role
  USING (tenant_id = app.current_tenant_id())
  WITH CHECK (tenant_id = app.current_tenant_id());
CREATE POLICY tenant_patients_isolation ON patients
  FOR ALL TO eyadaty_tenant_role
  USING (tenant_id = app.current_tenant_id())
  WITH CHECK (tenant_id = app.current_tenant_id());
CREATE POLICY tenant_appointments_isolation ON appointments
  FOR ALL TO eyadaty_tenant_role
  USING (tenant_id = app.current_tenant_id())
  WITH CHECK (tenant_id = app.current_tenant_id());
CREATE POLICY tenant_appointment_events_isolation ON appointment_status_events
  FOR ALL TO eyadaty_tenant_role
  USING (tenant_id = app.current_tenant_id())
  WITH CHECK (tenant_id = app.current_tenant_id());
CREATE POLICY tenant_encounters_isolation ON encounters
  FOR ALL TO eyadaty_tenant_role
  USING (tenant_id = app.current_tenant_id())
  WITH CHECK (tenant_id = app.current_tenant_id());
CREATE POLICY tenant_encounter_notes_isolation ON encounter_notes
  FOR ALL TO eyadaty_tenant_role
  USING (tenant_id = app.current_tenant_id())
  WITH CHECK (tenant_id = app.current_tenant_id());
CREATE POLICY tenant_diagnoses_isolation ON diagnoses
  FOR ALL TO eyadaty_tenant_role
  USING (tenant_id = app.current_tenant_id())
  WITH CHECK (tenant_id = app.current_tenant_id());
CREATE POLICY tenant_prescriptions_isolation ON prescriptions
  FOR ALL TO eyadaty_tenant_role
  USING (tenant_id = app.current_tenant_id())
  WITH CHECK (tenant_id = app.current_tenant_id());
CREATE POLICY tenant_prescription_items_isolation ON prescription_items
  FOR ALL TO eyadaty_tenant_role
  USING (tenant_id = app.current_tenant_id())
  WITH CHECK (tenant_id = app.current_tenant_id());
CREATE POLICY tenant_lab_orders_isolation ON lab_orders
  FOR ALL TO eyadaty_tenant_role
  USING (tenant_id = app.current_tenant_id())
  WITH CHECK (tenant_id = app.current_tenant_id());
CREATE POLICY tenant_lab_order_events_isolation ON lab_order_events
  FOR ALL TO eyadaty_tenant_role
  USING (tenant_id = app.current_tenant_id())
  WITH CHECK (tenant_id = app.current_tenant_id());
CREATE POLICY tenant_access_logs_select ON access_logs
  FOR SELECT TO eyadaty_tenant_role
  USING (tenant_id = app.current_tenant_id());
CREATE POLICY tenant_access_logs_insert ON access_logs
  FOR INSERT TO eyadaty_tenant_role
  WITH CHECK (tenant_id = app.current_tenant_id());

REVOKE ALL ON ALL TABLES IN SCHEMA public FROM PUBLIC;
GRANT SELECT, INSERT, UPDATE ON mrn_counters TO eyadaty_tenant_role;
GRANT SELECT, INSERT, UPDATE ON patients TO eyadaty_tenant_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON appointments TO eyadaty_tenant_role;
GRANT SELECT, INSERT ON appointment_status_events TO eyadaty_tenant_role;
GRANT SELECT, INSERT, UPDATE ON encounters TO eyadaty_tenant_role;
GRANT SELECT, INSERT ON encounter_notes TO eyadaty_tenant_role;
GRANT SELECT, INSERT ON diagnoses TO eyadaty_tenant_role;
GRANT SELECT, INSERT, UPDATE ON prescriptions TO eyadaty_tenant_role;
GRANT SELECT, INSERT ON prescription_items TO eyadaty_tenant_role;
GRANT SELECT, INSERT, UPDATE ON lab_orders TO eyadaty_tenant_role;
GRANT SELECT, INSERT ON lab_order_events TO eyadaty_tenant_role;
GRANT SELECT, INSERT ON access_logs TO eyadaty_tenant_role;
GRANT EXECUTE ON FUNCTION app.current_tenant_id() TO eyadaty_tenant_role, eyadaty_platform_role;

COMMENT ON TABLE patients IS 'Tenant-scoped patient identity. Phone is not unique; MRN is server-issued and immutable.';
COMMENT ON TABLE encounter_notes IS 'Append-only clinical notes; corrections insert a new row with supersedes_id.';
COMMENT ON TABLE prescriptions IS 'Signed prescriptions are immutable; amendments create a linked version via amends_prescription_id.';
COMMENT ON TABLE lab_orders IS 'No laboratory results are recorded in Phase 6; status events track the order only.';
COMMENT ON TABLE access_logs IS 'Every PHI read writes one append-only access row; payloads are never logged.';

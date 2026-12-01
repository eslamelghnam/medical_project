-- Phase 7 — medical records and consultations. Forward-only and additive;
-- migrations 0001-0008 are never edited. This migration adds allergy recording
-- and verification, real/demo observations, and metadata-only private document
-- links. All new tables are tenant-owned, RLS-protected, and reachable only by
-- the tenant runtime role. Clinical rows are append-only; allergies are mutable
-- only once for the verification attestation and immutable afterwards.

INSERT INTO permissions (code, scope, description)
VALUES
  ('tenant.allergies.manage', 'tenant', 'Record and correct patient allergies'),
  ('tenant.allergies.verify', 'tenant', 'Verify patient allergies')
ON CONFLICT (code) DO NOTHING;

-- Doctors receive clinical object permissions here. Non-doctor clinical roles
-- keep their tenant-wide permissions from 0003. Owner clinicians are resolved
-- in code from tenants.owner_clinician_enabled and are not granted a global
-- tenant_owner clinical role.
INSERT INTO role_permissions (role_id, permission_id)
SELECT r.role_id, p.permission_id
  FROM roles r
  JOIN permissions p
    ON (r.scope = 'tenant' AND r.name = 'doctor' AND p.code IN (
         'tenant.allergies.manage', 'tenant.allergies.verify', 'tenant.vitals.record'
       ))
    OR (r.scope = 'tenant' AND r.name = 'nurse' AND p.code = 'tenant.allergies.manage')
ON CONFLICT (role_id, permission_id) DO NOTHING;

CREATE TABLE allergies (
  allergy_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(tenant_id) ON DELETE RESTRICT,
  patient_id uuid NOT NULL,
  substance varchar(200) NOT NULL,
  reaction text,
  severity_code varchar(20) NOT NULL,
  critical_flag boolean NOT NULL DEFAULT false,
  verified_by uuid,
  verified_at timestamptz,
  recorded_by uuid,
  recorded_at timestamptz NOT NULL DEFAULT now(),
  supersedes_id uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT allergies_tenant_allergy_uq UNIQUE (tenant_id, allergy_id),
  CONSTRAINT allergies_patient_fk FOREIGN KEY (tenant_id, patient_id)
    REFERENCES patients (tenant_id, patient_id) ON DELETE RESTRICT,
  CONSTRAINT allergies_supersedes_fk FOREIGN KEY (tenant_id, supersedes_id)
    REFERENCES allergies (tenant_id, allergy_id) ON DELETE RESTRICT,
  CONSTRAINT allergies_severity_chk CHECK (severity_code IN ('mild', 'moderate', 'severe')),
  CONSTRAINT allergies_verification_chk CHECK ((verified_by IS NULL) = (verified_at IS NULL)),
  CONSTRAINT allergies_substance_chk CHECK (length(btrim(substance)) > 0)
);

CREATE INDEX allergies_tenant_patient_idx
  ON allergies (tenant_id, patient_id, recorded_at DESC);
CREATE INDEX allergies_tenant_supersedes_idx
  ON allergies (tenant_id, supersedes_id) WHERE supersedes_id IS NOT NULL;

-- Only the two verification fields may ever be updated. Corrections are new
-- rows linked with supersedes_id, never in-place rewrites.
CREATE FUNCTION app.allow_allergy_verification_only() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.verified_at IS NOT NULL THEN
    RAISE EXCEPTION 'Verified allergy is immutable'
      USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF NEW.verified_at IS NULL OR NEW.verified_by IS NULL THEN
    RAISE EXCEPTION 'Allergy content is append-only; insert a correcting version'
      USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF coalesce(current_setting('app.allergy_verification', true), '') <> '1' THEN
    RAISE EXCEPTION 'Allergy verification requires the verification workflow'
      USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF NEW.substance IS DISTINCT FROM OLD.substance
     OR NEW.reaction IS DISTINCT FROM OLD.reaction
     OR NEW.severity_code IS DISTINCT FROM OLD.severity_code
     OR NEW.critical_flag IS DISTINCT FROM OLD.critical_flag
     OR NEW.patient_id IS DISTINCT FROM OLD.patient_id
     OR NEW.tenant_id IS DISTINCT FROM OLD.tenant_id
     OR NEW.recorded_by IS DISTINCT FROM OLD.recorded_by
     OR NEW.recorded_at IS DISTINCT FROM OLD.recorded_at
     OR NEW.supersedes_id IS DISTINCT FROM OLD.supersedes_id
     OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
    RAISE EXCEPTION 'Allergy content is append-only; only verification may be updated'
      USING ERRCODE = 'insufficient_privilege';
  END IF;
  NEW.allergy_id := OLD.allergy_id;
  RETURN NEW;
END $$;

CREATE TRIGGER allergies_verification_only BEFORE UPDATE ON allergies
  FOR EACH ROW EXECUTE FUNCTION app.allow_allergy_verification_only();
CREATE TRIGGER allergies_reject_delete BEFORE DELETE ON allergies
  FOR EACH ROW EXECUTE FUNCTION app.reject_delete();

CREATE TABLE observations (
  observation_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(tenant_id) ON DELETE RESTRICT,
  patient_id uuid NOT NULL,
  encounter_id uuid,
  code varchar(40) NOT NULL,
  value_text text NOT NULL,
  unit varchar(20),
  source_code varchar(10) NOT NULL DEFAULT 'real',
  recorded_by uuid,
  recorded_at timestamptz NOT NULL DEFAULT now(),
  supersedes_id uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT observations_tenant_observation_uq UNIQUE (tenant_id, observation_id),
  CONSTRAINT observations_patient_fk FOREIGN KEY (tenant_id, patient_id)
    REFERENCES patients (tenant_id, patient_id) ON DELETE RESTRICT,
  CONSTRAINT observations_supersedes_fk FOREIGN KEY (tenant_id, supersedes_id)
    REFERENCES observations (tenant_id, observation_id) ON DELETE RESTRICT,
  CONSTRAINT observations_code_chk CHECK (code ~ '^[a-z][a-z0-9_]{1,39}$'),
  CONSTRAINT observations_source_chk CHECK (source_code IN ('real', 'demo')),
  CONSTRAINT observations_value_chk CHECK (length(btrim(value_text)) > 0)
);

CREATE UNIQUE INDEX encounters_tenant_id_uq ON encounters (tenant_id, encounter_id);
ALTER TABLE observations
  ADD CONSTRAINT observations_encounter_fk FOREIGN KEY (tenant_id, encounter_id)
  REFERENCES encounters (tenant_id, encounter_id) ON DELETE RESTRICT;

CREATE INDEX observations_tenant_patient_idx
  ON observations (tenant_id, patient_id, recorded_at DESC);
CREATE INDEX observations_tenant_encounter_idx
  ON observations (tenant_id, encounter_id) WHERE encounter_id IS NOT NULL;
CREATE INDEX observations_tenant_supersedes_idx
  ON observations (tenant_id, supersedes_id) WHERE supersedes_id IS NOT NULL;

CREATE TRIGGER observations_append_only BEFORE UPDATE ON observations
  FOR EACH ROW EXECUTE FUNCTION app.reject_append_only_mutation();
CREATE TRIGGER observations_reject_delete BEFORE DELETE ON observations
  FOR EACH ROW EXECUTE FUNCTION app.reject_delete();

-- Metadata only. Bytes stay in a private S3-compatible bucket; no presigned
-- URL or malware-scan result is synthesized by this migration. Newly registered
-- objects remain 'pending'/'registered' until a real storage worker validates
-- them, and the UI must not present them as downloadable or scanned.
CREATE TABLE file_objects (
  file_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(tenant_id) ON DELETE RESTRICT,
  storage_bucket varchar(120) NOT NULL,
  storage_key varchar(512) NOT NULL,
  mime_type varchar(120) NOT NULL,
  size_bytes bigint NOT NULL,
  checksum_sha256 varchar(64) NOT NULL,
  scan_status varchar(16) NOT NULL DEFAULT 'pending',
  upload_status varchar(16) NOT NULL DEFAULT 'registered',
  uploaded_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT file_objects_tenant_file_uq UNIQUE (tenant_id, file_id),
  CONSTRAINT file_objects_storage_key_uq UNIQUE (storage_key),
  CONSTRAINT file_objects_size_chk CHECK (size_bytes > 0 AND size_bytes <= 10485760),
  CONSTRAINT file_objects_checksum_chk CHECK (checksum_sha256 ~ '^[a-f0-9]{64}$'),
  CONSTRAINT file_objects_scan_chk CHECK (scan_status IN ('pending', 'clean', 'infected', 'failed')),
  CONSTRAINT file_objects_upload_chk CHECK (upload_status IN ('registered', 'uploading', 'complete', 'failed'))
);

CREATE TABLE patient_documents (
  document_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(tenant_id) ON DELETE RESTRICT,
  patient_id uuid NOT NULL,
  file_id uuid NOT NULL,
  category_code varchar(40) NOT NULL,
  title varchar(200) NOT NULL,
  document_date date,
  is_confidential boolean NOT NULL DEFAULT false,
  linked_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT patient_documents_tenant_document_uq UNIQUE (tenant_id, document_id),
  CONSTRAINT patient_documents_patient_fk FOREIGN KEY (tenant_id, patient_id)
    REFERENCES patients (tenant_id, patient_id) ON DELETE RESTRICT,
  CONSTRAINT patient_documents_file_fk FOREIGN KEY (tenant_id, file_id)
    REFERENCES file_objects (tenant_id, file_id) ON DELETE RESTRICT,
  CONSTRAINT patient_documents_category_chk CHECK (category_code IN (
    'lab_report', 'imaging', 'referral', 'discharge_summary', 'consent', 'other'
  )),
  CONSTRAINT patient_documents_title_chk CHECK (length(btrim(title)) > 0)
);

CREATE INDEX patient_documents_tenant_patient_idx
  ON patient_documents (tenant_id, patient_id, created_at DESC);

CREATE TRIGGER patient_documents_append_only BEFORE UPDATE ON patient_documents
  FOR EACH ROW EXECUTE FUNCTION app.reject_append_only_mutation();
CREATE TRIGGER patient_documents_reject_delete BEFORE DELETE ON patient_documents
  FOR EACH ROW EXECUTE FUNCTION app.reject_delete();

ALTER TABLE allergies ENABLE ROW LEVEL SECURITY;
ALTER TABLE allergies FORCE ROW LEVEL SECURITY;
ALTER TABLE observations ENABLE ROW LEVEL SECURITY;
ALTER TABLE observations FORCE ROW LEVEL SECURITY;
ALTER TABLE file_objects ENABLE ROW LEVEL SECURITY;
ALTER TABLE file_objects FORCE ROW LEVEL SECURITY;
ALTER TABLE patient_documents ENABLE ROW LEVEL SECURITY;
ALTER TABLE patient_documents FORCE ROW LEVEL SECURITY;

CREATE POLICY tenant_isolation ON allergies
  FOR ALL TO eyadaty_tenant_role
  USING (tenant_id = app.current_tenant_id())
  WITH CHECK (tenant_id = app.current_tenant_id());
CREATE POLICY tenant_isolation ON observations
  FOR ALL TO eyadaty_tenant_role
  USING (tenant_id = app.current_tenant_id())
  WITH CHECK (tenant_id = app.current_tenant_id());
CREATE POLICY tenant_isolation ON file_objects
  FOR ALL TO eyadaty_tenant_role
  USING (tenant_id = app.current_tenant_id())
  WITH CHECK (tenant_id = app.current_tenant_id());
CREATE POLICY tenant_isolation ON patient_documents
  FOR ALL TO eyadaty_tenant_role
  USING (tenant_id = app.current_tenant_id())
  WITH CHECK (tenant_id = app.current_tenant_id());

GRANT SELECT, INSERT, UPDATE ON allergies TO eyadaty_tenant_role;
GRANT SELECT, INSERT ON observations TO eyadaty_tenant_role;
GRANT SELECT, INSERT ON file_objects TO eyadaty_tenant_role;
GRANT SELECT, INSERT ON patient_documents TO eyadaty_tenant_role;

COMMENT ON TABLE public.allergies IS
  'Tenant-scoped allergy history. Append-only except for the one-time verifier attestation; corrections insert superseding versions.';
COMMENT ON TABLE public.observations IS
  'Tenant-scoped vital observations. source_code distinguishes real measurements from explicitly labelled demo values.';
COMMENT ON TABLE public.file_objects IS
  'Private storage metadata only. No bytes, public URL or fabricated clean-scan result is stored here.';
COMMENT ON TABLE public.patient_documents IS
  'Patient document links to private file objects. Metadata is append-only and never exposes a downloadable URL by itself.';

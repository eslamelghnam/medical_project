-- Phase 3 identity, session, MFA, and patient-portal foundation.
-- Additive only; migrations 0001 and 0002 are not modified.

ALTER TABLE platform_admins
  ADD COLUMN IF NOT EXISTS role_name varchar(40) NOT NULL DEFAULT 'platform_owner';

CREATE TABLE sessions (
  session_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(user_id) ON DELETE CASCADE,
  token_hash text NOT NULL UNIQUE,
  csrf_hash text,
  challenge_hash text UNIQUE,
  scope varchar(20) NOT NULL,
  status varchar(24) NOT NULL DEFAULT 'active',
  active_tenant_id uuid REFERENCES tenants(tenant_id) ON DELETE SET NULL,
  mfa_verified_at timestamptz,
  last_seen_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  absolute_expires_at timestamptz NOT NULL,
  revoked_at timestamptz,
  ip_hash varchar(128),
  user_agent_hash varchar(128),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT sessions_scope_chk CHECK (scope IN ('platform', 'tenant_staff', 'patient_portal')),
  CONSTRAINT sessions_status_chk CHECK (status IN ('pending_mfa', 'active', 'revoked', 'expired')),
  CONSTRAINT sessions_expiry_chk CHECK (expires_at <= absolute_expires_at)
);

CREATE INDEX sessions_user_status_idx ON sessions (user_id, status);
CREATE INDEX sessions_expires_idx ON sessions (expires_at);
CREATE INDEX sessions_active_tenant_idx ON sessions (active_tenant_id) WHERE active_tenant_id IS NOT NULL;

CREATE TABLE mfa_totp (
  user_id uuid PRIMARY KEY REFERENCES users(user_id) ON DELETE CASCADE,
  secret_encrypted text NOT NULL,
  enabled_at timestamptz,
  last_used_step bigint,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE mfa_recovery_codes (
  code_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(user_id) ON DELETE CASCADE,
  code_hash text NOT NULL UNIQUE,
  used_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX mfa_recovery_codes_user_idx ON mfa_recovery_codes (user_id, used_at);

CREATE TABLE portal_otp_codes (
  otp_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  provider_key_hash text NOT NULL,
  code_hash text NOT NULL,
  purpose varchar(32) NOT NULL DEFAULT 'portal_login',
  attempts integer NOT NULL DEFAULT 0,
  expires_at timestamptz NOT NULL,
  consumed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT portal_otp_purpose_chk CHECK (purpose = 'portal_login'),
  CONSTRAINT portal_otp_attempts_chk CHECK (attempts >= 0)
);

CREATE INDEX portal_otp_lookup_idx ON portal_otp_codes (provider_key_hash, created_at DESC);

CREATE TABLE patient_portal_access (
  access_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(tenant_id) ON DELETE RESTRICT,
  patient_id uuid NOT NULL,
  user_id uuid NOT NULL REFERENCES users(user_id) ON DELETE CASCADE,
  relationship_code varchar(32) NOT NULL,
  status varchar(20) NOT NULL DEFAULT 'active',
  granted_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz,
  revoked_at timestamptz,
  verified_by_staff_id uuid REFERENCES users(user_id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT patient_portal_access_relationship_chk
    CHECK (relationship_code IN ('self', 'guardian', 'authorized_representative')),
  CONSTRAINT patient_portal_access_status_chk CHECK (status IN ('active', 'suspended', 'revoked')),
  CONSTRAINT patient_portal_access_verified_chk
    CHECK (status <> 'active' OR verified_by_staff_id IS NOT NULL)
);

CREATE INDEX patient_portal_access_user_idx ON patient_portal_access (user_id, status);
CREATE INDEX patient_portal_access_tenant_patient_idx ON patient_portal_access (tenant_id, patient_id);

ALTER TABLE patient_portal_access ENABLE ROW LEVEL SECURITY;
ALTER TABLE patient_portal_access FORCE ROW LEVEL SECURITY;

CREATE POLICY tenant_portal_access_isolation ON patient_portal_access
  FOR ALL TO eyadaty_tenant_role
  USING (tenant_id = app.current_tenant_id())
  WITH CHECK (tenant_id = app.current_tenant_id());

CREATE TRIGGER sessions_set_updated_at BEFORE UPDATE ON sessions FOR EACH ROW EXECUTE FUNCTION app.set_updated_at();
CREATE TRIGGER mfa_totp_set_updated_at BEFORE UPDATE ON mfa_totp FOR EACH ROW EXECUTE FUNCTION app.set_updated_at();
CREATE TRIGGER portal_access_set_updated_at BEFORE UPDATE ON patient_portal_access FOR EACH ROW EXECUTE FUNCTION app.set_updated_at();

-- The authenticated user id comes from a verified session, never from the request body.
-- SECURITY DEFINER intentionally reads tenant-owned membership rows without a tenant context;
-- the function only exposes active memberships for the supplied user and healthy tenants.
CREATE OR REPLACE FUNCTION app.user_memberships(p_user_id uuid)
RETURNS TABLE (
  membership_id uuid,
  tenant_id uuid,
  role_id uuid,
  branch_id uuid,
  role_name text,
  membership_status text,
  tenant_status text
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
  SELECT m.membership_id, m.tenant_id, m.role_id, m.branch_id, r.name, m.status, t.status
  FROM tenant_memberships m
  JOIN roles r ON r.role_id = m.role_id AND r.scope = 'tenant'
  JOIN tenants t ON t.tenant_id = m.tenant_id
  JOIN users u ON u.user_id = m.user_id
  WHERE m.user_id = p_user_id
    AND m.status = 'active'
    AND u.status = 'active'
    AND t.deleted_at IS NULL
    AND t.status IN ('trial', 'active', 'grace')
$$;

CREATE OR REPLACE FUNCTION app.portal_access(p_user_id uuid)
RETURNS TABLE (
  access_id uuid,
  tenant_id uuid,
  patient_id uuid,
  relationship_code text,
  status text
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
  SELECT a.access_id, a.tenant_id, a.patient_id, a.relationship_code, a.status
  FROM patient_portal_access a
  JOIN users u ON u.user_id = a.user_id
  JOIN tenants t ON t.tenant_id = a.tenant_id
  WHERE a.user_id = p_user_id
    AND a.status = 'active'
    AND a.verified_by_staff_id IS NOT NULL
    AND (a.expires_at IS NULL OR a.expires_at > now())
    AND (a.revoked_at IS NULL)
    AND u.status = 'active'
    AND t.deleted_at IS NULL
    AND t.status IN ('trial', 'active', 'grace')
$$;

REVOKE ALL ON FUNCTION app.user_memberships(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION app.portal_access(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.user_memberships(uuid) TO eyadaty_platform_role;
GRANT EXECUTE ON FUNCTION app.portal_access(uuid) TO eyadaty_platform_role;

GRANT SELECT, INSERT, UPDATE, DELETE ON sessions TO eyadaty_platform_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON mfa_totp TO eyadaty_platform_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON mfa_recovery_codes TO eyadaty_platform_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON portal_otp_codes TO eyadaty_platform_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON patient_portal_access TO eyadaty_tenant_role;

-- System permission catalog. Existing Phase 2 seed rows are extended, never replaced.
INSERT INTO roles (scope, name, description, is_system)
VALUES
  ('platform', 'platform_owner', 'Platform Owner', true),
  ('platform', 'platform_super_admin', 'Super Admin (narrower platform role)', true),
  ('tenant', 'tenant_owner', 'Clinic Owner / Administrator', true),
  ('tenant', 'doctor', 'Doctor', true),
  ('tenant', 'receptionist', 'Receptionist', true),
  ('tenant', 'nurse', 'Nurse (optional role)', true),
  ('tenant', 'accountant', 'Accountant (optional role)', true)
ON CONFLICT (scope, name) DO UPDATE SET is_system = true;

INSERT INTO permissions (code, scope, description)
VALUES
  ('platform.audit.view', 'platform', 'View platform audit trail'),
  ('platform.tenants.view', 'platform', 'View tenants'),
  ('platform.tenants.manage', 'platform', 'Manage tenants'),
  ('platform.plans.view', 'platform', 'View plans'),
  ('platform.plans.manage', 'platform', 'Manage plans'),
  ('platform.subscriptions.view', 'platform', 'View subscriptions'),
  ('platform.subscriptions.manage', 'platform', 'Manage subscriptions'),
  ('platform.payments.view', 'platform', 'View payments'),
  ('platform.payments.manage', 'platform', 'Manage payments'),
  ('platform.support.manage', 'platform', 'Manage support and impersonation'),
  ('tenant.settings.view', 'tenant', 'View tenant settings'),
  ('tenant.settings.manage', 'tenant', 'Manage tenant settings'),
  ('tenant.staff.view', 'tenant', 'View staff'),
  ('tenant.staff.manage', 'tenant', 'Manage staff'),
  ('tenant.doctors.view', 'tenant', 'View doctors'),
  ('tenant.doctors.manage', 'tenant', 'Manage doctors'),
  ('tenant.patients.read', 'tenant', 'Read patients'),
  ('tenant.patients.create', 'tenant', 'Create patients'),
  ('tenant.patients.update', 'tenant', 'Update patients'),
  ('tenant.appointments.read', 'tenant', 'Read appointments'),
  ('tenant.appointments.create', 'tenant', 'Create appointments'),
  ('tenant.appointments.update', 'tenant', 'Update appointments'),
  ('tenant.queue.manage', 'tenant', 'Manage reception queue'),
  ('tenant.encounters.read', 'tenant', 'Read encounters'),
  ('tenant.encounters.create', 'tenant', 'Create encounters'),
  ('tenant.encounters.update', 'tenant', 'Update draft encounters'),
  ('tenant.encounters.sign', 'tenant', 'Sign encounters'),
  ('tenant.diagnoses.manage', 'tenant', 'Manage diagnoses'),
  ('tenant.encounters.support', 'tenant', 'Support encounter workflow'),
  ('tenant.vitals.record', 'tenant', 'Record vitals'),
  ('tenant.prescriptions.read', 'tenant', 'Read prescriptions'),
  ('tenant.prescriptions.create', 'tenant', 'Create prescriptions'),
  ('tenant.prescriptions.sign', 'tenant', 'Sign prescriptions'),
  ('tenant.labs.read', 'tenant', 'Read lab orders and results'),
  ('tenant.labs.order', 'tenant', 'Order lab tests'),
  ('tenant.billing.view', 'tenant', 'View tenant billing'),
  ('tenant.billing.manage', 'tenant', 'Manage tenant billing'),
  ('tenant.invoices.view', 'tenant', 'View invoices'),
  ('tenant.invoices.manage', 'tenant', 'Manage invoices'),
  ('tenant.payments.view', 'tenant', 'View payments'),
  ('tenant.reports.view', 'tenant', 'View reports'),
  ('tenant.reports.financial', 'tenant', 'View financial reports'),
  ('tenant.portal.manage', 'tenant', 'Manage patient portal access'),
  ('tenant.audit.view', 'tenant', 'View tenant audit trail'),
  ('portal.self.read', 'portal', 'Read own portal summary'),
  ('portal.instructions.read', 'portal', 'Read physician instructions'),
  ('portal.prescriptions.read', 'portal', 'Read signed prescriptions'),
  ('portal.labs.read', 'portal', 'Read verified lab results'),
  ('portal.messages.send', 'portal', 'Send portal message'),
  ('portal.billing.read', 'portal', 'Read portal billing')
ON CONFLICT (code) DO NOTHING;

INSERT INTO role_permissions (role_id, permission_id)
SELECT r.role_id, p.permission_id
FROM roles r
CROSS JOIN permissions p
WHERE (r.scope = 'platform' AND r.name = 'platform_owner' AND p.scope = 'platform')
   OR (r.scope = 'platform' AND r.name = 'platform_super_admin' AND p.scope = 'platform'
       AND p.code NOT IN ('platform.payments.manage', 'platform.support.manage'))
   OR (r.scope = 'tenant' AND r.name = 'tenant_owner' AND p.code IN (
        'tenant.settings.view', 'tenant.settings.manage', 'tenant.staff.view', 'tenant.staff.manage',
        'tenant.doctors.view', 'tenant.doctors.manage', 'tenant.patients.read', 'tenant.patients.create',
        'tenant.patients.update', 'tenant.appointments.read', 'tenant.appointments.create',
        'tenant.appointments.update', 'tenant.queue.manage', 'tenant.encounters.read',
        'tenant.billing.view', 'tenant.reports.view', 'tenant.portal.manage', 'tenant.audit.view'))
   OR (r.scope = 'tenant' AND r.name = 'doctor' AND p.code IN (
        'tenant.patients.read', 'tenant.appointments.read', 'tenant.appointments.update',
        'tenant.encounters.read', 'tenant.encounters.create', 'tenant.encounters.update',
        'tenant.encounters.sign', 'tenant.diagnoses.manage', 'tenant.prescriptions.read',
        'tenant.prescriptions.create', 'tenant.prescriptions.sign', 'tenant.labs.read', 'tenant.labs.order'))
   OR (r.scope = 'tenant' AND r.name = 'receptionist' AND p.code IN (
        'tenant.patients.read', 'tenant.patients.create', 'tenant.patients.update',
        'tenant.appointments.read', 'tenant.appointments.create', 'tenant.appointments.update',
        'tenant.queue.manage'))
   OR (r.scope = 'tenant' AND r.name = 'nurse' AND p.code IN (
        'tenant.patients.read', 'tenant.vitals.record', 'tenant.appointments.update', 'tenant.encounters.support'))
   OR (r.scope = 'tenant' AND r.name = 'accountant' AND p.code IN (
        'tenant.billing.view', 'tenant.billing.manage', 'tenant.invoices.view',
        'tenant.invoices.manage', 'tenant.payments.view', 'tenant.reports.financial'))
ON CONFLICT DO NOTHING;

COMMENT ON TABLE sessions IS 'Opaque hashed sessions. Raw tokens are never persisted.';
COMMENT ON FUNCTION app.user_memberships(uuid) IS 'Server-only active tenant membership resolver; user id must come from a verified session.';
COMMENT ON FUNCTION app.portal_access(uuid) IS 'Server-only verified patient portal access resolver; no URL or localStorage patient identity is accepted.';

-- Phase 2 foundation schema. Explicit, reviewed, additive-only migration.
-- No destructive statements are included.

CREATE EXTENSION IF NOT EXISTS citext;
CREATE EXTENSION IF NOT EXISTS pgcrypto;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'eyadaty_tenant_role') THEN
    CREATE ROLE eyadaty_tenant_role NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'eyadaty_platform_role') THEN
    CREATE ROLE eyadaty_platform_role NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS;
  END IF;
END
$$;

CREATE SCHEMA IF NOT EXISTS app;

CREATE OR REPLACE FUNCTION app.current_tenant_id()
RETURNS uuid
LANGUAGE sql
STABLE
AS $$
  SELECT NULLIF(current_setting('app.current_tenant_id', true), '')::uuid
$$;

CREATE OR REPLACE FUNCTION app.set_updated_at()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END
$$;

CREATE TABLE users (
  user_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  primary_email citext,
  primary_phone_e164 varchar(20),
  full_name text NOT NULL,
  preferred_locale varchar(10) NOT NULL DEFAULT 'ar',
  status varchar(20) NOT NULL DEFAULT 'active',
  email_verified_at timestamptz,
  phone_verified_at timestamptz,
  mfa_enabled_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT users_email_uq UNIQUE (primary_email),
  CONSTRAINT users_phone_uq UNIQUE (primary_phone_e164),
  CONSTRAINT users_status_chk CHECK (status IN ('active', 'suspended', 'locked'))
);

CREATE TABLE identities (
  identity_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(user_id) ON DELETE CASCADE,
  provider varchar(20) NOT NULL,
  provider_key text,
  password_hash text,
  password_changed_at timestamptz,
  failed_attempts integer NOT NULL DEFAULT 0,
  locked_until timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT identities_provider_chk CHECK (provider IN ('password', 'otp', 'external')),
  CONSTRAINT identities_provider_key_uq UNIQUE (provider, provider_key)
);

CREATE TABLE platform_admins (
  platform_admin_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(user_id) ON DELETE RESTRICT,
  status varchar(20) NOT NULL DEFAULT 'active',
  grant_reason text NOT NULL,
  granted_by_admin_id uuid REFERENCES platform_admins(platform_admin_id),
  mfa_required boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT platform_admins_user_uq UNIQUE (user_id),
  CONSTRAINT platform_admins_status_chk CHECK (status IN ('active', 'suspended'))
);

CREATE TABLE tenants (
  tenant_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  display_name text NOT NULL,
  slug citext NOT NULL,
  default_timezone varchar(64) NOT NULL DEFAULT 'Asia/Riyadh',
  default_currency char(3) NOT NULL DEFAULT 'SAR',
  status varchar(20) NOT NULL DEFAULT 'trial',
  country_code char(2),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  deleted_at timestamptz,
  CONSTRAINT tenants_slug_uq UNIQUE (slug),
  CONSTRAINT tenants_status_chk CHECK (status IN ('trial', 'active', 'grace', 'suspended', 'expired', 'closed')),
  CONSTRAINT tenants_currency_chk CHECK (default_currency ~ '^[A-Z]{3}$')
);

CREATE TABLE branches (
  branch_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(tenant_id) ON DELETE RESTRICT,
  name text NOT NULL,
  address text,
  phone varchar(20),
  is_main boolean NOT NULL DEFAULT false,
  status varchar(20) NOT NULL DEFAULT 'active',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid,
  updated_by uuid,
  deleted_at timestamptz,
  CONSTRAINT branches_status_chk CHECK (status IN ('active', 'closed'))
);

CREATE TABLE departments (
  department_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(tenant_id) ON DELETE RESTRICT,
  branch_id uuid REFERENCES branches(branch_id) ON DELETE SET NULL,
  name text NOT NULL,
  status varchar(20) NOT NULL DEFAULT 'active',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid,
  updated_by uuid,
  deleted_at timestamptz,
  CONSTRAINT departments_status_chk CHECK (status IN ('active', 'closed'))
);

CREATE TABLE roles (
  role_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  scope varchar(20) NOT NULL,
  name text NOT NULL,
  description text,
  is_system boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT roles_scope_name_uq UNIQUE (scope, name),
  CONSTRAINT roles_scope_chk CHECK (scope IN ('platform', 'tenant'))
);

CREATE TABLE permissions (
  permission_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code text NOT NULL,
  scope varchar(20) NOT NULL,
  description text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT permissions_code_uq UNIQUE (code),
  CONSTRAINT permissions_scope_chk CHECK (scope IN ('platform', 'tenant', 'portal'))
);

CREATE TABLE role_permissions (
  role_id uuid NOT NULL REFERENCES roles(role_id) ON DELETE CASCADE,
  permission_id uuid NOT NULL REFERENCES permissions(permission_id) ON DELETE CASCADE,
  PRIMARY KEY (role_id, permission_id)
);

CREATE TABLE tenant_memberships (
  membership_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(tenant_id) ON DELETE RESTRICT,
  user_id uuid NOT NULL REFERENCES users(user_id) ON DELETE RESTRICT,
  role_id uuid NOT NULL REFERENCES roles(role_id) ON DELETE RESTRICT,
  branch_id uuid REFERENCES branches(branch_id) ON DELETE SET NULL,
  status varchar(20) NOT NULL DEFAULT 'invited',
  invited_by uuid REFERENCES users(user_id) ON DELETE SET NULL,
  accepted_at timestamptz,
  revoked_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT tenant_memberships_status_chk CHECK (status IN ('invited', 'active', 'suspended'))
);

CREATE TABLE user_permission_overrides (
  override_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(tenant_id) ON DELETE RESTRICT,
  user_id uuid NOT NULL REFERENCES users(user_id) ON DELETE RESTRICT,
  permission_id uuid NOT NULL REFERENCES permissions(permission_id) ON DELETE RESTRICT,
  effect varchar(10) NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid,
  CONSTRAINT user_permission_overrides_uq UNIQUE (tenant_id, user_id, permission_id),
  CONSTRAINT user_permission_overrides_effect_chk CHECK (effect IN ('grant', 'deny'))
);

CREATE TABLE clinic_settings (
  setting_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(tenant_id) ON DELETE RESTRICT,
  branch_id uuid REFERENCES branches(branch_id) ON DELETE CASCADE,
  settings_json jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT clinic_settings_branch_uq UNIQUE (tenant_id, branch_id)
);

CREATE TABLE audit_logs (
  audit_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(tenant_id) ON DELETE RESTRICT,
  user_id uuid REFERENCES users(user_id) ON DELETE SET NULL,
  action text NOT NULL,
  entity_type varchar(80) NOT NULL,
  entity_id uuid,
  patient_id uuid,
  before_json jsonb,
  after_json jsonb,
  reason text,
  request_id varchar(128),
  ip_hash varchar(128),
  user_agent_hash varchar(128),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE platform_audit_logs (
  audit_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  admin_id uuid REFERENCES platform_admins(platform_admin_id) ON DELETE SET NULL,
  action text NOT NULL,
  target_type varchar(80) NOT NULL,
  target_id text,
  reason text,
  before_json jsonb,
  after_json jsonb,
  ip_hash varchar(128),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX branches_tenant_name_uq ON branches (tenant_id, name) WHERE deleted_at IS NULL;
CREATE UNIQUE INDEX departments_tenant_name_uq ON departments (tenant_id, name) WHERE deleted_at IS NULL;
CREATE UNIQUE INDEX tenant_memberships_active_uq ON tenant_memberships (tenant_id, user_id) WHERE status = 'active';
CREATE UNIQUE INDEX clinic_settings_global_uq ON clinic_settings (tenant_id) WHERE branch_id IS NULL;
CREATE INDEX branches_tenant_idx ON branches (tenant_id);
CREATE INDEX departments_tenant_idx ON departments (tenant_id);
CREATE INDEX tenant_memberships_user_idx ON tenant_memberships (user_id, status);
CREATE INDEX tenant_memberships_tenant_role_idx ON tenant_memberships (tenant_id, role_id);
CREATE INDEX user_permission_overrides_tenant_user_idx ON user_permission_overrides (tenant_id, user_id);
CREATE INDEX audit_logs_tenant_created_idx ON audit_logs (tenant_id, created_at DESC);
CREATE INDEX audit_logs_tenant_patient_idx ON audit_logs (tenant_id, patient_id, created_at DESC);
CREATE INDEX platform_audit_logs_admin_created_idx ON platform_audit_logs (admin_id, created_at DESC);

CREATE TRIGGER users_set_updated_at BEFORE UPDATE ON users FOR EACH ROW EXECUTE FUNCTION app.set_updated_at();
CREATE TRIGGER identities_set_updated_at BEFORE UPDATE ON identities FOR EACH ROW EXECUTE FUNCTION app.set_updated_at();
CREATE TRIGGER platform_admins_set_updated_at BEFORE UPDATE ON platform_admins FOR EACH ROW EXECUTE FUNCTION app.set_updated_at();
CREATE TRIGGER tenants_set_updated_at BEFORE UPDATE ON tenants FOR EACH ROW EXECUTE FUNCTION app.set_updated_at();
CREATE TRIGGER branches_set_updated_at BEFORE UPDATE ON branches FOR EACH ROW EXECUTE FUNCTION app.set_updated_at();
CREATE TRIGGER departments_set_updated_at BEFORE UPDATE ON departments FOR EACH ROW EXECUTE FUNCTION app.set_updated_at();
CREATE TRIGGER roles_set_updated_at BEFORE UPDATE ON roles FOR EACH ROW EXECUTE FUNCTION app.set_updated_at();
CREATE TRIGGER permissions_set_updated_at BEFORE UPDATE ON permissions FOR EACH ROW EXECUTE FUNCTION app.set_updated_at();
CREATE TRIGGER tenant_memberships_set_updated_at BEFORE UPDATE ON tenant_memberships FOR EACH ROW EXECUTE FUNCTION app.set_updated_at();
CREATE TRIGGER user_permission_overrides_set_updated_at BEFORE UPDATE ON user_permission_overrides FOR EACH ROW EXECUTE FUNCTION app.set_updated_at();
CREATE TRIGGER clinic_settings_set_updated_at BEFORE UPDATE ON clinic_settings FOR EACH ROW EXECUTE FUNCTION app.set_updated_at();

COMMENT ON FUNCTION app.current_tenant_id() IS 'Transaction-scoped tenant identifier; NULL means no tenant context.';
COMMENT ON TABLE audit_logs IS 'Append-only tenant audit log. Application role has INSERT and SELECT only.';
COMMENT ON TABLE platform_audit_logs IS 'Append-only platform audit log. Platform role has INSERT and SELECT only.';

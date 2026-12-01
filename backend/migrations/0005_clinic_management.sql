-- Phase 5: tenant clinic profile, branch/department identifiers, doctor profiles,
-- and controlled staff activation. Additive only; no down migration.

ALTER TABLE branches ADD COLUMN code text;
UPDATE branches SET code = 'MAIN' WHERE is_main = true AND code IS NULL;
CREATE UNIQUE INDEX branches_tenant_code_uq ON branches (tenant_id, lower(code))
  WHERE deleted_at IS NULL AND code IS NOT NULL;
CREATE UNIQUE INDEX branches_tenant_name_ci_uq ON branches (tenant_id, lower(name))
  WHERE deleted_at IS NULL;

ALTER TABLE departments ADD COLUMN description text;
CREATE UNIQUE INDEX IF NOT EXISTS departments_tenant_name_uq ON departments (tenant_id, name);
CREATE UNIQUE INDEX departments_tenant_branch_name_ci_uq ON departments (
  tenant_id,
  coalesce(branch_id, '00000000-0000-0000-0000-000000000000'::uuid),
  lower(name)
) WHERE deleted_at IS NULL;

ALTER TABLE tenant_memberships ADD COLUMN department_id uuid REFERENCES departments(department_id) ON DELETE SET NULL;
ALTER TABLE tenant_memberships ADD COLUMN job_title text;
CREATE INDEX tenant_memberships_department_idx ON tenant_memberships (tenant_id, department_id);

ALTER TABLE account_activations ADD COLUMN invited_by_user_id uuid REFERENCES users(user_id) ON DELETE SET NULL;
ALTER TABLE account_activations DROP CONSTRAINT account_activations_purpose_chk;
ALTER TABLE account_activations ADD CONSTRAINT account_activations_purpose_chk
  CHECK (purpose IN ('tenant_owner_activation', 'tenant_staff_activation'));

CREATE TABLE doctors (
  doctor_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(tenant_id) ON DELETE RESTRICT,
  user_id uuid REFERENCES users(user_id) ON DELETE SET NULL,
  branch_id uuid REFERENCES branches(branch_id) ON DELETE SET NULL,
  department_id uuid REFERENCES departments(department_id) ON DELETE SET NULL,
  license_number varchar(80),
  display_name text NOT NULL,
  bio text,
  status varchar(20) NOT NULL DEFAULT 'active',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid,
  updated_by uuid,
  deleted_at timestamptz,
  CONSTRAINT doctors_status_chk CHECK (status IN ('active', 'inactive'))
);

CREATE UNIQUE INDEX doctors_tenant_license_uq ON doctors (tenant_id, lower(license_number))
  WHERE deleted_at IS NULL AND license_number IS NOT NULL;
CREATE UNIQUE INDEX doctors_tenant_user_uq ON doctors (tenant_id, user_id)
  WHERE deleted_at IS NULL AND user_id IS NOT NULL;
CREATE INDEX doctors_tenant_idx ON doctors (tenant_id, status, created_at DESC);
CREATE INDEX doctors_tenant_branch_idx ON doctors (tenant_id, branch_id);

ALTER TABLE doctors ENABLE ROW LEVEL SECURITY;
ALTER TABLE doctors FORCE ROW LEVEL SECURITY;

CREATE POLICY tenant_doctors_isolation ON doctors
  FOR ALL TO eyadaty_tenant_role
  USING (tenant_id = app.current_tenant_id())
  WITH CHECK (tenant_id = app.current_tenant_id());

CREATE TRIGGER doctors_set_updated_at BEFORE UPDATE ON doctors
  FOR EACH ROW EXECUTE FUNCTION app.set_updated_at();

REVOKE ALL ON doctors FROM PUBLIC;
GRANT SELECT, INSERT, UPDATE, DELETE ON doctors TO eyadaty_tenant_role;

COMMENT ON TABLE doctors IS 'Tenant-scoped doctor directory; clinical records remain outside Phase 5.';
COMMENT ON COLUMN branches.code IS 'Tenant-unique branch identifier; the provisioned main branch uses MAIN.';

-- Keeps the Phase 4 atomic tenant provisioning path aligned with the new branch code.
CREATE OR REPLACE FUNCTION app.platform_create_tenant_base(
  p_display_name text,
  p_slug text,
  p_timezone varchar,
  p_currency char,
  p_country char,
  p_admin_id uuid,
  p_reason text
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_tenant_id uuid;
BEGIN
  IF length(trim(p_display_name)) < 2 OR length(trim(p_display_name)) > 200 THEN
    RAISE EXCEPTION 'Invalid tenant display name';
  END IF;
  IF length(trim(p_reason)) < 8 THEN
    RAISE EXCEPTION 'A lifecycle reason is required';
  END IF;

  INSERT INTO tenants (display_name, slug, default_timezone, default_currency, status, country_code)
  VALUES (trim(p_display_name), lower(trim(p_slug)), p_timezone, p_currency, 'trial', p_country)
  RETURNING tenant_id INTO v_tenant_id;

  INSERT INTO branches (tenant_id, name, code, is_main, status, created_by, updated_by)
  VALUES (v_tenant_id, 'الفرع الرئيسي', 'MAIN', true, 'active', p_admin_id, p_admin_id);

  INSERT INTO clinic_settings (tenant_id, settings_json)
  VALUES (v_tenant_id, '{"timezone": "Asia/Riyadh", "currency": "SAR"}'::jsonb);

  INSERT INTO tenant_status_history (tenant_id, from_status, to_status, reason, actor_admin_id)
  VALUES (v_tenant_id, NULL, 'trial', p_reason, p_admin_id);

  RETURN v_tenant_id;
END
$$;

-- Updates only the clinic-controlled tenant profile fields. The caller must hold
-- tenant.settings.manage through an active membership in the transaction tenant.
CREATE OR REPLACE FUNCTION app.tenant_update_profile(
  p_tenant_id uuid,
  p_display_name text,
  p_timezone varchar,
  p_currency char,
  p_country char,
  p_actor_id uuid,
  p_reason text
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_actor_tenant uuid;
BEGIN
  IF app.current_tenant_id() IS NULL OR app.current_tenant_id() <> p_tenant_id THEN
    RAISE EXCEPTION 'Invalid tenant context';
  END IF;
  IF length(trim(p_reason)) < 8 THEN
    RAISE EXCEPTION 'A lifecycle reason is required';
  END IF;

  SELECT m.tenant_id INTO v_actor_tenant
  FROM tenant_memberships m
  JOIN roles r ON r.role_id = m.role_id AND r.scope = 'tenant'
  JOIN role_permissions rp ON rp.role_id = r.role_id
  JOIN permissions p ON p.permission_id = rp.permission_id AND p.code = 'tenant.settings.manage'
  WHERE m.user_id = p_actor_id AND m.tenant_id = p_tenant_id AND m.status = 'active';
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Tenant settings permission is required';
  END IF;

  UPDATE tenants
     SET display_name = trim(p_display_name),
         default_timezone = p_timezone,
         default_currency = p_currency,
         country_code = p_country,
         updated_at = now()
   WHERE tenant_id = p_tenant_id AND deleted_at IS NULL;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Tenant not found';
  END IF;
END
$$;

-- Stores a one-time staff activation hash only after verifying the inviting
-- membership. No temporary password or plaintext token is persisted.
CREATE OR REPLACE FUNCTION app.tenant_create_staff_activation(
  p_tenant_id uuid,
  p_user_id uuid,
  p_token_hash text,
  p_expires_at timestamptz,
  p_invited_by uuid
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_activation_id uuid;
BEGIN
  IF app.current_tenant_id() IS NULL OR app.current_tenant_id() <> p_tenant_id THEN
    RAISE EXCEPTION 'Invalid tenant context';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM tenant_memberships m
    JOIN roles r ON r.role_id = m.role_id AND r.scope = 'tenant'
    JOIN role_permissions rp ON rp.role_id = r.role_id
    JOIN permissions p ON p.permission_id = rp.permission_id AND p.code = 'tenant.staff.manage'
    WHERE m.user_id = p_invited_by AND m.tenant_id = p_tenant_id AND m.status = 'active'
  ) THEN
    RAISE EXCEPTION 'Tenant staff permission is required';
  END IF;

  IF EXISTS (SELECT 1 FROM tenant_memberships WHERE tenant_id = p_tenant_id AND user_id = p_user_id) THEN
    RAISE EXCEPTION 'The user already has a membership for this tenant';
  END IF;

  IF EXISTS (
    SELECT 1 FROM account_activations
     WHERE user_id = p_user_id AND consumed_at IS NULL AND expires_at > now()
  ) THEN
    RAISE EXCEPTION 'An active invitation already exists for this user';
  END IF;

  INSERT INTO account_activations (
    tenant_id, user_id, token_hash, purpose, expires_at, invited_by_user_id
  )
  VALUES (p_tenant_id, p_user_id, p_token_hash, 'tenant_staff_activation', p_expires_at, p_invited_by)
  RETURNING activation_id INTO v_activation_id;

  RETURN v_activation_id;
END
$$;

-- Public activation redemption uses only the hash of the one-time token.
CREATE OR REPLACE FUNCTION app.tenant_consume_staff_activation(p_token_hash text)
RETURNS TABLE (activation_id uuid, tenant_id uuid, user_id uuid)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_row record;
BEGIN
  UPDATE account_activations
     SET consumed_at = now()
   WHERE token_hash = p_token_hash
     AND purpose = 'tenant_staff_activation'
     AND consumed_at IS NULL
     AND expires_at > now()
  RETURNING account_activations.activation_id, account_activations.tenant_id, account_activations.user_id INTO v_row;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Invalid or expired staff activation token';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM tenant_memberships m
     WHERE m.tenant_id = v_row.tenant_id AND m.user_id = v_row.user_id AND m.status = 'invited'
  ) THEN
    RAISE EXCEPTION 'No invited membership found for activation';
  END IF;

  INSERT INTO audit_logs (tenant_id, user_id, action, entity_type, entity_id, reason)
  SELECT v_row.tenant_id, v_row.user_id, 'staff_activated', 'membership', m.membership_id,
         'Activation token redeemed by invitee'
  FROM tenant_memberships m
  WHERE m.tenant_id = v_row.tenant_id AND m.user_id = v_row.user_id;

  RETURN QUERY SELECT v_row.activation_id, v_row.tenant_id, v_row.user_id;
END
$$;

CREATE OR REPLACE FUNCTION app.tenant_activate_staff_membership(p_tenant_id uuid, p_user_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
BEGIN
  UPDATE tenant_memberships
     SET status = 'active', accepted_at = now(), revoked_at = NULL, updated_at = now()
   WHERE tenant_id = p_tenant_id AND user_id = p_user_id AND status = 'invited';
  IF NOT FOUND THEN
    RAISE EXCEPTION 'No invited staff membership found for activation';
  END IF;

  UPDATE users SET status = 'active' WHERE user_id = p_user_id AND status <> 'active';
END
$$;

-- Revokes only sessions whose verified active tenant is the revoked tenant.
CREATE OR REPLACE FUNCTION app.tenant_revoke_user_sessions(p_tenant_id uuid, p_user_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
BEGIN
  UPDATE sessions
     SET status = 'revoked', revoked_at = now(), token_hash = 'revoked:' || session_id::text
   WHERE user_id = p_user_id AND active_tenant_id = p_tenant_id AND status <> 'revoked';
END
$$;

REVOKE ALL ON FUNCTION
  app.tenant_update_profile(uuid, text, varchar, char, char, uuid, text),
  app.tenant_create_staff_activation(uuid, uuid, text, timestamptz, uuid),
  app.tenant_consume_staff_activation(text),
  app.tenant_activate_staff_membership(uuid, uuid),
  app.tenant_revoke_user_sessions(uuid, uuid) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION
  app.tenant_update_profile(uuid, text, varchar, char, char, uuid, text),
  app.tenant_create_staff_activation(uuid, uuid, text, timestamptz, uuid)
  TO eyadaty_tenant_role;

GRANT EXECUTE ON FUNCTION
  app.tenant_consume_staff_activation(text),
  app.tenant_activate_staff_membership(uuid, uuid),
  app.tenant_revoke_user_sessions(uuid, uuid)
  TO eyadaty_platform_role;

COMMENT ON FUNCTION app.tenant_consume_staff_activation(text) IS 'Consumes a one-time staff activation hash; no plaintext token is stored.';

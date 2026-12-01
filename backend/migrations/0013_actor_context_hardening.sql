-- Focused security remediation. Forward-only; earlier migrations are never edited.
-- Platform SECURITY DEFINER writes now require a transaction-local admin identity
-- set by the verified session, instead of trusting the caller-supplied admin id.

CREATE OR REPLACE FUNCTION app.current_admin_id()
RETURNS uuid
LANGUAGE sql
STABLE
SET search_path = pg_catalog, public
AS $$
  SELECT NULLIF(coalesce(current_setting('app.current_admin_id', true), ''), '')::uuid
$$;

COMMENT ON FUNCTION app.current_admin_id() IS
  'Verified platform admin id for the current transaction; set from the authenticated session, never from request input.';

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
  IF p_admin_id IS DISTINCT FROM app.current_admin_id()
     OR NOT EXISTS (
       SELECT 1 FROM platform_admins
        WHERE platform_admin_id = p_admin_id AND status = 'active'
     ) THEN
    RAISE EXCEPTION 'Platform admin context is required'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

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

CREATE OR REPLACE FUNCTION app.platform_provision_owner_membership(
  p_tenant_id uuid,
  p_user_id uuid,
  p_admin_id uuid,
  p_reason text
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_role_id uuid;
  v_membership_id uuid;
  v_tenant_status varchar;
  v_inviter_user_id uuid;
BEGIN
  IF p_admin_id IS DISTINCT FROM app.current_admin_id()
     OR NOT EXISTS (
       SELECT 1 FROM platform_admins
        WHERE platform_admin_id = p_admin_id AND status = 'active'
     ) THEN
    RAISE EXCEPTION 'Platform admin context is required'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  IF length(trim(p_reason)) < 8 THEN
    RAISE EXCEPTION 'A provisioning reason is required';
  END IF;

  SELECT t.status INTO v_tenant_status FROM tenants t
   WHERE t.tenant_id = p_tenant_id AND t.deleted_at IS NULL;
  IF NOT FOUND OR v_tenant_status IN ('suspended', 'expired', 'closed') THEN
    RAISE EXCEPTION 'Tenant is not available for owner provisioning';
  END IF;

  SELECT role_id INTO v_role_id FROM roles
   WHERE scope = 'tenant' AND name = 'tenant_owner';
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Tenant owner role is missing';
  END IF;

  IF EXISTS (
    SELECT 1 FROM tenant_memberships m
     WHERE m.tenant_id = p_tenant_id AND m.user_id = p_user_id
  ) THEN
    RAISE EXCEPTION 'The user already has a membership for this tenant';
  END IF;

  SELECT user_id INTO v_inviter_user_id FROM platform_admins
   WHERE platform_admin_id = p_admin_id AND status = 'active';
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Inviting platform administrator is missing or inactive';
  END IF;

  INSERT INTO tenant_memberships (tenant_id, user_id, role_id, status, invited_by, created_at, updated_at)
  VALUES (p_tenant_id, p_user_id, v_role_id, 'invited', v_inviter_user_id, now(), now())
  RETURNING membership_id INTO v_membership_id;

  RETURN v_membership_id;
END
$$;

CREATE OR REPLACE FUNCTION app.platform_set_user_status(
  p_user_id uuid,
  p_status varchar,
  p_reason text,
  p_admin_id uuid
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
BEGIN
  IF p_admin_id IS DISTINCT FROM app.current_admin_id()
     OR NOT EXISTS (
       SELECT 1 FROM platform_admins
        WHERE platform_admin_id = p_admin_id AND status = 'active'
     ) THEN
    RAISE EXCEPTION 'Platform admin context is required'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  IF p_status NOT IN ('active', 'suspended') THEN
    RAISE EXCEPTION 'Invalid account status';
  END IF;
  IF length(trim(p_reason)) < 8 THEN
    RAISE EXCEPTION 'A status-change reason is required';
  END IF;
  IF p_admin_id = p_user_id THEN
    RAISE EXCEPTION 'Self-suspension is not allowed';
  END IF;
  IF p_status = 'suspended' AND EXISTS (
    SELECT 1 FROM platform_admins pa
     WHERE pa.user_id = p_user_id AND pa.status = 'active' AND pa.role_name = 'platform_owner'
  ) THEN
    RAISE EXCEPTION 'The critical Platform Owner account cannot be suspended';
  END IF;

  UPDATE users SET status = p_status WHERE user_id = p_user_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'User not found';
  END IF;
END
$$;

COMMENT ON FUNCTION app.platform_create_tenant_base(text, text, varchar, char, char, uuid, text) IS
  'Platform-only tenant provisioning; requires the verified transaction admin context.';
COMMENT ON FUNCTION app.platform_provision_owner_membership(uuid, uuid, uuid, text) IS
  'Platform-only owner provisioning; requires the verified transaction admin context.';
COMMENT ON FUNCTION app.platform_set_user_status(uuid, varchar, text, uuid) IS
  'Platform-only account status write; requires the verified transaction admin context.';

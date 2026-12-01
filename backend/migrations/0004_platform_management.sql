-- Phase 4 platform management. Additive only; earlier migrations are unchanged.
-- Runtime roles remain NOLOGIN, NOSUPERUSER, NOBYPASSRLS. Controlled SECURITY DEFINER
-- functions expose only the platform-owned membership operations required here.

CREATE TABLE subscription_plans (
  plan_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code varchar(64) NOT NULL,
  name text NOT NULL,
  description text,
  billing_interval varchar(16) NOT NULL DEFAULT 'monthly',
  price_minor bigint NOT NULL DEFAULT 0,
  currency_code char(3) NOT NULL DEFAULT 'SAR',
  trial_days integer NOT NULL DEFAULT 14,
  features_json jsonb NOT NULL DEFAULT '[]'::jsonb,
  limits_json jsonb NOT NULL DEFAULT '{}'::jsonb,
  status varchar(16) NOT NULL DEFAULT 'active',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT subscription_plans_code_chk CHECK (code ~ '^[a-z0-9][a-z0-9_-]{2,63}$'),
  CONSTRAINT subscription_plans_name_chk CHECK (length(trim(name)) BETWEEN 2 AND 160),
  CONSTRAINT subscription_plans_interval_chk CHECK (billing_interval IN ('monthly', 'yearly')),
  CONSTRAINT subscription_plans_price_chk CHECK (price_minor >= 0),
  CONSTRAINT subscription_plans_currency_chk CHECK (currency_code ~ '^[A-Z]{3}$'),
  CONSTRAINT subscription_plans_trial_chk CHECK (trial_days BETWEEN 0 AND 365),
  CONSTRAINT subscription_plans_status_chk CHECK (status IN ('active', 'archived'))
);

CREATE UNIQUE INDEX subscription_plans_code_uq ON subscription_plans (lower(code));
CREATE INDEX subscription_plans_status_idx ON subscription_plans (status, name);

CREATE TABLE tenant_subscriptions (
  subscription_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(tenant_id) ON DELETE RESTRICT,
  plan_id uuid NOT NULL REFERENCES subscription_plans(plan_id) ON DELETE RESTRICT,
  status varchar(20) NOT NULL,
  starts_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  reason text,
  previous_subscription_id uuid REFERENCES tenant_subscriptions(subscription_id) ON DELETE SET NULL,
  created_by_admin_id uuid REFERENCES platform_admins(platform_admin_id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT tenant_subscriptions_status_chk
    CHECK (status IN ('trial', 'active', 'grace', 'suspended', 'expired', 'cancelled')),
  CONSTRAINT tenant_subscriptions_window_chk CHECK (expires_at > starts_at),
  CONSTRAINT tenant_subscriptions_reason_chk CHECK (reason IS NULL OR length(trim(reason)) >= 8)
);

CREATE UNIQUE INDEX tenant_subscriptions_current_uq
  ON tenant_subscriptions (tenant_id) WHERE status IN ('trial', 'active', 'grace');
CREATE INDEX tenant_subscriptions_tenant_created_idx ON tenant_subscriptions (tenant_id, created_at DESC);
CREATE INDEX tenant_subscriptions_status_expires_idx ON tenant_subscriptions (status, expires_at);

CREATE TABLE subscription_history (
  history_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  subscription_id uuid REFERENCES tenant_subscriptions(subscription_id) ON DELETE SET NULL,
  tenant_id uuid NOT NULL REFERENCES tenants(tenant_id) ON DELETE RESTRICT,
  plan_id uuid REFERENCES subscription_plans(plan_id) ON DELETE SET NULL,
  action text NOT NULL,
  from_status varchar(20),
  to_status varchar(20),
  reason text NOT NULL,
  actor_admin_id uuid REFERENCES platform_admins(platform_admin_id) ON DELETE SET NULL,
  before_json jsonb,
  after_json jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX subscription_history_tenant_idx ON subscription_history (tenant_id, created_at DESC);
CREATE INDEX subscription_history_subscription_idx ON subscription_history (subscription_id, created_at DESC);

CREATE TABLE tenant_status_history (
  history_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(tenant_id) ON DELETE RESTRICT,
  from_status varchar(20),
  to_status varchar(20) NOT NULL,
  reason text NOT NULL,
  actor_admin_id uuid REFERENCES platform_admins(platform_admin_id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX tenant_status_history_tenant_idx ON tenant_status_history (tenant_id, created_at DESC);

CREATE TABLE account_activations (
  activation_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(tenant_id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES users(user_id) ON DELETE CASCADE,
  token_hash text NOT NULL UNIQUE,
  purpose varchar(32) NOT NULL DEFAULT 'tenant_owner_activation',
  expires_at timestamptz NOT NULL,
  consumed_at timestamptz,
  invited_by_admin_id uuid REFERENCES platform_admins(platform_admin_id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT account_activations_purpose_chk CHECK (purpose = 'tenant_owner_activation')
);

CREATE INDEX account_activations_user_idx ON account_activations (user_id, created_at DESC);

CREATE TRIGGER subscription_plans_set_updated_at BEFORE UPDATE ON subscription_plans
  FOR EACH ROW EXECUTE FUNCTION app.set_updated_at();
CREATE TRIGGER tenant_subscriptions_set_updated_at BEFORE UPDATE ON tenant_subscriptions
  FOR EACH ROW EXECUTE FUNCTION app.set_updated_at();

REVOKE ALL ON subscription_plans, tenant_subscriptions, subscription_history,
  tenant_status_history, account_activations FROM PUBLIC;

GRANT SELECT, INSERT, UPDATE ON subscription_plans TO eyadaty_platform_role;
GRANT SELECT, INSERT, UPDATE ON tenant_subscriptions TO eyadaty_platform_role;
GRANT SELECT, INSERT ON subscription_history TO eyadaty_platform_role;
GRANT SELECT, INSERT ON tenant_status_history TO eyadaty_platform_role;
GRANT SELECT, INSERT, UPDATE ON account_activations TO eyadaty_platform_role;

-- Platform-only permissions for user administration.
INSERT INTO permissions (code, scope, description)
VALUES
  ('platform.users.view', 'platform', 'View platform and tenant accounts'),
  ('platform.users.manage', 'platform', 'Manage platform and tenant account status')
ON CONFLICT (code) DO NOTHING;

INSERT INTO role_permissions (role_id, permission_id)
SELECT r.role_id, p.permission_id
FROM roles r
CROSS JOIN permissions p
WHERE r.scope = 'platform'
  AND r.name IN ('platform_owner', 'platform_super_admin')
  AND p.code IN ('platform.users.view', 'platform.users.manage')
ON CONFLICT DO NOTHING;

-- Creates the tenant, its main branch, and default settings atomically.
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

  INSERT INTO branches (tenant_id, name, is_main, status, created_by, updated_by)
  VALUES (v_tenant_id, 'الفرع الرئيسي', true, 'active', p_admin_id, p_admin_id);

  INSERT INTO clinic_settings (tenant_id, settings_json)
  VALUES (v_tenant_id, '{"timezone": "Asia/Riyadh", "currency": "SAR"}'::jsonb);

  INSERT INTO tenant_status_history (tenant_id, from_status, to_status, reason, actor_admin_id)
  VALUES (v_tenant_id, NULL, 'trial', p_reason, p_admin_id);

  RETURN v_tenant_id;
END
$$;

-- Creates a tenant owner membership only from a verified platform-admin action.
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

  SELECT user_id INTO v_inviter_user_id FROM platform_admins WHERE platform_admin_id = p_admin_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Inviting platform administrator is missing';
  END IF;

  INSERT INTO tenant_memberships (tenant_id, user_id, role_id, status, invited_by, created_at, updated_at)
  VALUES (p_tenant_id, p_user_id, v_role_id, 'invited', v_inviter_user_id, now(), now())
  RETURNING membership_id INTO v_membership_id;

  RETURN v_membership_id;
END
$$;

-- Activates the membership only after the one-time activation token is redeemed.
CREATE OR REPLACE FUNCTION app.platform_activate_owner_membership(p_user_id uuid, p_tenant_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
BEGIN
  UPDATE tenant_memberships
     SET status = 'active', accepted_at = now(), updated_at = now()
   WHERE tenant_id = p_tenant_id AND user_id = p_user_id AND status = 'invited';
  IF NOT FOUND THEN
    RAISE EXCEPTION 'No invited owner membership found for activation';
  END IF;

  UPDATE users SET status = 'active' WHERE user_id = p_user_id AND status <> 'active';
END
$$;

-- Safe platform-side account listing. No credential, token, or MFA secret columns are exposed.
CREATE OR REPLACE FUNCTION app.platform_list_users(
  p_search text,
  p_scope text,
  p_status text,
  p_tenant_id uuid,
  p_limit integer,
  p_offset integer
)
RETURNS TABLE (
  user_id uuid,
  full_name text,
  primary_email citext,
  primary_phone_e164 varchar,
  status varchar,
  mfa_enabled boolean,
  scope text,
  platform_role_name varchar,
  tenant_count integer,
  created_at timestamptz,
  total_count bigint
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
  WITH scoped AS (
    SELECT u.user_id, u.full_name, u.primary_email, u.primary_phone_e164, u.status,
           (u.mfa_enabled_at IS NOT NULL) AS mfa_enabled,
           CASE WHEN pa.platform_admin_id IS NOT NULL THEN 'platform'
                WHEN tm.membership_id IS NOT NULL THEN 'tenant_staff'
                ELSE 'unassigned' END::text AS scope,
           pa.role_name AS platform_role_name,
           COALESCE(tm.tenant_count, 0)::integer AS tenant_count,
           u.created_at
    FROM users u
    LEFT JOIN platform_admins pa ON pa.user_id = u.user_id AND pa.status = 'active'
    LEFT JOIN (
      SELECT m.user_id, count(DISTINCT m.tenant_id) AS tenant_count,
             min(m.membership_id::text)::uuid AS membership_id
      FROM tenant_memberships m
      WHERE m.status = 'active'
      GROUP BY m.user_id
    ) tm ON tm.user_id = u.user_id
    WHERE (p_search IS NULL OR p_search = '' OR
           u.full_name ILIKE '%' || p_search || '%' OR
           u.primary_email::text ILIKE '%' || p_search || '%' OR
           u.primary_phone_e164 ILIKE '%' || p_search || '%')
      AND (p_scope IS NULL OR p_scope = 'all' OR
           (p_scope = 'platform' AND pa.platform_admin_id IS NOT NULL) OR
           (p_scope = 'tenant' AND pa.platform_admin_id IS NULL AND tm.membership_id IS NOT NULL))
      AND (p_status IS NULL OR u.status = p_status)
      AND (p_tenant_id IS NULL OR EXISTS (
        SELECT 1 FROM tenant_memberships mt
         WHERE mt.user_id = u.user_id AND mt.tenant_id = p_tenant_id))
  )
  SELECT scoped.*, count(*) OVER () AS total_count
  FROM scoped
  ORDER BY scoped.created_at DESC, scoped.user_id
  LIMIT LEAST(GREATEST(p_limit, 1), 100)
  OFFSET GREATEST(p_offset, 0)
$$;

CREATE OR REPLACE FUNCTION app.platform_user_memberships(p_user_id uuid)
RETURNS TABLE (
  tenant_id uuid,
  tenant_name text,
  role_name text,
  membership_status varchar,
  created_at timestamptz
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
  SELECT t.tenant_id, t.display_name, r.name, m.status, m.created_at
  FROM tenant_memberships m
  JOIN tenants t ON t.tenant_id = m.tenant_id
  JOIN roles r ON r.role_id = m.role_id AND r.scope = 'tenant'
  WHERE m.user_id = p_user_id
  ORDER BY m.created_at DESC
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

CREATE OR REPLACE FUNCTION app.platform_tenant_summary(p_tenant_id uuid)
RETURNS TABLE (
  branch_count integer,
  owner_count integer,
  user_count integer,
  subscription_status varchar,
  subscription_expires_at timestamptz,
  plan_name text
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
  SELECT
    (SELECT count(*)::integer FROM branches b WHERE b.tenant_id = p_tenant_id AND b.deleted_at IS NULL),
    (SELECT count(*)::integer FROM tenant_memberships m
       JOIN roles r ON r.role_id = m.role_id
      WHERE m.tenant_id = p_tenant_id AND m.status = 'active' AND r.name = 'tenant_owner'),
    (SELECT count(*)::integer FROM tenant_memberships m
      WHERE m.tenant_id = p_tenant_id AND m.status = 'active'),
    s.status,
    s.expires_at,
    sp.name
  FROM tenants t
  LEFT JOIN LATERAL (
    SELECT status, expires_at, plan_id FROM tenant_subscriptions ts
     WHERE ts.tenant_id = t.tenant_id AND ts.status IN ('trial', 'active', 'grace')
     ORDER BY ts.created_at DESC LIMIT 1
  ) s ON true
  LEFT JOIN subscription_plans sp ON sp.plan_id = s.plan_id
  WHERE t.tenant_id = p_tenant_id
$$;

CREATE OR REPLACE FUNCTION app.platform_tenant_owners(p_tenant_id uuid)
RETURNS TABLE (
  user_id uuid,
  full_name text,
  primary_email citext,
  membership_status varchar,
  mfa_enabled boolean
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
  SELECT u.user_id, u.full_name, u.primary_email, m.status,
         (u.mfa_enabled_at IS NOT NULL) AS mfa_enabled
  FROM tenant_memberships m
  JOIN users u ON u.user_id = m.user_id
  JOIN roles r ON r.role_id = m.role_id AND r.scope = 'tenant' AND r.name = 'tenant_owner'
  WHERE m.tenant_id = p_tenant_id
  ORDER BY m.created_at DESC
$$;

REVOKE ALL ON FUNCTION app.platform_create_tenant_base(text, text, varchar, char, char, uuid, text),
  app.platform_provision_owner_membership(uuid, uuid, uuid, text),
  app.platform_activate_owner_membership(uuid, uuid),
  app.platform_list_users(text, text, text, uuid, integer, integer),
  app.platform_user_memberships(uuid),
  app.platform_set_user_status(uuid, varchar, text, uuid),
  app.platform_tenant_summary(uuid),
  app.platform_tenant_owners(uuid) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION app.platform_create_tenant_base(text, text, varchar, char, char, uuid, text),
  app.platform_provision_owner_membership(uuid, uuid, uuid, text),
  app.platform_activate_owner_membership(uuid, uuid),
  app.platform_list_users(text, text, text, uuid, integer, integer),
  app.platform_user_memberships(uuid),
  app.platform_set_user_status(uuid, varchar, text, uuid),
  app.platform_tenant_summary(uuid),
  app.platform_tenant_owners(uuid) TO eyadaty_platform_role;

COMMENT ON TABLE account_activations IS 'One-time activation token hashes for clinic-owner provisioning; no temporary passwords are stored.';
COMMENT ON TABLE subscription_history IS 'Append-only platform subscription audit trail; no payment state is recorded here.';
COMMENT ON FUNCTION app.platform_list_users(text, text, text, uuid, integer, integer) IS 'Platform-only account listing; never exposes passwords, tokens, or MFA secrets.';

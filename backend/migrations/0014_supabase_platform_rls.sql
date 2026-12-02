-- Supabase enables RLS on tables created in the public schema even when the
-- application migrations do not. The application's least-privilege runtime
-- roles therefore need explicit policies for the platform-owned tables.
--
-- Policies are scoped to the application roles only. Supabase's anon and
-- authenticated roles remain without policies and cannot read these tables.

DO $$
DECLARE
  target_table text;
BEGIN
  FOREACH target_table IN ARRAY ARRAY[
    'account_activations',
    'identities',
    'mfa_recovery_codes',
    'mfa_totp',
    'permissions',
    'platform_admins',
    'platform_audit_logs',
    'portal_otp_codes',
    'role_permissions',
    'roles',
    'sessions',
    'subscription_history',
    'subscription_plans',
    'tenant_status_history',
    'tenant_subscriptions',
    'tenants',
    'users'
  ]
  LOOP
    EXECUTE format('DROP POLICY IF EXISTS platform_runtime_all ON public.%I', target_table);
    EXECUTE format(
      'CREATE POLICY platform_runtime_all ON public.%I FOR ALL TO eyadaty_platform_role USING (true) WITH CHECK (true)',
      target_table
    );
  END LOOP;
END
$$;

-- Global reference tables are readable by tenant staff so permission resolution
-- can join role and permission names under the tenant runtime role.
DROP POLICY IF EXISTS tenant_runtime_read ON public.roles;
CREATE POLICY tenant_runtime_read ON public.roles
  FOR SELECT TO eyadaty_tenant_role
  USING (true);

DROP POLICY IF EXISTS tenant_runtime_read ON public.permissions;
CREATE POLICY tenant_runtime_read ON public.permissions
  FOR SELECT TO eyadaty_tenant_role
  USING (true);

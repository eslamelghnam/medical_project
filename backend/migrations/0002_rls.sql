-- Phase 2 row-level security and least-privilege grants.
-- Runtime roles inherit NOLOGIN group roles. No role has BYPASSRLS or SUPERUSER.

ALTER TABLE branches ENABLE ROW LEVEL SECURITY;
ALTER TABLE branches FORCE ROW LEVEL SECURITY;
ALTER TABLE departments ENABLE ROW LEVEL SECURITY;
ALTER TABLE departments FORCE ROW LEVEL SECURITY;
ALTER TABLE tenant_memberships ENABLE ROW LEVEL SECURITY;
ALTER TABLE tenant_memberships FORCE ROW LEVEL SECURITY;
ALTER TABLE user_permission_overrides ENABLE ROW LEVEL SECURITY;
ALTER TABLE user_permission_overrides FORCE ROW LEVEL SECURITY;
ALTER TABLE clinic_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE clinic_settings FORCE ROW LEVEL SECURITY;
ALTER TABLE audit_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE audit_logs FORCE ROW LEVEL SECURITY;

CREATE POLICY tenant_branches_isolation ON branches
  FOR ALL TO eyadaty_tenant_role
  USING (tenant_id = app.current_tenant_id())
  WITH CHECK (tenant_id = app.current_tenant_id());

CREATE POLICY tenant_departments_isolation ON departments
  FOR ALL TO eyadaty_tenant_role
  USING (tenant_id = app.current_tenant_id())
  WITH CHECK (tenant_id = app.current_tenant_id());

CREATE POLICY tenant_memberships_isolation ON tenant_memberships
  FOR ALL TO eyadaty_tenant_role
  USING (tenant_id = app.current_tenant_id())
  WITH CHECK (tenant_id = app.current_tenant_id());

CREATE POLICY tenant_permission_overrides_isolation ON user_permission_overrides
  FOR ALL TO eyadaty_tenant_role
  USING (tenant_id = app.current_tenant_id())
  WITH CHECK (tenant_id = app.current_tenant_id());

CREATE POLICY tenant_settings_isolation ON clinic_settings
  FOR ALL TO eyadaty_tenant_role
  USING (tenant_id = app.current_tenant_id())
  WITH CHECK (tenant_id = app.current_tenant_id());

CREATE POLICY tenant_audit_select ON audit_logs
  FOR SELECT TO eyadaty_tenant_role
  USING (tenant_id = app.current_tenant_id());

CREATE POLICY tenant_audit_insert ON audit_logs
  FOR INSERT TO eyadaty_tenant_role
  WITH CHECK (tenant_id = app.current_tenant_id());

REVOKE ALL ON ALL TABLES IN SCHEMA public FROM PUBLIC;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA public FROM PUBLIC;

GRANT USAGE ON SCHEMA public TO eyadaty_tenant_role, eyadaty_platform_role;
GRANT USAGE ON SCHEMA app TO eyadaty_tenant_role, eyadaty_platform_role;
GRANT EXECUTE ON FUNCTION app.current_tenant_id() TO eyadaty_tenant_role, eyadaty_platform_role;

-- Tenant-scoped runtime role.
GRANT SELECT, INSERT, UPDATE, DELETE ON branches TO eyadaty_tenant_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON departments TO eyadaty_tenant_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON tenant_memberships TO eyadaty_tenant_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON user_permission_overrides TO eyadaty_tenant_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON clinic_settings TO eyadaty_tenant_role;
GRANT SELECT, INSERT ON audit_logs TO eyadaty_tenant_role;
GRANT SELECT ON roles TO eyadaty_tenant_role;
GRANT SELECT ON permissions TO eyadaty_tenant_role;

-- Platform runtime role: platform-owned and global tables only.
GRANT SELECT, INSERT, UPDATE, DELETE ON users TO eyadaty_platform_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON identities TO eyadaty_platform_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON platform_admins TO eyadaty_platform_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON tenants TO eyadaty_platform_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON roles TO eyadaty_platform_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON permissions TO eyadaty_platform_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON role_permissions TO eyadaty_platform_role;
GRANT SELECT, INSERT ON platform_audit_logs TO eyadaty_platform_role;

COMMENT ON POLICY tenant_branches_isolation ON branches IS 'RLS by transaction-scoped app.current_tenant_id().';
COMMENT ON POLICY tenant_audit_insert ON audit_logs IS 'Append-only: application role is never granted UPDATE or DELETE.';

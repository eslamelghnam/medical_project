-- Phase 5 gap closure: platform-controlled owner-clinician capability.
-- Additive only; no role_permissions grant is added here. The flag is read by the
-- shared tenant permission resolver so both guards and /auth/me agree.

ALTER TABLE tenants ADD COLUMN IF NOT EXISTS owner_clinician_enabled boolean NOT NULL DEFAULT false;

COMMENT ON COLUMN tenants.owner_clinician_enabled IS
  'Platform-only capability flag. When true, an active tenant_owner resolves the doctor clinical permission codes without changing system role permissions.';

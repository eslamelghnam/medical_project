-- Phase 9 — provider-neutral billing foundation. Forward-only; migrations
-- 0001-0010 are never edited. No provider credentials, card data, checkout or
-- refund calls are introduced here. Every money-changing transition is driven by
-- explicit server-side service code; browser callbacks never change invoice or
-- subscription state.

INSERT INTO permissions (code, scope, description)
VALUES
  ('platform.invoices.view', 'platform', 'View platform invoices'),
  ('platform.invoices.manage', 'platform', 'Manage platform invoices')
ON CONFLICT (code) DO NOTHING;

INSERT INTO role_permissions (role_id, permission_id)
SELECT r.role_id, p.permission_id
  FROM roles r
  JOIN permissions p
    ON (r.scope = 'platform' AND r.name = 'platform_owner'
        AND p.code IN ('platform.invoices.view', 'platform.invoices.manage'))
    OR (r.scope = 'platform' AND r.name = 'platform_super_admin'
        AND p.code = 'platform.invoices.view')
ON CONFLICT (role_id, permission_id) DO NOTHING;

-- ---------------------------------------------------------------------------
-- Invoices
-- ---------------------------------------------------------------------------

CREATE TABLE billing_invoices (
  invoice_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(tenant_id) ON DELETE RESTRICT,
  subscription_id uuid NOT NULL REFERENCES tenant_subscriptions(subscription_id) ON DELETE RESTRICT,
  plan_id uuid NOT NULL REFERENCES subscription_plans(plan_id) ON DELETE RESTRICT,
  invoice_no varchar(32) NOT NULL DEFAULT (
    'INV-' || to_char(now(), 'YYYYMM') || '-' ||
    upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 8))
  ),
  status varchar(20) NOT NULL DEFAULT 'draft',
  currency_code char(3) NOT NULL,
  amount_minor bigint NOT NULL,
  period_start timestamptz NOT NULL,
  period_end timestamptz NOT NULL,
  issued_at timestamptz NOT NULL DEFAULT now(),
  due_at timestamptz,
  paid_at timestamptz,
  cancelled_at timestamptz,
  cancellation_reason text,
  provider_code varchar(32),
  provider_payment_ref varchar(255),
  notes text,
  created_by_admin_id uuid REFERENCES platform_admins(platform_admin_id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT billing_invoices_tenant_invoice_uq UNIQUE (tenant_id, invoice_id),
  CONSTRAINT billing_invoices_subscription_period_uq UNIQUE (subscription_id, period_start, period_end),
  CONSTRAINT billing_invoices_no_uq UNIQUE (invoice_no),
  CONSTRAINT billing_invoices_status_chk
    CHECK (status IN ('draft', 'open', 'paid', 'failed', 'cancelled', 'refunded', 'partially_refunded')),
  CONSTRAINT billing_invoices_amount_chk CHECK (amount_minor > 0 AND amount_minor <= 1000000000000),
  CONSTRAINT billing_invoices_currency_chk CHECK (currency_code ~ '^[A-Z]{3}$'),
  CONSTRAINT billing_invoices_period_chk CHECK (period_end > period_start),
  CONSTRAINT billing_invoices_provider_chk
    CHECK ((provider_code IS NULL AND provider_payment_ref IS NULL)
           OR (provider_code ~ '^[a-z0-9_-]{2,32}$' AND length(btrim(provider_payment_ref)) > 0)),
  CONSTRAINT billing_invoices_paid_state_chk CHECK (
    (status IN ('paid', 'refunded', 'partially_refunded')
      AND paid_at IS NOT NULL AND provider_payment_ref IS NOT NULL)
    OR (status NOT IN ('paid', 'refunded', 'partially_refunded') AND paid_at IS NULL)
  ),
  CONSTRAINT billing_invoices_cancelled_state_chk CHECK (
    (status = 'cancelled' AND cancelled_at IS NOT NULL AND length(btrim(cancellation_reason)) >= 8)
    OR (status <> 'cancelled' AND cancelled_at IS NULL AND cancellation_reason IS NULL)
  ),
  CONSTRAINT billing_invoices_no_card_data_chk CHECK (
    notes IS NULL OR notes !~* '(card[ _-]?number|cvv|iban|bank[ _-]?account|raw[ _-]?pan|رقم البطاقة)'
  )
);

CREATE INDEX billing_invoices_tenant_status_idx
  ON billing_invoices (tenant_id, status, issued_at DESC);
CREATE INDEX billing_invoices_owner_status_idx
  ON billing_invoices (status, issued_at DESC);
CREATE INDEX billing_invoices_subscription_idx
  ON billing_invoices (subscription_id, period_start DESC);

CREATE OR REPLACE FUNCTION app.reject_billing_invoice_mutation()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
BEGIN
  IF OLD.status <> 'draft' AND (
       NEW.invoice_id IS DISTINCT FROM OLD.invoice_id
    OR NEW.tenant_id IS DISTINCT FROM OLD.tenant_id
    OR NEW.subscription_id IS DISTINCT FROM OLD.subscription_id
    OR NEW.plan_id IS DISTINCT FROM OLD.plan_id
    OR NEW.invoice_no IS DISTINCT FROM OLD.invoice_no
    OR NEW.amount_minor IS DISTINCT FROM OLD.amount_minor
    OR NEW.currency_code IS DISTINCT FROM OLD.currency_code
    OR NEW.period_start IS DISTINCT FROM OLD.period_start
    OR NEW.period_end IS DISTINCT FROM OLD.period_end
    OR NEW.issued_at IS DISTINCT FROM OLD.issued_at
  ) THEN
    RAISE EXCEPTION 'Issued invoice is immutable';
  END IF;

  IF OLD.status IN ('paid', 'refunded', 'partially_refunded')
     AND NEW.status NOT IN ('paid', 'refunded', 'partially_refunded') THEN
    RAISE EXCEPTION 'Paid invoice cannot be reverted';
  END IF;

  NEW.updated_at := now();
  RETURN NEW;
END
$$;

CREATE TRIGGER billing_invoices_immutable BEFORE UPDATE ON billing_invoices
  FOR EACH ROW EXECUTE FUNCTION app.reject_billing_invoice_mutation();
CREATE TRIGGER billing_invoices_reject_delete BEFORE DELETE ON billing_invoices
  FOR EACH ROW EXECUTE FUNCTION app.reject_delete();

-- ---------------------------------------------------------------------------
-- Payment attempts
-- ---------------------------------------------------------------------------

CREATE TABLE payment_attempts (
  attempt_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(tenant_id) ON DELETE RESTRICT,
  invoice_id uuid NOT NULL,
  attempt_no integer NOT NULL,
  status varchar(20) NOT NULL DEFAULT 'pending',
  provider_code varchar(32) NOT NULL,
  provider_payment_ref varchar(255),
  idempotency_key varchar(255) NOT NULL,
  failure_code varchar(80),
  failure_message text,
  attempted_at timestamptz NOT NULL DEFAULT now(),
  completed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT payment_attempts_tenant_attempt_uq UNIQUE (tenant_id, attempt_id),
  CONSTRAINT payment_attempts_invoice_no_uq UNIQUE (invoice_id, attempt_no),
  CONSTRAINT payment_attempts_idempotency_uq UNIQUE (provider_code, idempotency_key),
  CONSTRAINT payment_attempts_invoice_fk
    FOREIGN KEY (tenant_id, invoice_id) REFERENCES billing_invoices (tenant_id, invoice_id) ON DELETE RESTRICT,
  CONSTRAINT payment_attempts_status_chk
    CHECK (status IN ('pending', 'succeeded', 'failed', 'abandoned')),
  CONSTRAINT payment_attempts_provider_chk CHECK (provider_code ~ '^[a-z0-9_-]{2,32}$'),
  CONSTRAINT payment_attempts_completed_chk CHECK (
    (status IN ('succeeded', 'failed', 'abandoned') AND completed_at IS NOT NULL)
    OR (status = 'pending' AND completed_at IS NULL)
  ),
  CONSTRAINT payment_attempts_no_card_data_chk CHECK (
    failure_message IS NULL OR failure_message !~* '(card[ _-]?number|cvv|iban|bank[ _-]?account|raw[ _-]?pan)'
  )
);

CREATE INDEX payment_attempts_tenant_invoice_idx
  ON payment_attempts (tenant_id, invoice_id, attempted_at DESC);

CREATE OR REPLACE FUNCTION app.reject_payment_attempt_mutation()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
BEGIN
  IF OLD.status IN ('succeeded', 'failed', 'abandoned') AND (
       NEW.status IS DISTINCT FROM OLD.status
    OR NEW.provider_payment_ref IS DISTINCT FROM OLD.provider_payment_ref
    OR NEW.failure_code IS DISTINCT FROM OLD.failure_code
    OR NEW.failure_message IS DISTINCT FROM OLD.failure_message
    OR NEW.completed_at IS DISTINCT FROM OLD.completed_at
  ) THEN
    RAISE EXCEPTION 'Payment attempts are immutable after settlement';
  END IF;
  RETURN NEW;
END
$$;

CREATE TRIGGER payment_attempts_terminal_immutable BEFORE UPDATE ON payment_attempts
  FOR EACH ROW EXECUTE FUNCTION app.reject_payment_attempt_mutation();
CREATE TRIGGER payment_attempts_reject_delete BEFORE DELETE ON payment_attempts
  FOR EACH ROW EXECUTE FUNCTION app.reject_delete();

-- ---------------------------------------------------------------------------
-- Webhook event ledger. Raw payloads are never stored; only a SHA-256 digest
-- and the minimum routing fields. The concrete signature algorithm arrives
-- with D-19, but the idempotency envelope is provider-neutral.
-- ---------------------------------------------------------------------------

CREATE TABLE payment_webhook_events (
  event_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  provider_code varchar(32) NOT NULL,
  provider_event_id varchar(255) NOT NULL,
  event_type varchar(120) NOT NULL,
  payload_hash char(64) NOT NULL,
  tenant_id uuid REFERENCES tenants(tenant_id) ON DELETE RESTRICT,
  invoice_id uuid,
  processing_status varchar(20) NOT NULL DEFAULT 'received',
  failure_reason text,
  received_at timestamptz NOT NULL DEFAULT now(),
  processed_at timestamptz,
  CONSTRAINT payment_webhook_events_provider_event_uq UNIQUE (provider_code, provider_event_id),
  CONSTRAINT payment_webhook_events_provider_chk CHECK (provider_code ~ '^[a-z0-9_-]{2,32}$'),
  CONSTRAINT payment_webhook_events_hash_chk CHECK (payload_hash ~ '^[0-9a-f]{64}$'),
  CONSTRAINT payment_webhook_events_status_chk
    CHECK (processing_status IN ('received', 'processed', 'ignored', 'failed')),
  CONSTRAINT payment_webhook_events_invoice_fk
    FOREIGN KEY (tenant_id, invoice_id) REFERENCES billing_invoices (tenant_id, invoice_id) ON DELETE RESTRICT,
  CONSTRAINT payment_webhook_events_processed_chk CHECK (
    processing_status = 'received'
    OR (processing_status IN ('processed', 'ignored', 'failed') AND processed_at IS NOT NULL)
  )
);

CREATE INDEX payment_webhook_events_provider_idx
  ON payment_webhook_events (provider_code, received_at DESC);

CREATE OR REPLACE FUNCTION app.reject_webhook_event_mutation()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
BEGIN
  IF OLD.processing_status IN ('processed', 'ignored', 'failed') AND (
       NEW.provider_code IS DISTINCT FROM OLD.provider_code
    OR NEW.provider_event_id IS DISTINCT FROM OLD.provider_event_id
    OR NEW.event_type IS DISTINCT FROM OLD.event_type
    OR NEW.payload_hash IS DISTINCT FROM OLD.payload_hash
    OR NEW.tenant_id IS DISTINCT FROM OLD.tenant_id
    OR NEW.invoice_id IS DISTINCT FROM OLD.invoice_id
  ) THEN
    RAISE EXCEPTION 'Webhook ledger is immutable after processing';
  END IF;
  RETURN NEW;
END
$$;

CREATE TRIGGER payment_webhook_events_ledger_immutable BEFORE UPDATE ON payment_webhook_events
  FOR EACH ROW EXECUTE FUNCTION app.reject_webhook_event_mutation();
CREATE TRIGGER payment_webhook_events_reject_delete BEFORE DELETE ON payment_webhook_events
  FOR EACH ROW EXECUTE FUNCTION app.reject_delete();

-- ---------------------------------------------------------------------------
-- Refunds
-- ---------------------------------------------------------------------------

CREATE TABLE billing_refunds (
  refund_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(tenant_id) ON DELETE RESTRICT,
  invoice_id uuid NOT NULL,
  attempt_id uuid,
  amount_minor bigint NOT NULL,
  currency_code char(3) NOT NULL,
  status varchar(20) NOT NULL DEFAULT 'requested',
  reason text NOT NULL,
  provider_code varchar(32) NOT NULL,
  provider_refund_ref varchar(255),
  idempotency_key varchar(255) NOT NULL,
  requested_by_admin_id uuid REFERENCES platform_admins(platform_admin_id) ON DELETE SET NULL,
  requested_at timestamptz NOT NULL DEFAULT now(),
  processed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT billing_refunds_tenant_refund_uq UNIQUE (tenant_id, refund_id),
  CONSTRAINT billing_refunds_idempotency_uq UNIQUE (provider_code, idempotency_key),
  CONSTRAINT billing_refunds_invoice_fk
    FOREIGN KEY (tenant_id, invoice_id) REFERENCES billing_invoices (tenant_id, invoice_id) ON DELETE RESTRICT,
  CONSTRAINT billing_refunds_attempt_fk
    FOREIGN KEY (tenant_id, attempt_id) REFERENCES payment_attempts (tenant_id, attempt_id) ON DELETE RESTRICT,
  CONSTRAINT billing_refunds_amount_chk CHECK (amount_minor > 0),
  CONSTRAINT billing_refunds_currency_chk CHECK (currency_code ~ '^[A-Z]{3}$'),
  CONSTRAINT billing_refunds_status_chk CHECK (status IN ('requested', 'succeeded', 'failed')),
  CONSTRAINT billing_refunds_provider_chk CHECK (provider_code ~ '^[a-z0-9_-]{2,32}$'),
  CONSTRAINT billing_refunds_reason_chk CHECK (length(btrim(reason)) >= 8),
  CONSTRAINT billing_refunds_processed_chk CHECK (
    (status IN ('succeeded', 'failed') AND processed_at IS NOT NULL)
    OR (status = 'requested' AND processed_at IS NULL)
  ),
  CONSTRAINT billing_refunds_no_card_data_chk CHECK (
    reason !~* '(card[ _-]?number|cvv|iban|bank[ _-]?account|raw[ _-]?pan|رقم البطاقة)'
  )
);

CREATE INDEX billing_refunds_tenant_invoice_idx
  ON billing_refunds (tenant_id, invoice_id, requested_at DESC);

CREATE OR REPLACE FUNCTION app.reject_billing_refund_mutation()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
BEGIN
  IF OLD.status IN ('succeeded', 'failed') AND (
       NEW.refund_id IS DISTINCT FROM OLD.refund_id
    OR NEW.tenant_id IS DISTINCT FROM OLD.tenant_id
    OR NEW.invoice_id IS DISTINCT FROM OLD.invoice_id
    OR NEW.attempt_id IS DISTINCT FROM OLD.attempt_id
    OR NEW.amount_minor IS DISTINCT FROM OLD.amount_minor
    OR NEW.currency_code IS DISTINCT FROM OLD.currency_code
    OR NEW.reason IS DISTINCT FROM OLD.reason
    OR NEW.provider_code IS DISTINCT FROM OLD.provider_code
    OR NEW.idempotency_key IS DISTINCT FROM OLD.idempotency_key
  ) THEN
    RAISE EXCEPTION 'Billing refunds are immutable after settlement';
  END IF;
  RETURN NEW;
END
$$;

CREATE OR REPLACE FUNCTION app.enforce_billing_refund_limit()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_invoice_amount bigint;
  v_invoice_currency char(3);
  v_invoice_status varchar(20);
  v_already_refunded bigint;
  v_total bigint;
BEGIN
  IF NEW.status <> 'succeeded' THEN
    RETURN NEW;
  END IF;

  SELECT amount_minor, currency_code, status
    INTO v_invoice_amount, v_invoice_currency, v_invoice_status
    FROM billing_invoices
   WHERE invoice_id = NEW.invoice_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Refund references an unknown invoice';
  END IF;
  IF v_invoice_currency <> NEW.currency_code THEN
    RAISE EXCEPTION 'Refund currency does not match invoice';
  END IF;
  IF v_invoice_status NOT IN ('paid', 'partially_refunded', 'refunded') THEN
    RAISE EXCEPTION 'Refund requires a paid invoice';
  END IF;

  SELECT COALESCE(sum(amount_minor), 0)
    INTO v_already_refunded
    FROM billing_refunds
   WHERE invoice_id = NEW.invoice_id
     AND status = 'succeeded'
     AND (TG_OP <> 'UPDATE' OR refund_id <> NEW.refund_id);

  v_total := v_already_refunded + NEW.amount_minor;
  IF v_total > v_invoice_amount THEN
    RAISE EXCEPTION 'Refund exceeds paid invoice amount';
  END IF;

  IF v_total = v_invoice_amount THEN
    UPDATE billing_invoices SET status = 'refunded'
     WHERE invoice_id = NEW.invoice_id AND status IN ('paid', 'partially_refunded');
  ELSE
    UPDATE billing_invoices SET status = 'partially_refunded'
     WHERE invoice_id = NEW.invoice_id AND status IN ('paid', 'partially_refunded');
  END IF;

  RETURN NEW;
END
$$;

CREATE TRIGGER billing_refunds_terminal_immutable BEFORE UPDATE ON billing_refunds
  FOR EACH ROW EXECUTE FUNCTION app.reject_billing_refund_mutation();
CREATE TRIGGER billing_refunds_reject_delete BEFORE DELETE ON billing_refunds
  FOR EACH ROW EXECUTE FUNCTION app.reject_delete();
CREATE TRIGGER billing_refunds_limit BEFORE INSERT OR UPDATE ON billing_refunds
  FOR EACH ROW EXECUTE FUNCTION app.enforce_billing_refund_limit();

-- ---------------------------------------------------------------------------
-- Notification outbox. Delivery transport is not selected in Phase 9; rows are
-- created from committed state transitions and never from browser actions.
-- ---------------------------------------------------------------------------

-- Composite FK target for tenant-scoped notification routing. subscription_id
-- is already unique; the explicit tenant pair keeps the RLS policy column tied
-- to the reference without editing any applied migration.
ALTER TABLE tenant_subscriptions
  ADD CONSTRAINT tenant_subscriptions_tenant_subscription_uq UNIQUE (tenant_id, subscription_id);

CREATE TABLE billing_notification_outbox (
  outbox_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(tenant_id) ON DELETE RESTRICT,
  invoice_id uuid,
  subscription_id uuid,
  event_type varchar(64) NOT NULL,
  status varchar(16) NOT NULL DEFAULT 'pending',
  channel varchar(16) NOT NULL DEFAULT 'internal',
  payload_json jsonb NOT NULL DEFAULT '{}'::jsonb,
  dedupe_key varchar(255) NOT NULL,
  attempts integer NOT NULL DEFAULT 0,
  next_attempt_at timestamptz NOT NULL DEFAULT now(),
  sent_at timestamptz,
  last_error text,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT billing_notification_outbox_tenant_uq UNIQUE (tenant_id, dedupe_key),
  CONSTRAINT billing_notification_outbox_invoice_fk
    FOREIGN KEY (tenant_id, invoice_id) REFERENCES billing_invoices (tenant_id, invoice_id) ON DELETE RESTRICT,
  CONSTRAINT billing_notification_outbox_subscription_fk
    FOREIGN KEY (tenant_id, subscription_id) REFERENCES tenant_subscriptions (tenant_id, subscription_id) ON DELETE RESTRICT,
  CONSTRAINT billing_notification_outbox_event_chk CHECK (
    event_type IN ('subscription_expiring', 'subscription_expired', 'invoice_paid',
                   'invoice_failed', 'refund_succeeded')
  ),
  CONSTRAINT billing_notification_outbox_status_chk CHECK (status IN ('pending', 'sent', 'failed')),
  CONSTRAINT billing_notification_outbox_no_card_data_chk CHECK (
    payload_json::text !~* '(card[ _-]?number|cvv|iban|bank[ _-]?account|raw[ _-]?pan|رقم البطاقة)'
  )
);

CREATE INDEX billing_notification_outbox_pending_idx
  ON billing_notification_outbox (status, next_attempt_at)
  WHERE status IN ('pending', 'failed');
CREATE INDEX billing_notification_outbox_tenant_idx
  ON billing_notification_outbox (tenant_id, created_at DESC);

CREATE OR REPLACE FUNCTION app.reject_billing_notification_mutation()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
BEGIN
  IF NEW.tenant_id IS DISTINCT FROM OLD.tenant_id
     OR NEW.event_type IS DISTINCT FROM OLD.event_type
     OR NEW.dedupe_key IS DISTINCT FROM OLD.dedupe_key
     OR NEW.payload_json IS DISTINCT FROM OLD.payload_json
     OR NEW.invoice_id IS DISTINCT FROM OLD.invoice_id
     OR NEW.subscription_id IS DISTINCT FROM OLD.subscription_id THEN
    RAISE EXCEPTION 'Notification identity is immutable';
  END IF;
  RETURN NEW;
END
$$;

CREATE TRIGGER billing_notification_outbox_identity_immutable BEFORE UPDATE ON billing_notification_outbox
  FOR EACH ROW EXECUTE FUNCTION app.reject_billing_notification_mutation();
CREATE TRIGGER billing_notification_outbox_reject_delete BEFORE DELETE ON billing_notification_outbox
  FOR EACH ROW EXECUTE FUNCTION app.reject_delete();

-- ---------------------------------------------------------------------------
-- Row-level security and least privilege. Platform role sees all tenants only
-- through explicit server-side permission checks in the billing service. Tenant
-- role can read its own invoices/attempts/refunds but cannot create or alter
-- billing records; all writes come from the trusted platform path.
-- ---------------------------------------------------------------------------

ALTER TABLE billing_invoices ENABLE ROW LEVEL SECURITY;
ALTER TABLE billing_invoices FORCE ROW LEVEL SECURITY;
ALTER TABLE payment_attempts ENABLE ROW LEVEL SECURITY;
ALTER TABLE payment_attempts FORCE ROW LEVEL SECURITY;
ALTER TABLE payment_webhook_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE payment_webhook_events FORCE ROW LEVEL SECURITY;
ALTER TABLE billing_refunds ENABLE ROW LEVEL SECURITY;
ALTER TABLE billing_refunds FORCE ROW LEVEL SECURITY;
ALTER TABLE billing_notification_outbox ENABLE ROW LEVEL SECURITY;
ALTER TABLE billing_notification_outbox FORCE ROW LEVEL SECURITY;

CREATE POLICY platform_billing_invoices_all ON billing_invoices
  FOR ALL TO eyadaty_platform_role USING (true) WITH CHECK (true);
CREATE POLICY tenant_billing_invoices_select ON billing_invoices
  FOR SELECT TO eyadaty_tenant_role USING (tenant_id = app.current_tenant_id());

CREATE POLICY platform_payment_attempts_all ON payment_attempts
  FOR ALL TO eyadaty_platform_role USING (true) WITH CHECK (true);
CREATE POLICY tenant_payment_attempts_select ON payment_attempts
  FOR SELECT TO eyadaty_tenant_role USING (tenant_id = app.current_tenant_id());

CREATE POLICY platform_payment_webhook_events_all ON payment_webhook_events
  FOR ALL TO eyadaty_platform_role USING (true) WITH CHECK (true);

CREATE POLICY platform_billing_refunds_all ON billing_refunds
  FOR ALL TO eyadaty_platform_role USING (true) WITH CHECK (true);
CREATE POLICY tenant_billing_refunds_select ON billing_refunds
  FOR SELECT TO eyadaty_tenant_role USING (tenant_id = app.current_tenant_id());

CREATE POLICY platform_billing_notification_outbox_all ON billing_notification_outbox
  FOR ALL TO eyadaty_platform_role USING (true) WITH CHECK (true);

REVOKE ALL ON billing_invoices, payment_attempts, payment_webhook_events,
  billing_refunds, billing_notification_outbox FROM PUBLIC;

GRANT SELECT, INSERT, UPDATE ON billing_invoices TO eyadaty_platform_role;
GRANT SELECT, INSERT, UPDATE ON payment_attempts TO eyadaty_platform_role;
GRANT SELECT, INSERT, UPDATE ON payment_webhook_events TO eyadaty_platform_role;
GRANT SELECT, INSERT, UPDATE ON billing_refunds TO eyadaty_platform_role;
GRANT SELECT, INSERT, UPDATE ON billing_notification_outbox TO eyadaty_platform_role;

GRANT SELECT ON billing_invoices TO eyadaty_tenant_role;
GRANT SELECT ON payment_attempts TO eyadaty_tenant_role;
GRANT SELECT ON billing_refunds TO eyadaty_tenant_role;

GRANT EXECUTE ON FUNCTION app.reject_billing_invoice_mutation() TO eyadaty_platform_role;
GRANT EXECUTE ON FUNCTION app.reject_payment_attempt_mutation() TO eyadaty_platform_role;
GRANT EXECUTE ON FUNCTION app.reject_webhook_event_mutation() TO eyadaty_platform_role;
GRANT EXECUTE ON FUNCTION app.reject_billing_refund_mutation() TO eyadaty_platform_role;
GRANT EXECUTE ON FUNCTION app.enforce_billing_refund_limit() TO eyadaty_platform_role;
GRANT EXECUTE ON FUNCTION app.reject_billing_notification_mutation() TO eyadaty_platform_role;

COMMENT ON TABLE billing_invoices IS
  'Platform-owned subscription invoices. Amount/currency/period are snapshotted and never edited after issue.';
COMMENT ON TABLE payment_webhook_events IS
  'Idempotency ledger with SHA-256 digest only; raw provider payloads and card data are never stored.';
COMMENT ON TABLE billing_notification_outbox IS
  'Provider-neutral event queue. Delivery transport is a separate decision; no notice is marked sent without a delivery result.';

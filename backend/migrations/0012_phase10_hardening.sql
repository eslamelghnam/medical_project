-- Phase 10 hardening. Forward-only; earlier migrations are never edited.
-- 1) Close cross-tenant relational links left by 0007.
-- 2) Serialize refund cap checks on the invoice row so concurrent refunds
--    cannot both observe the same remaining balance.

ALTER TABLE appointment_status_events
  DROP CONSTRAINT IF EXISTS appointment_status_events_appointment_id_fkey;
ALTER TABLE appointment_status_events
  ADD CONSTRAINT appointment_status_events_appointment_tenant_fk
  FOREIGN KEY (tenant_id, appointment_id) REFERENCES appointments (tenant_id, appointment_id)
  ON DELETE RESTRICT;

ALTER TABLE encounter_notes
  DROP CONSTRAINT IF EXISTS encounter_notes_encounter_id_fkey;
ALTER TABLE encounter_notes
  ADD CONSTRAINT encounter_notes_encounter_tenant_fk
  FOREIGN KEY (tenant_id, encounter_id) REFERENCES encounters (tenant_id, encounter_id)
  ON DELETE RESTRICT;

ALTER TABLE diagnoses
  DROP CONSTRAINT IF EXISTS diagnoses_encounter_id_fkey;
ALTER TABLE diagnoses
  ADD CONSTRAINT diagnoses_encounter_tenant_fk
  FOREIGN KEY (tenant_id, encounter_id) REFERENCES encounters (tenant_id, encounter_id)
  ON DELETE RESTRICT;

ALTER TABLE prescriptions
  DROP CONSTRAINT IF EXISTS prescriptions_encounter_id_fkey;
ALTER TABLE prescriptions
  ADD CONSTRAINT prescriptions_encounter_tenant_fk
  FOREIGN KEY (tenant_id, encounter_id) REFERENCES encounters (tenant_id, encounter_id)
  ON DELETE RESTRICT;

ALTER TABLE prescription_items
  DROP CONSTRAINT IF EXISTS prescription_items_prescription_id_fkey;
ALTER TABLE prescription_items
  ADD CONSTRAINT prescription_items_prescription_tenant_fk
  FOREIGN KEY (tenant_id, prescription_id) REFERENCES prescriptions (tenant_id, prescription_id)
  ON DELETE RESTRICT;

ALTER TABLE lab_orders
  DROP CONSTRAINT IF EXISTS lab_orders_encounter_id_fkey;
ALTER TABLE lab_orders
  ADD CONSTRAINT lab_orders_encounter_tenant_fk
  FOREIGN KEY (tenant_id, encounter_id) REFERENCES encounters (tenant_id, encounter_id)
  ON DELETE RESTRICT;

ALTER TABLE lab_order_events
  DROP CONSTRAINT IF EXISTS lab_order_events_lab_order_id_fkey;
ALTER TABLE lab_order_events
  ADD CONSTRAINT lab_order_events_lab_order_tenant_fk
  FOREIGN KEY (tenant_id, lab_order_id) REFERENCES lab_orders (tenant_id, lab_order_id)
  ON DELETE RESTRICT;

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

  -- Lock the invoice for the whole refund settlement transaction. Without
  -- this, two concurrent refunds can both read the same remaining balance.
  SELECT amount_minor, currency_code, status
    INTO v_invoice_amount, v_invoice_currency, v_invoice_status
    FROM billing_invoices
   WHERE invoice_id = NEW.invoice_id
   FOR UPDATE;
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

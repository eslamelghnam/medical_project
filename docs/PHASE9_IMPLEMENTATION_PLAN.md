# Phase 9 — Implementation Plan (Billing & Payments)

Status: **Provider-neutral foundation implemented and verified; blocked on D-19 for provider-specific integration.** See [`PHASE9_STATUS.md`](PHASE9_STATUS.md) for the final working-tree results.

Source of scope: `docs/production-planning/IMPLEMENTATION_ROADMAP.md` §Phase 9.
Provider decision packet: `docs/PHASE9_PAYMENT_PROVIDER_REVIEW.md`.
Decision record: `docs/production-planning/DECISIONS.md` §D-19 remains **open**.

No commit/push/PR/tag is authorized. All work stays local and uncommitted.

---

## 0. Gates and boundaries

### Gate 0 — D-19 (owner decision)

Required before any provider-specific code:

- Selected provider.
- Renewal mode (automatic recurring charge vs invoice + payment link per cycle).
- Currency and launch payment methods.
- Merchant entity/KYB and activation owner.
- Refund policy and approver.
- Written commercial fee and settlement terms.
- Legal review of provider DPA/data residency/PCI attestation.

Until Gate 0 passes, `PaymentProviderRegistry` returns a `none` adapter and all provider calls fail explicitly with `PAYMENT_PROVIDER_NOT_CONFIGURED`; no endpoint silently succeeds.

### Provider-neutral work allowed now

Steps 1–3 and 8–10 below can proceed before Gate 0. Step 4 is interface-only. Steps 5–7 wait for Gate 0.

### Explicit non-goals

- No real payment request, checkout URL, refund call, or provider credentials before D-19.
- No stored card number, CVV, expiry, bank account, or raw provider secret in the platform DB/logs.
- No false `paid` state from return URLs or browser callbacks.
- No hardcoding a provider name in domain services or frontend copy.
- No change to applied migrations `0001`–`0010`; Phase 9 schema is forward-only.

---

## 1. Schema foundation (forward-only, provider-neutral)

New migration after `0010_phase8_clinical_portal.sql`: `0011_phase9_billing_foundation.sql`.

### Tables

| Table | Purpose | Key constraints |
|---|---|---|
| `billing_invoices` | Platform-owned invoice records linked to tenant + subscription + plan. | `invoice_no` unique; `status` in `draft/open/paid/failed/canceled/refunded/partially_refunded`; amount `bigint > 0`; `currency_code char(3)`; period dates; `paid_at` only when `paid`; `provider_code` nullable; `provider_payment_ref` nullable; no card columns. |
| `payment_attempts` | One row per attempt to pay an invoice. | FK invoice; `attempt_no`; `status pending/succeeded/failed/abandoned`; `provider_code`; opaque `provider_payment_ref`; optional `failure_code`; attempted/completed timestamps; idempotency key unique per provider. |
| `payment_webhook_events` | Raw event receipt + idempotency ledger. | `provider_code`; `provider_event_id` unique with provider; `event_type`; `payload_hash`; `received_at`; `processed_at`; `processing_status received/processed/ignored/failed`; `invoice_id` nullable. Raw payload is not stored if it may contain PII/card references beyond what is necessary. |
| `billing_refunds` | Full/partial refund records. | FK invoice/payment attempt; `amount_minor > 0`; `status requested/succeeded/failed`; `provider_refund_ref`; reason; idempotency key unique; cannot exceed paid amount (DB trigger + service check). |
| `billing_notification_outbox` | Provider-neutral expiry/renewal/payment notices. | `tenant_id`; `invoice_id` nullable; `event_type`; `status pending/sent/failed`; `payload_json` with no PHI/card data; attempts; next_attempt_at. |

### Rules

- Add corresponding `backend/src/db/schema.ts` mirrors and migration assertions in `backend/tests/integration/migrations.test.ts`.
- Keep `subscription_plans`/`subscriptions` from `0004` as the source of truth for plan/interval/price; do not duplicate price into a new plan table.
- Use `EGP` where new invoices are created for Egyptian tenants; do not silently rewrite existing SAR plan rows. Currency conversion remains an explicit product decision.
- Add/adjust grants for existing permissions: `platform.payments.view/manage`, `platform.invoices.*` if needed, `tenant.billing.view/manage`, `tenant.invoices.view/manage`, `portal.billing.read`.
- Platform-owned tables are queried through the platform pool with explicit permission checks; tenant-scoped reads use the resolved `tenantId` from server context, never a client-supplied tenant id.
- Add a test that scans the new schema for forbidden column names (`card`, `cvv`, `pan`, `iban`, `bank_account`, `raw_pan`).

---

## 2. Subscription state machine and invoice lifecycle (provider-neutral)

Extend/refactor `backend/src/services/platform.ts` or add `backend/src/services/billing.ts` using the existing `effectiveSubscriptionStatus()` and `subscriptionTransitions` as the single source of truth.

### Subscription transitions

| From | Allowed to | Trigger |
|---|---|---|
| `trial` | `active`, `grace`, `canceled`, `expired` | paid invoice / renewal window / owner action / expiry |
| `active` | `grace`, `canceled`, `expired`, `suspended` | renewal window / owner action / expiry / compliance |
| `grace` | `active`, `expired`, `canceled` | paid invoice / grace end / owner action |
| `suspended` | `active`, `canceled` | manual reinstatement after payment / owner action |
| `expired` | `active` | new paid invoice only |
| `canceled` | none (new subscription required) | terminal |

Rules:

- `effective` status is derived from `expires_at`, not trusted from a stale stored string.
- `expired` is computed when `trial|active|grace` has `expires_at <= now`.
- Only a verified `paid` invoice may move a subscription to `active` or extend `expires_at`.
- Return URL / browser callback never changes subscription or invoice state.
- All transitions write an audit row with actor (owner/system/webhook), reason, before/after, and invoice id.

### Invoice lifecycle

`draft → open → paid → (partially_refunded | refunded)`; `open → failed|canceled`; `failed → open` only for a new attempt record, never by editing the paid row.

- Paid invoices are immutable except for refund records and provider reference backfill on the same event.
- Invoice amount is snapshotted from the plan at issue time; later plan edits do not mutate old invoices.
- Revenue reports query `status IN ('paid','partially_refunded')` with refunds subtracted; `open`, `failed`, `canceled`, `draft` are never counted as revenue.

---

## 3. Generic API and DTOs (provider-neutral)

Add `backend/src/schemas/billing.ts` and `backend/src/routes/billing.ts` (or extend `routes/platform.ts` where owner endpoints already live).

Planned endpoints:

| Method | Path | Permission | Behavior before D-19 |
|---|---|---|---|
| `GET` | `/api/v1/billing/invoices` | owner `platform.payments.view` / tenant `tenant.invoices.view` | Lists own/tenant invoices with filter + sort + pagination. |
| `GET` | `/api/v1/billing/invoices/:invoiceId` | same | Invoice detail + attempts + refunds. |
| `POST` | `/api/v1/billing/invoices` | `platform.payments.manage` | Creates draft/open invoice from active subscription; does not call provider. |
| `POST` | `/api/v1/billing/subscriptions/:id/transition` | `platform.subscriptions.manage` | Applies explicit state-machine transitions. |
| `POST` | `/api/v1/billing/invoices/:id/checkout` | tenant billing manage / owner | Returns `503 PAYMENT_PROVIDER_NOT_CONFIGURED` while registry is `none`. After D-19, delegates to adapter. |
| `POST` | `/api/v1/billing/refunds` | `platform.payments.manage` | Validates refund amount; returns `503` while registry is `none`. |
| `POST` | `/api/v1/payments/webhooks/:providerCode` | provider signature only | Returns `404/503` for unknown/unconfigured provider; no state change. |

- Register routes in `backend/src/app.ts` following existing route patterns.
- Add Zod validation for all inputs; no mass assignment; payment provider code is validated against registry, not free text.
- Update `backend/src/openapi/spec.ts` and regenerate the checked-in contract; the source remains the spec file, never a hand-edited generated artifact.
- Frontend DTOs go in `src/lib/billingApi.ts` and `src/schemas/billing.ts`; no provider-specific types leak into UI.

---

## 4. Provider adapter contract (interface only before D-19)

New `backend/src/payments/provider.ts` and `backend/src/payments/registry.ts`.

```ts
interface PaymentProviderAdapter {
  readonly code: string
  readonly mode: 'sandbox' | 'live'

  verifyWebhook(input: {
    rawBody: Buffer
    headers: Readonly<Record<string, string | string[] | undefined>>
  }): Promise<ProviderEvent | null>

  createCheckout(input: {
    invoiceId: string
    tenantId: string
    amountMinor: number
    currencyCode: string
    idempotencyKey: string
    returnUrl: string
    cancelUrl: string
  }): Promise<ProviderCheckout>

  fetchPayment(providerPaymentRef: string): Promise<ProviderPaymentStatus>

  refund(input: {
    providerPaymentRef: string
    amountMinor: number
    currencyCode: string
    idempotencyKey: string
    reason: string
  }): Promise<ProviderRefund>
}
```

Rules:

- Registry is configured from env/secrets only; secret material never enters DB, logs, API responses, or frontend bundles.
- `none` adapter returns `PAYMENT_PROVIDER_NOT_CONFIGURED` for every operation.
- Adapter maps provider statuses to a fixed internal set: `pending | authorized | paid | failed | canceled | refunded | partially_refunded`.
- Adapter never receives or returns card fields. Only opaque provider references and provider status/metadata are allowed.
- Webhook verification must use the **raw request body**; configure a raw-body route before JSON parsing for that path.
- Provider-specific implementation is Step 5 and is blocked by D-19.

---

## 5. Concrete provider adapter (after D-19)

Deliverables once the owner decides:

- One adapter module, e.g. `backend/src/payments/adapters/<chosen>.ts`, implementing the interface above.
- Provider-specific signature verification with constant-time comparison and documented tolerance window.
- Checkout/session creation (hosted/embedded, never Own Form with raw card fields).
- Payment status fetch and refund call.
- Event mapping table: provider event → internal status → invoice/subscription effect.
- Sandbox and live config validation at boot; fail closed on missing/invalid secrets.
- Fee/activation notes added to `docs/PHASE9_PAYMENT_PROVIDER_REVIEW.md` decision section.

No second provider is added until the first adapter passes webhook/replay/refund tests.

---

## 6. Webhook processing and idempotency (after signature contract is known)

Flow:

1. Route reads raw bytes with size limit and captures required headers.
2. Adapter verifies signature; invalid signature → `401` with no DB writes and no detail leak.
3. Compute `provider_event_id` and `payload_hash`; insert into `payment_webhook_events` inside a transaction.
4. Unique violation on `(provider_code, provider_event_id)` → return `200` immediately (replay acknowledged, processed once).
5. Validate event amount/currency against invoice; mismatch → mark `failed`, audit, return `400` without marking paid.
6. Validate tenant/invoice relation server-side; unknown invoice → ignore/audit, never create money from thin air.
7. Apply state transition + attempt status + outbox notice in the same transaction.
8. Return `200` only after commit; provider retries on non-2xx are safe due to idempotency.

Tests: valid event once, duplicate delivery, invalid signature, tampered amount, wrong currency, unknown invoice, out-of-order older event, concurrent duplicate delivery.

---

## 7. Refunds and reconciliation (after D-19)

### Refund

- Owner initiates with explicit reason and amount; partial refunds validated against `paid - already_refunded`.
- Idempotency key prevents duplicate provider refunds.
- Provider success updates `billing_refunds` and invoice status; provider failure records failure without changing paid amount.
- No refund is inferred from a webhook alone without an internal refund row and matching provider reference.

### Reconciliation job

- Scheduled job fetches provider payment/report state for open/paid invoices and attempts.
- Compares provider state with DB; drift is logged and queued for owner review.
- Never marks `paid` from a reconciliation mismatch without signature-verified provider evidence and amount match.
- Test: matching state, provider paid but DB pending (explicit resolve), DB paid but provider refunded, amount mismatch, provider API error keeps DB unchanged.

---

## 8. Frontend (provider-neutral UI first)

| Surface | Change | Before D-19 |
|---|---|---|
| Owner payments section (`#/owner`) | Invoice/payment list with status chips, filters (tenant, status, date, currency), sort, refund action gated by permission. | Shows neutral states; checkout/refund buttons disabled with `PAYMENT_PROVIDER_NOT_CONFIGURED` copy. |
| Tenant billing panel | Current plan, invoices, open/paid/refunded states, empty state. | No provider names/payment method promises. |
| Portal billing tab | Keep honest empty/unavailable state from Phase 8. | Remains `not_available` until a verified paid invoice exists; no card fields. |
| Loading/Empty/Error/Success | All four states on every list/detail action. | Error copy must not expose provider secrets or internals. |
| Arabic RTL / English | Mirror existing layout and direction patterns. | No hardcoded provider brand names in translations. |
| Permission-driven UI | Hide/disable actions using server-provided permissions. | Server remains authoritative. |

Playwright E2E: owner payment filter/sort; tenant billing empty/paid; portal billing not-available; refund button unavailable before config; no card input anywhere.

---

## 9. Notifications (Stage 8 partial)

- Outbox rows are created by state transitions, not by browser actions.
- Events: `subscription_expiring`, `subscription_expired`, `invoice_paid`, `invoice_failed`, `refund_succeeded`.
- Payload contains tenant id, invoice id, status, dates, amount, currency — no PHI, no card data, no provider secret.
- Actual delivery provider (email/SMS) remains a separate decision; outbox can be built first.
- Test: correct event per transition, no event on failed signature, no duplicate event on webhook replay.

---

## 10. Verification plan

### Automated test layers

| Layer | Tests |
|---|---|
| Migration | New tables/columns/constraints/grants; no forbidden card columns; mirror matches DB. |
| Unit/service | Subscription state machine; effective expiry; invoice lifecycle; refund amount limits; outbox events. |
| Integration | Tenant isolation; owner vs tenant permissions; CSRF; no mass assignment; provider-not-configured errors; audit rows. |
| Webhook (after D-19) | Valid/invalid signature, replay, amount mismatch, currency mismatch, unknown invoice, concurrent duplicate. |
| Reconciliation (after D-19) | Match/drift/provider error cases; no false paid. |
| Frontend unit | Billing API client, DTO mapping, neutral unavailable states, permission gating. |
| Playwright E2E | Owner filter/sort, tenant billing states, portal billing empty, no card fields, RTL layout. |
| Contract | OpenAPI generated and checked; 102+ paths baseline must increase only with planned endpoints. |
| Security | Log redaction scan, no card data schema scan, RLS/permission checks, rate limit on webhook/checkout endpoints. |
| Quality gates | Backend typecheck/lint/tests, frontend typecheck/lint/tests/build, Playwright, OpenAPI regeneration diff, a11y at 800px and mobile. |

### Phase 9 completion criteria (Technical Closure only)

- All Roadmap Phase 9 deliverables implemented or explicitly documented as not available.
- All listed tests pass with no skipped/mocked API errors.
- Revenue reports count `paid` only, with refunds handled explicitly.
- Webhook replay processed once; invalid signature rejected.
- No card data in DB, logs, tests fixtures, or frontend bundle.
- Notices reflect real DB/provider state.
- D-19 decision recorded in `DECISIONS.md`.
- Docs updated: `PHASE9_STATUS.md`, `API_CONTRACT`, `MIGRATIONS`, `SECURITY_MODEL`, `TEST_COVERAGE`, `KNOWN_LIMITATIONS`, `CLINICAL_WORKFLOW` if billing touches patient flows, `README`.
- **Technical Closure only; no Production Approval claim.**

---

## 11. Dependencies and risks

### Dependencies

- Phase 4 `subscription_plans` / `subscriptions`.
- Phase 8 portal billing empty state and portal session.
- D-19 decision + provider sandbox credentials.
- Legal/regulatory review of provider terms.
- Email/SMS delivery decision for notice dispatch (outbox can be built first).
- Secrets management (env scaffold now; Secrets Manager in Phase 10).

### Risks and mitigations

| Risk | Mitigation |
|---|---|
| Provider API/event schema changes | Adapter isolates mapping; contract tests pin expected events. |
| Local method constraints | Confirm launch methods in D-19; never promise unsupported methods in UI. |
| False `paid` state | Only signature-verified webhook with amount match can mark paid; return URLs are informational only. |
| PCI scope creep | Hosted checkout/managed fields only; no raw card fields in platform code. |
| Duplicate charges/refunds | Idempotency keys + webhook event uniqueness + refund limits. |
| Tenant data leak | Server-resolved tenant id; explicit permission checks; RLS where applicable. |
| Currency mismatch | Snapshot currency on invoice; reject mismatch at webhook and reconciliation. |

---

## 12. Current next action

1. Present `docs/PHASE9_PAYMENT_PROVIDER_REVIEW.md` to the owner and obtain D-19.
2. In parallel, implement only Step 1–3 and interface-only Step 4, with tests from §10 that do not require a provider.
3. After D-19, implement Steps 5–7 and complete verification.

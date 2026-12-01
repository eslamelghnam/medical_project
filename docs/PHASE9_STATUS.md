# Phase 9 status — Billing & Payments provider-neutral foundation

**Status:** Implemented and verified as **Technical Closure only**. Full Phase 9 is **blocked on D-19**. This is **not Production Approval**.  
**Date:** 2026-11-30  
**Decision owner:** Product/business owner. No provider has been selected; no live or sandbox payment operation was attempted. No commit, tag, push or pull request was created.

## 1. What is complete

### Database and data integrity

- Forward-only migration `backend/migrations/0011_phase9_billing_foundation.sql` after applied `0010`; no earlier migration was edited.
- New tables: `billing_invoices`, `payment_attempts`, `payment_webhook_events`, `billing_refunds`, `billing_notification_outbox`.
- All billing tables use `ENABLE ROW LEVEL SECURITY` and `FORCE ROW LEVEL SECURITY`; tenant rows are bound by composite foreign keys and `app.current_tenant_id()`.
- Append-only `UPDATE`/`DELETE` triggers protect invoices, attempts, webhook events and refunds. Refunds are capped at invoice total minus prior refunds by a database trigger.
- Unique `(subscription_id, period_start, period_end)` prevents duplicate renewal invoices. Unique `(provider_code, provider_event_id)` makes verified-event processing idempotent.
- A forward-only `UNIQUE (tenant_id, subscription_id)` on `tenant_subscriptions` supports the tenant-scoped outbox reference.
- No card number, expiry, CVV, raw provider payload or secret column exists. Drizzle mirrors and `billingIntegrityTriggers` describe the SQL for test comparison.

### Provider-neutral payment boundary

- `backend/src/payments/provider.ts` and `registry.ts` define the adapter contract and registry.
- The `none` adapter fails closed with `PAYMENT_PROVIDER_NOT_CONFIGURED` / HTTP 503.
- Checkout and refund never invent success; they delegate to a configured adapter and otherwise return 503 without writing an attempt.
- `POST /api/v1/payments/webhooks/:providerCode` is isolated under a raw-body scope and is the only CSRF-exempt route. Authenticity must come from adapter signature verification over raw bytes.
- `processVerifiedEvent(event, payloadHash)` validates amount/currency, rejects terminal invoices, deduplicates provider event ids, stores only a SHA-256 payload digest and never logs raw payloads.
- Provider secrets and webhook bodies are redacted from logs/errors.

### Billing lifecycle

- Plan-snapshot invoice creation: price, currency, plan name and period are read from stored subscription/plan data, never from client input.
- Owner/tenant reads are server-scoped; tenant staff cannot see another tenant’s invoices.
- Subscription expiry, renewal-invoice generation and reasoned transitions append history instead of deleting or silently rewriting state.
- `expired` remains terminal on the legacy platform status endpoint. Billing’s verified-invoice path and reasoned owner reinstatement path may reactivate it with a future `expires_at`.
- Net revenue is gross paid invoices minus succeeded refunds only; requested/failed refunds do not reduce revenue.
- Notification outbox rows use deterministic dedupe keys. The processor scans but reports `{ delivered: 0, unavailable: true }` and leaves rows pending; no delivery is claimed without a receipt.

### API and frontend

- Strict Zod schemas in `backend/src/schemas/billing.ts`; unknown keys rejected, no mass assignment.
- Routes in `backend/src/routes/billing.ts` wired through `backend/src/app.ts`; platform/tenant guards are `requirePlatformPermission()` and `requirePlatformOrTenantPermission()`.
- OpenAPI source and generated contract updated: **113 paths / 138 operations** (baseline before Phase 9: 102 / 126).
- New frontend client `src/lib/billingApi.ts` with provider-neutral DTOs.
- Owner dashboard payments section: invoices, net revenue, issue invoice, refund, expiry/renewal/notification jobs, D-19 unavailable banner and action errors.
- Tenant settings billing panel: subscription/invoices, honest unavailable state and disabled checkout before D-19.
- Patient portal billing remains `{ status: 'not_available', items: [], message }`.

## 2. Verification actually run (final working tree)

| Check | Result |
| --- | --- |
| `npm --prefix clinic_saas/backend test` | ✅ 18 files / 121 tests passed |
| `npm --prefix clinic_saas/backend run typecheck` | ✅ passed |
| `npm --prefix clinic_saas/backend run lint` | ✅ passed |
| `npm --prefix clinic_saas/backend run openapi` | ✅ `113 paths / 138 operations` |
| `npx vitest run` in `clinic_saas` | ✅ 19 files / 98 tests passed |
| `npm --prefix clinic_saas run lint` | ✅ passed |
| `npm --prefix clinic_saas run build` | ✅ passed (pre-existing >500 kB chunk warning only) |
| `npm --prefix clinic_saas run test:e2e` | ✅ 4 Playwright Chromium tests passed |

New Phase 9 tests cover migration schema/guards, no-card-column scan, immutability/refund cap, fail-closed checkout/refund, verified-event idempotency and mismatch rejection, authorization, jobs and owner/tenant UI states. They use synthetic data and an embedded PostgreSQL harness only. No lint rule, `@ts-ignore`, `@ts-expect-error`, `any` escape or test-only bypass was introduced.

**Phase 10 update (working tree):** the counts above are the Phase 9 closure snapshot. Phase 10 later added forward-only `0012_phase10_hardening.sql` and further billing regressions (server-derived invoice period/due date, verified-paid reinstatement, terminal `cancelled`, cancelled non-revival, refund-cap race and revenue `refunded`/union-currency handling). The Phase 10 final regression is backend 18 files / 129 tests, frontend 19 files / 98 tests and Playwright 4 tests. See [`PHASE10_STATUS.md`](PHASE10_STATUS.md). D-19 remains open and no concrete adapter or live payment was added.

## 3. D-19 — still open

The recommendation packet is in [`PHASE9_PAYMENT_PROVIDER_REVIEW.md`](PHASE9_PAYMENT_PROVIDER_REVIEW.md): Paymob first, PayTabs second, Fawaterak invoice-first fallback, HyperPay only with written Egypt availability/pricing; Stripe is not recommended.

Still required from the owner before any provider-specific work:

1. Select the provider and confirm written fees, settlement cycle, refund rules and currency support.
2. Provide sandbox credentials, KYB/activation status and webhook signing details.
3. Confirm signature algorithm and event-to-invoice mapping.
4. Approve/correct the proposed catalog, prices, limits, trial length and grace period in [`PHASE9_SUBSCRIPTION_DESIGN.md`](PHASE9_SUBSCRIPTION_DESIGN.md).
5. Complete DPA/data-residency/PCI/legal review and decide whether recurring auto-charge is in scope.

Until then: `providerConfigured=false`, `providerCode=none`, checkout/refund return `503`, and no provider HTTP call exists.

## 4. Remaining work before full Phase 9 Technical Closure

- Implement the selected adapter: checkout, refund, signature verification and provider event mapping.
- Add provider-specific sandbox integration tests: valid/invalid signature, replay, amount/currency mismatch, paid/failed/refunded events, checkout URL creation and refund behavior.
- Add reconciliation against provider settlement/payout reports; never mark paid from an unverifiable response.
- Replace honest unavailable UI states with provider-specific, truthful copy only after verified sandbox results.
- Re-run the full regression after adapter work and update this status document.

## 5. Explicit non-claims

No real payment, sandbox transaction, card storage, provider certification, PCI compliance, tax calculation, settlement, reconciliation, auto-charge, SMS/email delivery or Production Approval is claimed. Phase 9 is a provider-neutral, fail-closed foundation pending D-19.

# Phase 9 — Subscription catalog and lifecycle design

**Status:** proposed design, not commercial approval. Prices below are recommended list prices in EGP and must be confirmed by the user/business owner before they are seeded into `subscription_plans`. No price is hardcoded into the payment adapter or browser bundle.

## 1. Catalog recommendation

| Tier | Plan code | Monthly | Yearly | Trial | Intended use | Proposed limits |
| --- | --- | ---: | ---: | ---: | --- | --- |
| Solo clinic | `solo_monthly` / `solo_yearly` | 1,499 EGP | 14,990 EGP | 14 days | One clinician, one branch | 1 doctor, 1 branch, 1,000 patients |
| Multi-doctor clinic | `multi_monthly` / `multi_yearly` | 3,499 EGP | 34,990 EGP | 14 days | Growing clinic with several doctors | 5 doctors, 3 branches, 5,000 patients |
| Medical complex | `complex_monthly` / `complex_yearly` | 8,999 EGP | 89,990 EGP | 14 days | Multi-branch medical complex | 20 doctors, 10 branches, 25,000 patients |

Notes:

- Yearly prices are approximately two months free compared with twelve monthly payments; they are proposals, not discounts promised in code.
- Amounts are stored as `price_minor` (piasters for EGP). Example: `1,499 EGP` is `149900`.
- The existing `subscription_plans` table already stores `billing_interval`, `price_minor`, `currency_code`, `trial_days`, `features` and `limits`. Phase 9 does **not** add a second pricing source.
- Invoice amounts and periods are snapshotted from this table at invoice creation. A later plan price change never rewrites an issued invoice.
- Provider fees, settlement deductions, taxes and refunds are not included in these list prices and remain subject to D-19 written commercial terms.

## 2. Trial policy

1. A new tenant receives `trial` status with `starts_at` and `expires_at = starts_at + trial_days`.
2. Trial access is read/write for the tenant’s own data; it is never an excuse to skip MFA, RBAC, tenant isolation or audit logging.
3. No payment is taken during trial. The UI must say “فترة تجريبية” and show the exact expiry date.
4. Conversion to `active` requires a verified paid invoice or an explicit platform-owner reinstatement with a reason. A browser callback alone never converts a trial.
5. When trial expiry is reached without verified payment, the subscription is first moved to `grace` by the renewal sweep (if configured), then to `expired` by the expiry job.

## 3. Renewal policy

- `POST /billing/subscriptions/generate-renewals` scans subscriptions expiring within seven days and creates one renewal invoice per subscription/period.
- The renewal period is `[expires_at, expires_at + interval)`, where interval is 30 days for monthly and 365 days for yearly plans. The unique key `(subscription_id, period_start, period_end)` prevents duplicate renewal invoices.
- Invoice `due_at` defaults to seven days after `period_start`. The owner may supply a different explicit due date, but never a client-supplied amount.
- Auto-charge is **not enabled** in this phase. When D-19 is closed and a provider adapter supports consent-based recurring charges, that behavior requires its own explicit decision. Until then the tenant sees “متابعة الدفع” and the server generates a checkout only if the adapter is configured.
- A verified payment event extends `expires_at` to the invoice `period_end` and marks the invoice paid. A failed, cancelled or tampered event never changes subscription dates.

## 4. Grace and expiry

- `grace` is a short, explicit read-only window (recommended: 3 days) after a missed renewal. It is stored as a real subscription status, not inferred from a stale browser value.
- `effectiveSubscriptionStatus()` treats any stored `trial`, `active` or `grace` row whose `expires_at` is in the past as `expired` for API reads. This closes the window where a stale stored status could overstate access.
- `POST /billing/subscriptions/expire` is an owner-triggered job that writes `expired`, appends subscription history and queues one tenant notice. It never deletes data.
- `expired` no longer permits a meaningless `expired → expired` owner transition. Allowed exits are:
  - `expired → active` after verified payment or a reasoned owner reinstatement;
  - `expired → cancelled` for a deliberate end of service.
- Invoices already issued remain readable after expiry; expiry does not erase financial history.

## 5. Cancellation

- `cancelled` is terminal. It is an internal status spelled with one “l”; the API does not silently rewrite it to the American spelling.
- Cancellation requires a reason and is appended to `subscription_history`.
- Cancelling a subscription never deletes invoices, attempts, webhook ledger rows or refunds. It does not mark an unpaid invoice as paid.
- A paid invoice may still be refunded after cancellation through the verified refund path, subject to the refund cap trigger.

## 6. Refund policy

- Refund amount is minor units, must be positive and cannot exceed the invoice total minus earlier refunds. The database trigger is the final guard.
- Refund is requested only through the server and only when a concrete provider adapter is configured. Before D-19 the endpoint returns `503 PAYMENT_PROVIDER_NOT_CONFIGURED`.
- Revenue reporting is net of succeeded refunds; a requested or failed refund does not reduce reported paid revenue.

## 7. Notification policy

- Billing state changes append rows to `billing_notification_outbox` with a deterministic `dedupe_key`.
- `POST /billing/notifications/process` scans pending rows but reports `delivered: 0, unavailable: true` because no SMS/email transport is selected. No row is marked sent without a real delivery receipt.
- Provider webhooks and browser actions never directly mark a notice delivered.

## 8. Decisions still required

- D-19: payment provider, sandbox credentials, signature algorithm, event mapping, checkout/refund endpoints and written fees/settlement terms.
- Commercial approval of the proposed tier names, prices, limits and grace length.
- Written decision on whether recurring auto-charge is in scope after D-19. Until then the system is provider-neutral Technical Closure only.

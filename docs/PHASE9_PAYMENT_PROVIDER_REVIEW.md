# Phase 9 — D-19 Payment Provider Decision Packet

Status: **Decision required from product owner**. No provider has been selected and no provider-specific payment integration exists. The provider-neutral billing foundation is implemented; see [`PHASE9_STATUS.md`](PHASE9_STATUS.md).

Checked: 2026-11-29. Public pages can change; commercial fees quoted below are deliberately not invented. Where a provider does not publish a verifiable price, this document says so.

## 1. Scope read from Roadmap

Phase 9 deliverables (`docs/production-planning/IMPLEMENTATION_ROADMAP.md` §Phase 9):

- Invoice lifecycle.
- Subscription renewal / grace / cancellation / suspension.
- Provider adapter **after** the D-19 decision.
- Payment webhook endpoint with signature verification and idempotency.
- Refund flow.
- Tenant billing page.
- Owner payment/refund wiring.
- Expiry/renewal notification jobs (Stage 8 partial).
- Frontend surfaces: owner payments section, portal billing tab, tenant billing panel.

Acceptance constraints that matter most for provider choice:

- Revenue reports count `paid` only.
- A replayed webhook is processed once.
- Invalid signatures are rejected.
- Subscription state matches DB dates/status.
- **No card data is stored in the platform DB.**
- Notices reflect provider state honestly.

D-19 (`docs/production-planning/DECISIONS.md` §D-19) already mandates a provider adapter interface and rejects hardcoding Stripe, storing card data, and skipping invoices.

## 2. Candidate set for the Egyptian market

### Compared options

| Provider | Egypt availability (evidence) | Fees / activation (verifiable) | Payment methods | Integration & PCI | Webhooks / callbacks | Sandbox | Fit for this SaaS | Verdict |
|---|---|---|---|---|---|---|---|---|
| **Paymob** | Strong. Egyptian dashboard `eg.dashboard.paymob.com`; docs list Egypt base URL `https://accept.paymob.com/` and local wallets. | No public price table. FAQ exposes “subscription fees or commissions” and “activation time” questions, but answers are not in public HTML. Business verification + merchant account required. Quote needed. | Cards (Visa/Mastercard/Amex/MADA/OmanNet via region), Vodafone Cash, Orange Cash, e& money, We Pay, Apple/Google Pay, BNPL in Egypt, in-person Tap to Pay. | Hosted checkout, embedded Pixel, payment links, SDKs, plugins, **Subscriptions** product. Card data handled by Paymob. Hosted flow keeps platform out of card scope. | Docs explicitly say result arrives through a webhook; webhook endpoint is in the API checklist. Exact signature scheme must be confirmed from provider docs during adapter work. | Explicit Sandbox (test) and Production environments; mode controlled by keys/integration IDs. | Best match: local methods + recurring product + webhooks + sandbox + regional support. | **Recommended first choice**, subject to commercial quote and legal/KYB review. |
| **PayTabs** | Available: country selector includes Egypt and there is a dedicated Egypt page (`ai.paytabs.com/en/egypt`). | Public pricing page shows KSA SuperApp prices only (SAR 49/month, card rates) and explicitly says pricing is testing-phase/subject to change. Payment Gateway pricing is “Get Started”/sales-only. Egypt gateway quote needed. | Hosted Payment Page supports “All” methods; APMs direct methods documented. Egypt-specific method list must be confirmed in sales/onboarding. | Strong docs: Hosted PayPage, embedded HPP, Invoices, PayLinks, Managed Form, Own Form; **Repeat Billing & Agreements** and **Token-Based Transactions**. PCI note: Own Form = SAQ D; Hosted/Invoices/PayLinks avoid direct card handling. | Post-payment response and callback flows documented across HPP/Invoices/PayLinks; exact webhook signature model must be verified per endpoint. | Test/demo environment is part of the integration guides; confirm credentials during onboarding. | Strong regional alternative, especially if multi-country expansion is planned. More integration choices = more decisions during adapter work. | **Recommended second choice.** |
| **Fawaterak / Fawaterk** | Egyptian company, Giza address; healthcare is an explicitly listed industry. | Public site says “percentage determined according to the industry” and “no administrative expenses”; no numeric rate published. Quote needed. Merchant account via “Join Us”. | Visa, Mastercard, Meeza, Fawry, mobile wallets, cash collection; 15+ methods; 7 payment pages; plugins. | Invoice/payment-link first, no website required, real-time reports, PCI badge shown. Docs are JS-rendered (`app.fawaterk.com/documentation`) and could not be machine-read here. Automatic recurring/tokenization capability is **not verified**. | Likely callback/webhook based, but not verifiable from static public page; must be confirmed. | “Try it Free” / demo request; sandbox details need confirmation. | Excellent for invoice-first local collection and clinics; weaker evidence for automated SaaS renewals. | **Good fallback for invoice-first MVP**, not the default if automatic renewals are required. |
| **HyperPay** | Conflicting public signals: homepage FAQ says “we serve in Jordan, Egypt, KSA, Lebanon, and UAE, each has different pricing”; country blurb lists UAE, Jordan, Oman, Qatar, Iraq, Lebanon, Bahrain and omits Egypt. Sales confirmation required. | Pricing depends on company registration country; FAQ directs to `bd@hyperpay.com`. No public rate card. | Global/regional/local methods, prepaid, PayPal, mobile payment; exact Egypt set to confirm. | Tokenization, recurring billing, pre-auth, anti-fraud, no-redirection, PCI DSS Level 1. Mature platform. | Webhooks/notifications exist in the platform, but exact scheme must be confirmed. | Merchant sandbox exists in integration guide; credentials via sales. | Enterprise/regional fit, but Egypt ambiguity and sales-led onboarding add delay. | **Conditional shortlist** only after written Egypt availability confirmation. |
| **Amazon Payment Services (PayFort)** | Regional MENA PSP; Egypt coverage and current entity/contract terms could not be verified from this environment (public page unavailable). | Not publicly verifiable here; sales quote required. | Cards and regional methods; exact Egypt set to confirm. | Mature recurring/tokenization features historically, but current Egypt terms must be re-verified. | Webhooks exist; scheme must be confirmed. | Sandbox exists historically; confirm access. | Possible enterprise option, but evidence gathered here is insufficient. | **Not shortlisted until verified.** |

### Explicitly not recommended for this phase

| Provider | Reason |
|---|---|
| **Stripe** | The public supported-country list at `https://stripe.com/global` (checked 2026-11-29) does **not** include Egypt. Using it would require a non-Egypt entity (e.g. Atlas/US) plus tax, legal and settlement complexity. D-19 already rejects hardcoding Stripe. |
| **PayPal** | Region-gated public fee/business pages were not retrievable; no evidence of local Egyptian methods such as Fawry/Meeza/wallets. International-card checkout only is a poor primary fit for local clinic subscriptions. |
| **Checkout.com** | No Egypt availability evidence found in public pages reachable here. Treat as unverified, not a primary candidate. |

## 3. Sources checked

- Stripe global availability: https://stripe.com/global — country list checked in browser on 2026-11-29; Egypt absent.
- Paymob docs overview: https://developers.paymob.com/paymob-docs/getting-started/overview — last updated 2026-08-03; payment methods, webhook result, sandbox/live, Egypt base URL, integration prerequisites.
- Paymob homepage: https://paymob.com/en — subscriptions, checkout, instant settlement, payouts, cards/wallets.
- Paymob FAQ: https://paymob.com/support/faqs — refund/void/test-before-activation/fees questions exist; numeric answers are not exposed in static HTML.
- PayTabs pricing: https://www.paytabs.com/en/pricing/ — Egypt in country selector; gateway pricing sales-led; KSA SuperApp prices explicitly testing-phase.
- PayTabs Egypt: https://ai.paytabs.com/en/egypt
- PayTabs docs: https://docs.paytabs.com/manuals/Find-Your-Fit-Start-Building/ , https://docs.paytabs.com/manuals/PT-API-Endpoints/Introduction , https://docs.paytabs.com/manuals/PT-API-Endpoints/Integration-Types-Manuals/-Landing-Page — HPP, invoices, PayLinks, managed/own form, repeat billing, tokenization, PCI notes.
- Fawaterak homepage: https://fawaterak.com/ — Egypt address, healthcare industry, 15+ methods, fee-by-industry, docs link.
- Fawaterak docs: https://app.fawaterk.com/documentation — JS-rendered; no machine-readable detail from this environment.
- HyperPay homepage/FAQ: https://www.hyperpay.com/ — tokenization, recurring, PCI DSS Level 1, Egypt pricing statement and conflicting country list.

## 4. Recommendation for D-19

**Recommendation: choose Paymob as the primary provider, with PayTabs as the documented second option.**

Rationale:

1. **Recurring billing is core to the subscription product.** Paymob advertises a Subscriptions product; PayTabs documents repeat billing and tokenization. Fawaterak's recurring capability is not verified.
2. **Local payment coverage matters in Egypt.** Paymob documents cards plus Egyptian wallets and BNPL; Fawaterak is strongest on Fawry/Meeza/cash but weaker on verified automation.
3. **PCI scope must stay low.** Hosted checkout / HPP / payment links keep card data at the provider. The platform stores only opaque provider references, never PAN/CVV.
4. **Phase 9 acceptance needs webhooks + sandbox.** Paymob documentation explicitly covers both. PayTabs also has mature integration docs. Both are implementable behind the same adapter contract.
5. **Provider independence is preserved.** The chosen adapter is one implementation behind `PaymentProviderAdapter`; changing to PayTabs/Fawaterak/HyperPay later must not alter invoice, subscription, portal, or reporting tables.

This is a **technical recommendation, not a commercial or legal approval**. Final D-19 requires the product owner's choice plus written confirmation of fees, activation/KYB documents, Egypt settlement, refund policy, and data-processing terms.

## 5. What the owner must decide

Please answer these before concrete adapter implementation:

1. **Provider**: Paymob (recommended) / PayTabs / Fawaterak / HyperPay / other.
2. **Renewal mode**: automatic provider-managed recurring charge, or platform-generated invoice + payment link per cycle.
3. **Currency**: EGP only, or multi-currency with documented FX handling.
4. **Methods to launch**: cards only, or cards + Meeza + Fawry + Vodafone/Orange Cash + Apple/Google Pay.
5. **Merchant entity and KYB**: Egyptian registered company? Individual/solo doctor? Who signs the provider contract?
6. **Refund policy**: who initiates, what window, who approves, whether partial refunds are required.
7. **Settlement/bank account** and reporting/accounting export needs.
8. **Legal/regulatory review**: provider DPA, data residency, PCI attestation, tax/invoicing requirements.

## 6. Boundary: now vs after D-19

### Implementable now, without a provider decision

- Forward-only provider-neutral billing schema: invoices, payment attempts, webhook events, refunds, notification outbox.
- Subscription state machine and invoice lifecycle in backend services.
- Provider adapter **interface and registry** with a `none` implementation that returns an explicit unavailable error.
- Generic OpenAPI/SDK DTOs and frontend empty/unavailable states.
- Permission checks, tenant isolation, idempotency envelope, audit logging design.
- Tests for state machine, invoice immutability after paid, tenant/owner authorization, `no provider configured` behavior, and no-card-data schema scan.

### Requires D-19 before implementation

- Concrete HTTP client calls, base URLs, auth, and request/response mapping.
- Webhook signature algorithm, event envelope, replay window, and event-type mapping.
- Checkout/session creation and refund API calls.
- Sandbox credentials, live activation, fee accounting.
- Reconciliation job against provider reports.
- Expiry/renewal notices that quote actual provider status.
- Any UI copy promising a provider name or payment method.

## 7. Decision record update

D-19 remains **open** until the owner selects a provider. When decided, update `docs/production-planning/DECISIONS.md` with:

- Selected provider and rejected alternatives.
- Renewal mode and launch payment methods.
- Commercial/legal confirmations attached or linked.
- Adapter id used in configuration (never a hardcoded code path assumption in domain services).

# Eyadaty Pro

Eyadaty Pro is a multi-tenant clinic management application. The repository contains:

- `backend/` — Node.js 22 + TypeScript + Fastify + Zod + Drizzle/PostgreSQL 16 API with shared-schema tenant isolation, RLS, server-side sessions, CSRF, TOTP MFA, and append-only audit logs.
- `src/` — React + TypeScript + Tailwind CSS + Lucide React frontend with Arabic RTL layout and hash-based routes.
- `docs/` — production planning and verified phase status reports.

## Current verified phase

Phase 8 (prescriptions, laboratory workflows and patient portal) is implemented on top of the technically closed Phases 6 and 7. It adds the tenant medication catalog, contraindication checks with conflict blocking, append-only/verified lab results, and real portal session/data wiring with server-side patient selection. Forward-only migration `0010_phase8_clinical_portal.sql` adds the new tables, permissions, RLS/FORCE RLS and append-only/verification guards; applied migrations `0001`–`0009` were not edited. See [`docs/PHASE8_STATUS.md`](docs/PHASE8_STATUS.md) for scope, Entry Gate, exclusions, verification results and limitations. The closed baselines remain documented in [`docs/PHASE7_STATUS.md`](docs/PHASE7_STATUS.md) and [`docs/PHASE6_STATUS.md`](docs/PHASE6_STATUS.md). This repository is not Production Ready and no compliance certification is claimed.

Phase 9 (billing and payments) has a **provider-neutral Technical Closure foundation**: forward-only migration `0011_phase9_billing_foundation.sql`, invoices, attempts, webhook ledger, refunds, notification outbox, owner/tenant APIs, jobs, OpenAPI contract and honest UI states. Checkout/refund fail closed with `503 PAYMENT_PROVIDER_NOT_CONFIGURED`; no provider adapter, credential, card data or real/sandbox payment exists. See [`docs/PHASE9_STATUS.md`](docs/PHASE9_STATUS.md) for exact scope and verification results.

**D-19 remains open:** no payment provider, signature algorithm, settlement terms or sandbox access has been selected. See [`docs/PHASE9_PAYMENT_PROVIDER_REVIEW.md`](docs/PHASE9_PAYMENT_PROVIDER_REVIEW.md), [`docs/PHASE9_IMPLEMENTATION_PLAN.md`](docs/PHASE9_IMPLEMENTATION_PLAN.md), [`docs/PHASE9_SUBSCRIPTION_DESIGN.md`](docs/PHASE9_SUBSCRIPTION_DESIGN.md) and [`docs/production-planning/DECISIONS.md`](docs/production-planning/DECISIONS.md). Full Phase 9 is not complete until D-19 is decided and provider-specific verification passes.

Completed earlier phases are documented in [`docs/PHASE2_STATUS.md`](docs/PHASE2_STATUS.md), [`docs/PHASE3_STATUS.md`](docs/PHASE3_STATUS.md), [`docs/PHASE4_STATUS.md`](docs/PHASE4_STATUS.md), and [`docs/PHASE5_STATUS.md`](docs/PHASE5_STATUS.md).

## Local development

```bash
# backend
npm --prefix clinic_saas/backend run typecheck
npm --prefix clinic_saas/backend run lint
npm --prefix clinic_saas/backend test
npm --prefix clinic_saas/backend run openapi

# frontend
npm --prefix clinic_saas run lint
npm --prefix clinic_saas test
npm --prefix clinic_saas run build
npm --prefix clinic_saas run test:e2e
```

Backend setup details, environment variables, and the full endpoint table are in [`backend/README.md`](backend/README.md).

Reference documents: [`SECURITY.md`](docs/SECURITY.md) (authorization matrix, tenant isolation, MFA signing/verification rules, portal authorization), [`CLINICAL_WORKFLOW.md`](docs/CLINICAL_WORKFLOW.md) (state machines and correction rules), [`API_CONTRACT.md`](docs/API_CONTRACT.md) (DTOs, canonical timeline and portal endpoints), [`MIGRATIONS.md`](docs/MIGRATIONS.md) (0001–0010 chain and rollback notes), [`TEST_COVERAGE.md`](docs/TEST_COVERAGE.md), and [`KNOWN_LIMITATIONS.md`](docs/KNOWN_LIMITATIONS.md). Local synthetic application logins are documented in [`LOCAL_TEST_CREDENTIALS.md`](docs/LOCAL_TEST_CREDENTIALS.md). Short top-level pointers are available at [`PHASE6_STATUS.md`](PHASE6_STATUS.md), [`PHASE7_STATUS.md`](PHASE7_STATUS.md) and [`PHASE8_STATUS.md`](PHASE8_STATUS.md).

One-time owner/staff activation tokens are returned only once, hashed at rest, never logged, never placed in URLs, and never used as sessions. No public registration or temporary plaintext password exists.

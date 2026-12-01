# Eyadaty Pro — Production Planning

**Status:** Phases 1–8 are complete; phases 6, 7 and 8 are **technically closed**. The Phase 9 provider-neutral billing foundation is implemented and verified, but full Phase 9 is blocked on D-19. Nothing here is Production Approved.  
**Prepared:** 2026-11-26  
**Source of truth for current-state findings:** `clinic_saas/EYADATY_PRO_FULL_AUDIT.md`, re-verified against the actual source under a read-only constraint.

This directory contains the architecture and execution plan for converting the current Eyadaty Pro React prototype into a secure, multi-tenant, production SaaS platform. The existing frontend must be preserved as the visual and interaction foundation; the mock data and fake authorization layers must be replaced gradually.

## Documents

| Document | Purpose |
|---|---|
| `ARCHITECTURE.md` | Recommended technology stack, system boundaries, tenancy model, infrastructure, and operational architecture. |
| `DATABASE_SCHEMA.md` | Normalized entities, relationships, constraints, indexes, tenant ownership, and Mermaid ER diagram. |
| `SECURITY_MODEL.md` | Threat model, authentication, authorization, tenant isolation, medical-data protection, and verification tests. |
| `API_SPECIFICATION.md` | API domains, conventions, endpoint catalog, validation, errors, pagination, rate limits, and versioning. |
| `MIGRATION_PLAN.md` | How to replace mock data with real APIs without rebuilding or regressing the existing UI. |
| `IMPLEMENTATION_ROADMAP.md` | Phases 2–11 with deliverables, dependencies, acceptance criteria, tests, risks, and integrated pages. |
| `DECISIONS.md` | Architectural decision records, tradeoffs, rejected alternatives, assumptions, and open questions. |

## Recommended stack at a glance

| Layer | Decision |
|---|---|
| Frontend | Keep Vite + React 19 + TypeScript + Tailwind 4 + lucide-react; add TanStack Query, Zustand, React Hook Form + Zod, React Router, generated OpenAPI client. |
| Backend | Node.js 22 LTS + TypeScript + Fastify + Zod + Drizzle ORM. REST JSON API with OpenAPI 3.1. |
| Database | PostgreSQL 16 with tenant_id on all tenant-owned tables and database-level Row-Level Security (RLS). |
| Cache/jobs | Redis 7 for rate limits, short-lived cache, and BullMQ background jobs. |
| Files | Private S3-compatible object storage with presigned URLs, encryption, malware scanning, and no public object URLs. |
| Auth | Argon2id passwords; opaque server-side sessions in httpOnly/Secure/SameSite=Strict cookies; TOTP MFA for privileged roles; OTP for patient portal access. |
| Hosting | Containerized AWS ECS Fargate + ALB, RDS Postgres, ElastiCache Redis, S3, CloudFront, Route 53, ACM. Region to be confirmed by data-residency review. |
| Observability | Pino structured logs, OpenTelemetry traces, Sentry error tracking, Prometheus/Grafana metrics, health checks, PITR backups. |

## Critical risks

1. **Cross-tenant data leakage** — mitigated by server-resolved tenant context plus PostgreSQL RLS, not frontend checks.
2. **Patient privacy breaches** — current hash-param patient access and client-controlled OTP session must be removed before real data.
3. **Conflicting patient identities in demo data** — no current mock patient data may be migrated as real data.
4. **False medical/compliance claims** — hardcoded "safe", "approved", "signed", "OTP verified", NPHIES/HIPAA/SSL text must be removed or genuinely backed by records.
5. **Client-only authorization** — every guard must be replicated and enforced server-side; frontend hiding is not security.
6. **Unverified data residency and payment provider** — recorded as open decisions, not invented. The provider-neutral billing foundation fails closed; no real checkout/refund exists until D-19.

## Recommended next milestone

**D-19 + provider-specific Phase 9 completion.** The provider-neutral foundation is done: `0011` billing schema, invoices, attempts, webhook ledger, refunds, outbox, owner/tenant APIs, jobs and UI honest states. D-19 must choose the provider and written commercial/legal terms before any real payment operation. Portal billing still returns `not_available`. See `../PHASE9_STATUS.md`, `../PHASE9_PAYMENT_PROVIDER_REVIEW.md` and `IMPLEMENTATION_ROADMAP.md`.

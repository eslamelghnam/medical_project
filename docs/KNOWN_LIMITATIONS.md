# Known limitations and non-claims (Phases 6, 7, 8, Phase 9 foundation and Phase 10 closure)

## Status

- This repository is **not Production Ready** and **not certified Compliant**. No legal, medical, HIPAA, GDPR, PDPL or similar compliance claim is made.
- Phase 6 remediation is complete and **technically closed** after the user's preliminary approval. This is **Technical Closure only**, not Production Approval.
- Phase 6 was closed as **Technical Closure only**; the user then explicitly opened Phase 7. Phase 7 is implemented, verified and **technically closed**, but it is **not Production Approved**.
- Phase 7 was closed as **Technical Closure only**; the user then explicitly instructed the project to continue. Phase 8 is implemented, verified and **technically closed**, but it is **not Production Approved**.
- Phase 9 is **implemented as a provider-neutral Technical Closure foundation only**. No commit, tag, push or pull request was created.
- Phase 10 reached **Technical Closure only** after the full local audit, fixes and regression. It is **not Production Ready** and not Production Approved.
- Phase 10 final regression was backend 18 files / 129 tests; launch-preparation regression was backend 22 files / 139 tests; focused-remediation regression is **backend 22 files / 140 tests passed**; Frontend 20 files / 101 tests passed; Playwright 4 tests passed; typecheck, lint, build, CSP checks and OpenAPI regeneration/check all passed. OpenAPI: 113 paths / 138 operations.
- A focused security remediation was completed locally for F6/F8/F9. It is **Technical Closure only** for the local code paths; see [`FOCUSED_SECURITY_REMEDIATION.md`](FOCUSED_SECURITY_REMEDIATION.md). Production Approval is not claimed.
- **D-19 remains open.** No payment provider, sandbox credentials, signature algorithm, checkout/refund endpoint or written fee/settlement terms were selected. Checkout and refunds fail closed with `503 PAYMENT_PROVIDER_NOT_CONFIGURED`.

## Functional scope not implemented

- The Phase 8 patient portal exposes signed/verified clinical data and server-authorized messages, but no SMS/email/WhatsApp delivery provider is configured; sending a message does not notify a doctor or prove delivery.
- **Provider-neutral billing/invoicing is implemented** (invoices, attempts, webhook ledger, refunds, notification outbox, owner/tenant APIs). **No real payment is implemented:** no provider adapter, HTTP call, signature algorithm, checkout URL, refund call, sandbox credential or live/sandbox transaction exists until D-19 is closed. Portal billing remains an explicit `not_available` empty state.
- Claims, insurance, external pharmacies, a full LIS, recurring auto-charge and provider-specific reconciliation are not implemented. Provider fees, taxes, settlement deductions and commercial terms are not encoded.
- The tenant medication catalog is empty by default; no drug database, interaction repository, allergy decision support or external terminology service is shipped. A contraindication `clear` result means “no match in the checked data”, and `unknown` is explicitly non-conclusive.
- ICD-10 codes are optional and format-validated only; no code catalogue is shipped.
- Lab results are append-only text values with reference ranges and verification state; no attachments, instruments, HL7/FHIR integration or full LIS are implemented.
- Phase 7 document linking stores **metadata only**: no private storage provider, upload flow, signed URL, thumbnail or download is implemented; `downloadUrl` is always `null`.
- Phase 7 observations carry an explicit `real`/`demo` source. Demo values are test/demonstration records and are not clinical measurements or decision-support input.
- Allergy recording stores substance/reaction/severity and a verifier timestamp; there is no allergy catalogue, interaction/contraindication engine, severity scoring or external terminology service.
- No DNS/Terraform/production rollout, backup/restore automation, RPO/RTO proof, data-residency decision or KMS/HSM integration.
- Route-level code splitting was added, but no real-device performance profiling or bundle-budget enforcement artifact was produced.

## Security limitations

- RLS, composite FKs and triggers are defence in depth. Authorization still depends on the service layer correctly applying permissions and doctor ownership; future endpoints must follow the matrix in [`SECURITY.md`](SECURITY.md).
- Doctor ownership is represented by `doctors.user_id`; a user with no active doctor profile cannot access doctor-owned clinical objects as a doctor. For allergies, documents and the derived timeline/record sections, ownership is **owned-encounter based** (`EXISTS` on `encounters` for the patient and active doctor profile), now consistent across list, record and timeline. A recorder-only per-object ACL is not implemented and needs an explicit product/clinical decision.
- MFA is **not forced** for solo doctors. Signing, allergy verification and lab-result verification require a session authenticated within 30 minutes; if MFA is enrolled, `session.mfaVerifiedAt` must also be within 30 minutes. Owner clinicians are not exempt from this rule. Allergy and lab verification additionally use transaction-local flags checked by triggers; no client-supplied setting can bypass them.
- Portal access is server-authorized for every request. URL/localStorage patient ids are ignored by the browser client; a tampered identifier cannot select or expose another patient. OTP delivery is unavailable until a provider is configured (`503 PORTAL_OTP_UNAVAILABLE`).
- Phase 9 webhook authenticity depends entirely on the registered adapter verifying the raw request bytes and signature. The `none` adapter fails closed; until D-19 no external caller can mark an invoice paid. Replayed event ids are deduplicated, amount/currency mismatches are rejected, and only a SHA-256 payload digest is stored.
- No card number, expiry, CVV or raw provider payload is stored or logged. Provider secrets are redacted from logs. Billing permissions are checked server-side (`platform.invoices.*` / `tenant.invoices.*` / `tenant.billing.*`); the browser `disabled` state is UX only.
- Notification delivery is not implemented: the job scans pending rows but reports `delivered: 0, unavailable: true` and leaves them pending. No notice is marked sent without a real delivery receipt.
- National ID is HMAC-hashed and optionally AES-GCM encrypted, but key rotation, KMS integration and operational envelope-encryption details remain unresolved.
- `app.reject_delete()` rejects deletions by raising; it is not a replacement for least-privilege grants. Grants are still the first line of defence.

## Database limitations

- `0008`, `0009`, `0010`, `0011`, `0012` and `0013` are forward-only. `0008` refuses to run silently if invalid/cross-tenant physician links exist; manual data repair is required first. Applied `0001`–`0011` were not edited during Phase 10; `0012` adds composite tenant FKs and invoice-row locking for refunds; `0013` binds sensitive platform functions to a verified transaction admin context.
- The migration role must be a superuser or have `BYPASSRLS` so validation queries can see all rows. With a lesser role the migration fails loudly by design. No runtime role uses `BYPASSRLS`.
- Drizzle has no trigger builder. `clinicalIntegrityTriggers` and `billingIntegrityTriggers` in `backend/src/db/schema.ts` are descriptive mirrors checked by the migration test, not generated DDL.
- The Drizzle mirror uses `onDelete('set null')` for the composite physician FK because Drizzle cannot express `SET NULL (primary_physician_id)`; the SQL migration is authoritative for the column list.
- No automatic down migration exists. Rollback requires a new reviewed forward migration; see [`MIGRATIONS.md`](MIGRATIONS.md).

## Verification status of this work (final)

- Backend: Phase 10 final 18 files / 129 tests; launch-preparation 22 files / 139 tests; focused-remediation final **22 files / 140 tests** passed; typecheck ✅; lint ✅; OpenAPI checked ✅ (113 paths / 138 operations). The suite was executed in deterministic batches to avoid the known embedded-Postgres startup timeout; all files were covered.
- Frontend: 20 files / 101 tests passed; lint ✅; `tsc -b` ✅; build ✅ with route-level chunks; built-HTML CSP check ✅. One intermittent first-run timeout in an older run passed on isolated rerun and immediate full rerun.
- Playwright: 4 Chromium tests passed for record tabs/print and Phase 8 portal isolation/messaging. These use explicit synthetic API fixtures and fail loudly on unexpected API requests; they prove the browser UI contract, not a live production database or real devices.
- `npm run security:scan` passed with 8 rules; frontend and backend production dependency audits report 0 vulnerabilities. Backend dev dependencies retain moderate advisories.
- No lint rules were disabled and no test-only bypasses were used. No manual migrations were run against a real database; tests use the embedded PostgreSQL harness.
- Phase 9/10 billing tests cover provider-neutral lifecycle only: migration schema/guards, checkout/refund fail-closed behavior, verified-event idempotency, expiry/renewal jobs, cancelled non-revival, refund-cap race, notification honesty and owner/tenant authorization.
- The exhaustive RLS table loop and a dedicated log/PHI redaction fixture were added in the launch-preparation stage. Focused remediation added DB-bound admin-context checks, consistent allergy/document timeline ownership and local frontend document CSP evidence. Still absent: 138-operation **behavioral** denial matrix, OWASP ZAP baseline, evidenced history secret scan (no `.git` metadata here), upload/malware tests, provider payment signature/sandbox test, real-domain CSP/TLS/WAF verification, recorder-only object-ACL decision and restore drill.

Still not claimed: E2E runs against a live seeded backend or real devices, concurrency/load tests outside the embedded-DB integration suite, production TLS/secrets/env validation, legal/medical compliance, drug interactions, OTP delivery, doctor notification, provider-specific payments, live/sandbox checkout/refund, settlement/reconciliation and auto-charge.

## Launch preparation stage update (after Phase 10)

- This stage is operational readiness execution, **not** a new numbered phase and not Production Approval.
- Locally closed evidence: exhaustive RLS table coverage, OpenAPI auth/CSRF contract coverage for 138 operations, log redaction/raw-error fixture, API baseline security headers with production-only HSTS, history-scan-capable secret scanner, and a repeatable `npm run launch:preflight`.
- `npm run security:scan:history` explicitly reports `SKIPPED (no .git metadata); history is not evidenced`. It does not close G6 in this workspace.
- Operational runbooks were added as **unexecuted templates**; no backup, restore, alert, release or rollback has been performed or verified.
- Final launch-stage regression: backend 22 files / 139 tests, frontend 19 files / 98 tests, Playwright 4 tests, preflight/typecheck/lint/build/OpenAPI check/audits all passed. Production audits: 0 vulnerabilities.
- Focused remediation regression: backend 22 files / 140 tests, frontend 20 files / 101 tests, Playwright 4 tests, preflight (now with CSP checks), typecheck/lint/build/OpenAPI check/audits all passed. `0013_actor_context_hardening.sql` is forward-only; no earlier migration was edited.
- The complete blocker register and pilot checklist are in [`LAUNCH_READINESS.md`](LAUNCH_READINESS.md). Verdict remains **NOT READY**.

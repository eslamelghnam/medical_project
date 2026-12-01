# Incident response runbook (TEMPLATE — NOT EXECUTED)

**Status: template.** Contact details, escalation paths, legal obligations and alert routing are not configured. Do not use this document as verified incident response capability.

## 1. Severity guide

| Severity | Example | Response target |
| --- | --- | --- |
| SEV-1 | Suspected PHI exposure, cross-tenant data leak, payment signature bypass, data loss | Immediate escalation; freeze rollout |
| SEV-2 | Clinical workflow blocked, OTP outage, material billing inconsistency | Same-day owner/clinical escalation |
| SEV-3 | Non-blocking UI/config issue | Next business day |

## 2. Immediate actions

1. Preserve evidence: request IDs (`x-request-id`), audit logs, access logs, deployment version, migration status, provider event IDs. Do not delete or rewrite logs.
2. Contain: revoke affected sessions/tokens, disable affected tenant or endpoint if safe, stop defective rollout using `RELEASE_ROLLBACK_RUNBOOK.md`.
3. Assess scope: tenant IDs, patient records, time window, whether real PHI or payment data was involved.
4. Notify the named security/clinical/legal owner. No external notification decision is made by the assistant or by code.
5. Record facts in the incident log below; avoid speculation and do not claim compliance or “no impact” without evidence.

## 3. PHI / patient-safety specific checks

- Was any record from a tenant other than the authenticated tenant readable or writable?
- Were signed clinical records altered outside the allowed amendment path?
- Did lab/prescription/portal views expose unverified or superseded data?
- Were OTP codes, session tokens, national IDs or raw webhook payloads logged?
- Were doctor ownership checks bypassed for allergies, documents, labs or encounters?

## 4. Recovery and closure

- Apply a reviewed forward fix; never edit an applied migration.
- Re-run `npm run launch:preflight`, relevant backend/frontend suites and the affected negative test.
- Verify monitoring/alerts observed the incident and the fix.
- Post-incident review: root cause, detection gap, corrective actions, owner and due date.

## 5. Incident log template

| Field | Value |
| --- | --- |
| Incident ID / detected at | |
| Detector / reporter | |
| Severity | |
| Tenants / systems affected | |
| Request IDs / trace IDs | |
| Evidence location | |
| Containment action / time | |
| Clinical/legal/security owner | |
| External notification decision | |
| Fix / migration / release | |
| Verification evidence | |
| Closure approval | |

## 6. Known gaps

- No on-call rotation, paging, error tracker or tested alert route exists.
- No production log-retention policy is verified.
- No breach-notification workflow or jurisdiction analysis is approved.

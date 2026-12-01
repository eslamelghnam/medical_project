# Pilot clinic onboarding checklist (TEMPLATE — NOT EXECUTED)

**Status: template.** No production tenant has been onboarded. Use synthetic data only until legal/clinical sign-off and production controls are verified.

## 1. Pre-onboarding decisions

| Item | Required before onboarding | Owner |
| --- | --- | --- |
| Pilot scope and exclusions signed | Yes | |
| Tenant display name / slug / region | Yes | |
| Named clinic owner account | Yes | |
| Subscription status and plan | Yes | |
| Data residency and retention | Yes | |
| OTP delivery availability | Yes | |

## 2. Provisioning steps to execute and record

1. Create tenant via the platform owner flow, not by direct SQL in production.
2. Verify tenant status and subscription in the platform dashboard; do not manually edit status without a reason.
3. Invite the clinic owner; require MFA enrolment before privileged access.
4. Create branch, departments, roles and doctor profiles. Confirm doctor `user_id` ownership matches the documented doctor-owned model.
5. Configure clinic settings and tenant timezone.
6. Confirm no other tenant id appears in the owner's session context.
7. Record the tenant id and owner user id in the onboarding log below.

## 3. Isolation smoke checks

- From tenant A session, attempt to read tenant B patient/doctor/invoice ids; expect `404`/`403` and no row leakage.
- From tenant B session, attempt the reverse.
- Confirm `x-tenant-id` cannot select a foreign tenant; active tenant comes from the verified session.
- Confirm audit logs and PHI access logs carry the correct `tenant_id` and `requestId`.
- Confirm runtime DB roles have no `BYPASSRLS`.

## 4. Clinical readiness checks

- Registration → appointment → encounter → prescription → lab → portal path exercised with synthetic records.
- Signing requires recent authentication; MFA session requirement verified where enrolled.
- Lab verification requires a recent signing session.
- Portal shows only server-selected patient data; tampered ids ignored.
- Known scope limits communicated: no drug catalogue, no ICD catalogue, no LIS/HL7, documents metadata-only.

## 5. Training and support

- Owner trained on MFA, user roles, audit logs and incident reporting.
- Support contact and escalation path populated from `INCIDENT_RESPONSE_RUNBOOK.md`.
- No support bypass that writes clinical data outside audited endpoints.

## 6. Onboarding log

| Field | Value |
| --- | --- |
| Tenant id / slug | |
| Clinic owner user id | |
| MFA enrolment evidence | |
| Isolation smoke result | |
| Clinical walkthrough result | |
| Known limitations acknowledged by clinic | |
| Security/clinical approver | |
| Go/no-go decision | |

Until completed and signed, onboarding is **not verified**.

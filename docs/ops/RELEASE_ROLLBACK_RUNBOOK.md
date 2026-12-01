# Release and rollback runbook (TEMPLATE — NOT EXECUTED)

**Status: template.** No production release or rollback has been performed. All commands below are the intended procedure, not evidence of execution.

## 1. Pre-release gate

Run locally before any deployment:

```text
npm run launch:preflight
npm --prefix backend run test:unit
npm --prefix backend run test:integration
npm test
npm run test:e2e
npm run security:audit
```

Do not deploy unless the launch readiness checklist in `../LAUNCH_READINESS.md` has a signed decision for the target environment.

## 2. Release record

| Field | Value |
| --- | --- |
| Release ID / commit SHA | |
| Owner approver | |
| Target environment | |
| Migration range | |
| Configuration diff | |
| Secret references (never values) | |
| Rollback decision authority | |

## 3. Deployment sequence (planned)

1. Take a pre-release backup; record identifier in `BACKUP_RESTORE_RUNBOOK.md`.
2. Apply migrations forward-only with `npm --prefix backend run db:migrate`; verify status exactly once through `0012`.
3. Deploy backend, then frontend static assets; keep the previous image/artifact available.
4. Verify health/ready endpoints and request correlation header.
5. Run smoke suite: login, tenant selection, patient search, appointment queue, encounter sign, portal OTP path (or documented fail-closed state), billing read and webhook fail-closed state.
6. Confirm error tracker receives a synthetic test event without PHI or secrets.
7. Watch dashboards/alerts for the agreed soak window.

## 4. Rollback rules

- **Never edit an applied migration.** Rollback schema changes with a new reviewed forward migration.
- For application-only defects, redeploy the previous immutable artifact and keep the schema forward-compatible.
- If a forward migration is incompatible with the old artifact, stop writes, protect data, and execute the reviewed compensating migration before restoring service.
- Revoke affected sessions and disable the defective feature flag if available.
- Preserve logs and request ids for the incident record.

## 5. Post-release verification

- [ ] Health/ready green with correct dependency status.
- [ ] No unexpected API request failures in smoke suite.
- [ ] Logs contain no PHI, tokens, raw OTP or raw provider payload.
- [ ] Tenant isolation smoke passed.
- [ ] Alerts observed and test event routed to the correct owner.
- [ ] Release/rollback decision recorded with date and approver.

## 6. Current gap

No CI/CD pipeline, deployed artifact, production domain, alert route or rehearsed rollback exists. This runbook becomes evidence only after an executed, signed release.

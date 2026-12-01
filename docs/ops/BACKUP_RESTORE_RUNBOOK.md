# Backup and restore runbook (TEMPLATE — NOT EXECUTED)

**Status: unexecuted template.** No production backup, PITR configuration or restore drill has been performed. Do not mark any step complete without a dated artefact and named sign-off.

## 1. Owner inputs required

| Input | Value | Owner / date |
| --- | --- | --- |
| Data residency region | _pending_ | |
| RPO | _pending_ | |
| RTO | _pending_ | |
| Backup retention | _pending_ | |
| Encryption key / KMS policy | _pending_ | |
| Backup storage account | _pending_ | |

## 2. Preconditions before declaring backups active

- Production database is managed by the chosen cloud provider with automated backups enabled.
- PITR window covers the owner-approved RPO.
- Backup encryption uses the approved KMS key.
- Access to backups is least-privilege and audited.
- Restore target is an isolated environment, never the live tenant database.

## 3. Verified procedure to execute (not yet done)

1. Record current migration state with `npm --prefix backend run db:status` against the source environment.
2. Capture backup/PITR identifier, timestamp and retention window from the provider console.
3. Restore to an isolated PostgreSQL instance at the chosen point in time.
4. Apply/verify migrations with `npm --prefix backend run db:migrate`; confirm `0001`–`0013` exactly once.
5. Run read-only verification queries:
   - `SELECT count(*) FROM schema_migrations;`
   - `SELECT tablename, relrowsecurity, relforcerowsecurity` catalogue check from `rlsCoverage.test.ts`.
   - Synthetic tenant A / tenant B cross-tenant read attempt must return no foreign rows.
   - Billing invariant check: no settled refund above paid invoice total.
6. Start the API against the restored database and run `npm run launch:preflight` plus the smoke suite from `RELEASE_ROLLBACK_RUNBOOK.md`.
7. Record actual RPO/RTO achieved, discrepancies and corrective actions.

## 4. Restore drill sign-off

| Field | Required value |
| --- | --- |
| Drill ID / date | |
| Source backup / PITR timestamp | |
| Restore destination | |
| Migration status observed | |
| Isolation verification result | |
| Actual recovery time vs RTO | |
| Data loss window vs RPO | |
| Exceptions / follow-up owner | |
| Security/clinical approver | |

Until this table is completed with evidence, **restore is not verified**.

# Local Test Credentials

> **WARNING: SYNTHETIC / TEST ONLY**
>
> These accounts exist only in the synthetic Supabase test database. They are not
> production accounts, must never be reused with a real deployment, and must never
> contain real patient data.

## Access points

- Frontend: `http://127.0.0.1:5173/#/login`
- Backend API: `http://127.0.0.1:3001/api/v1`
- Database: Supabase Postgres through the session pooler configured in
  `backend/.env` (the connection string is intentionally not committed)
- Tenant: `synthetic-alpha`

## Application logins

| Role | Email / username | Password | Notes |
| --- | --- | --- | --- |
| Doctor | `doctor.alpha@synthetic.example` | `Synthetic-Test-Password-2026!` | Direct login; lands on the doctor dashboard |
| Clinic owner / admin | `admin.alpha@synthetic.example` | `Synthetic-Test-Password-2026!` | Requires TOTP enrollment on first login |

The owner account is privileged, so the backend requires TOTP before it will
authorize any tenant route. The login screen now shows an enrollment step that
displays the TOTP secret and one-time recovery codes. Use a synthetic
authenticator entry only; do not use a personal or production secret.

## Notes

- The seed data is synthetic and limited to test tenants, staff, branches, and
  memberships. Do not add real patient data to this project.
- `PORTAL_OTP_MODE='disabled'` fails closed with `503 PORTAL_OTP_UNAVAILABLE`.
- Encounter creation keeps an internal `allowedTargets: ['in_examination']` override;
  the public status endpoint still blocks `scheduled → in_examination`.
- No production credentials, real patient data, payment provider credentials, or
  external services are included.
- `.env` and `backend/.env` are intentionally ignored by Git. Never commit the
  Supabase database password, secret keys, or generated runtime-role passwords.

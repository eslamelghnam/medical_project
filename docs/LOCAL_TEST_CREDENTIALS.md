# Local Test Credentials

> **WARNING: SYNTHETIC / LOCAL ONLY**
>
> These accounts exist only in the local synthetic database for development and
> manual testing. They are not production accounts, must never be reused with a
> real deployment, and must never contain real patient data.

## Access points

- Frontend: `http://127.0.0.1:5173/#/dashboard`
- Backend API: `http://127.0.0.1:3001/api/v1`
- Embedded PostgreSQL: `127.0.0.1:55432`
- Tenant: `synthetic-alpha`

## Application logins

| Role | Email / username | Password |
| --- | --- | --- |
| Platform/Tenant admin | `admin.alpha@synthetic.example` | `Synthetic-Test-Password-2026!` |
| Doctor | `doctor.alpha@synthetic.example` | `Synthetic-Test-Password-2026!` |

## Seeded workflow states

The local synthetic database contains one patient and four appointments covering:

- `scheduled`
- `waiting`
- `in_examination`
- `completed`

## Notes

- `PORTAL_OTP_MODE='disabled'` fails closed with `503 PORTAL_OTP_UNAVAILABLE`.
- Encounter creation keeps an internal `allowedTargets: ['in_examination']` override;
  the public status endpoint still blocks `scheduled → in_examination`.
- No production credentials, real patient data, payment provider credentials, or
  external services are included.
- `.env` and `backend/.env` are intentionally ignored by Git.

# Deployment Notes

The frontend is hosted on Wasmer at `https://medical-project.wasmer.app/`. It
cannot call a backend on `127.0.0.1`; the API must be reachable over HTTPS from
the public internet.

## Backend

The backend is a standard Node.js 22 Fastify service. A portable Dockerfile is
provided at `backend/Dockerfile`; any container host that supports a long-running
HTTP service can run it (Render, Railway, Fly.io, a VPS, etc.).

Build context: `clinic_saas/backend`.

Required environment variables:

| Variable | Value |
| --- | --- |
| `NODE_ENV` | `production` |
| `HOST` | `0.0.0.0` |
| `PORT` | The port assigned by the host |
| `DATABASE_URL` | Supabase session-pooler URL for `eyadaty_tenant_app` |
| `PLATFORM_DATABASE_URL` | Supabase session-pooler URL for `eyadaty_platform_app` |
| `MIGRATION_DATABASE_URL` | Supabase pooler URL for the migration/admin role |
| `CORS_ORIGIN` | `https://medical-project.wasmer.app` |
| `COOKIE_SECURE` | `true` |
| `COOKIE_SAME_SITE` | `strict` when frontend and API share a site; `none` when they are on different sites |
| `TRUST_PROXY` | `true` when TLS terminates at the host/proxy |
| `SESSION_PEPPER` | A fresh long random value |
| `MFA_ENCRYPTION_KEY` | A fresh 32-byte base64 value |
| `SEED_ALLOWED` | `false` |
| `PORTAL_OTP_MODE` | `disabled` |

Keep the database and secret values in the hosting provider's secret manager.
Never put them in the repository or in a frontend build variable.

If the backend is not on a subdomain of the same registrable site as
`medical-project.wasmer.app` (for example, a Render or Railway hostname), use
`COOKIE_SAME_SITE=none` with `COOKIE_SECURE=true`. Browser cookies are then
sent cross-site, so the API's exact `CORS_ORIGIN` allow-list, Origin validation
on every mutation, and CSRF double-submit token are mandatory. Keep `strict`
when the API can be served from a same-site subdomain.

The service exposes:

- `GET /api/v1/health`
- `GET /api/v1/ready`

Configure the host health check to use `/api/v1/ready`.

### Render blueprint

The repository includes `render.yaml` for a Render Docker web service in the
Frankfurt region. Create a new Render Blueprint from the GitHub repository and
fill the `sync: false` secrets in the dashboard. The blueprint already sets
`CORS_ORIGIN=https://medical-project.wasmer.app` and
`COOKIE_SAME_SITE=none`, because the Render hostname is on a different site from
`wasmer.app`.

Generate the two application keys locally and paste them into Render (do not
commit them):

```powershell
node -e "console.log(require('node:crypto').randomBytes(32).toString('base64'))"
```

Run the command twice: once for `SESSION_PEPPER`, once for
`MFA_ENCRYPTION_KEY`. The database URL values are the Supabase session-pooler
URLs already used by the local backend; the password fields must match those
URLs.

After the first deploy, copy the `onrender.com` URL and set it as the Vite
`VITE_API_BASE_URL` (with `/api/v1`) in the Wasmer build settings.\n\n## Frontend

The API base URL is compiled into the Vite bundle, so it must be set before the
Wasmer build:

```text
VITE_API_BASE_URL=https://<backend-host>/api/v1
```

The existing `vite.config.ts` also adds the API origin to the generated CSP
`connect-src`. Rebuild and redeploy the Wasmer app after setting the variable,
then verify that the deployed HTML references a new asset hash. A stale bundle
will keep calling the old API URL.

## Verification after deployment

1. `GET https://<backend-host>/api/v1/ready` returns `ready`.
2. The deployed frontend loads without a CSP `connect-src` violation.
3. Login with `doctor.alpha@synthetic.example` reaches the doctor dashboard.
4. Login with `admin.alpha@synthetic.example` prompts for TOTP enrollment on
   first use; after enrollment it reaches clinic settings.
5. Confirm the browser only sends the session cookie to the backend origin and
   that `Set-Cookie` is marked `Secure`, `HttpOnly`, and either `SameSite=Strict`
   (same-site deployment) or `SameSite=None` with CSRF/Origin checks intact
   (cross-site deployment).

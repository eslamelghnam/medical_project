# Migration Plan — Prototype to Production SaaS

**Status:** Proposed transition strategy; no application source has been changed in Phase 1.  
**Depends on:** `ARCHITECTURE.md`, `API_SPECIFICATION.md`, `SECURITY_MODEL.md`, `DECISIONS.md` D-01/D-15/D-16.  
**Goal:** Replace mock data and fake authorization with real APIs while preserving the existing Arabic RTL UI and interaction behavior.

---

## 1. Migration principles

1. **Preserve the UI:** No wholesale rewrite of pages, shells, colors, labels, spacing, or RTL hierarchy.
2. **No source regression:** Existing routes and visible behaviors remain until an API-backed replacement is verified.
3. **No demo data import:** Current arrays/localStorage are synthetic and contradictory; none becomes production data.
4. **Server truth only:** Identity, tenant, role, patient access, and clinical approval move to the backend.
5. **Thin adapters:** Keep page shapes stable by mapping API DTOs to existing view models where needed.
6. **Feature flags:** Each domain can switch from mock to API independently and roll back.
7. **Truth before wiring:** Remove false claims before connecting real clinical data.
8. **Tests before cutover:** Tenant isolation and portal authorization gates must pass before real data is allowed.

---

## 2. Verified current-state inventory

| Current area | Files (verified) | Current behavior | Target |
|---|---|---|---|
| Router | `src/appRoutes.ts`, `src/App.tsx` | Hash routes, 10 routes, invalid hash → login, patient identity in URL | Guarded router, hash-compatible first, then browser history |
| Staff auth | `src/pages/LoginPage.tsx`, `src/components/LoginForm.tsx` | Format validation + 900ms timeout + notice + unconditional dashboard | `/auth/login`, `/auth/me`, role-based landing, MFA |
| Platform data | `src/data/platform.ts` | Generated 48 clinics, 3 plans, payments, audit log; localStorage `eyadaty.platform.demo.v1`; partial owner guard | `/platform/*` APIs, DB-derived stats, server owner guard |
| Portal data/session | `src/data/patientPortal.ts` | localStorage `eyadaty.patient.portal.session.v1`, client-created `otpVerified: true` | Real OTP session + `patient_portal_access` |
| Patients | `src/data/patients.ts` | 5 hardcoded patients with clinical arrays; `MRN-9201` conflict | `/patients` API, normalized schema, synthetic seed only |
| Doctor appointments | `src/components/doctor/appointmentsData.ts` | 18 hardcoded appointments and hardcoded doctor/clinic | `/appointments` + `/encounters` APIs |
| Reception | `src/components/reception/ReceptionAppointments.tsx`, `ReceptionOverview.tsx`, `ReceptionPolicyCards.tsx` | Separate 6-row appointment array and hardcoded stats | Same endpoints with real filters/pagination |
| Patient record | `src/pages/PatientRecordPage.tsx`, `src/components/patient/*` | Derived from URL `patient`, `patientName`, context; hardcoded allergy-safe claim | `/patients/:id` from session/tenant; append-only history; no false claim |
| Placeholders | `src/pages/ModulePlaceholderPage.tsx` used for `#/prescriptions`, `#/labs` | Honest "will connect later" notices | Real lists after Phases 7/8 |
| Settings | `src/pages/ClinicSettingsPage.tsx`, `src/components/settings/*` | Forms/notices, unverified NPHIES/HIPAA text | `/tenant/settings`, real persistence after legal claim cleanup |

---

## 3. Components and behavior to preserve

### 3.1 Layout/components to keep

- `src/components/layout/AppShell.tsx`: unified RTL staff/doctor sidebar and sticky header, including doctor nav variant.
- `src/components/layout/OwnerShell.tsx`: dedicated owner RTL shell.
- Portal shell components: `PortalHeader.tsx`, `PortalTabs.tsx`, `PortalPanels.tsx`, `PortalFooter.tsx`.
- Domain UI components under `components/doctor`, `components/reception`, `components/patients`, `components/patient`, `components/medical-record`, `components/portal`, `components/settings`, `components/ui`.
- Existing form fields, tables, badges, empty states, notices, and Arabic labels.

### 3.2 No-regression checklist

These behaviors must still work visually and functionally after their data source changes:

| Page | Must preserve |
|---|---|
| Doctor dashboard | 256px RTL sidebar, sticky header, search/sort/status tabs, queue workflow (`call → start → complete`), exam panel, demo-only vital-sign note replaced by real-or-clearly-demo source, loading/empty/error/success states |
| Owner dashboard | Sidebar/header/search, stats from data, paid-only revenue, status derivation, 5-row pagination, activation/suspension with confirmation form, plan validation/persistence, filters/sorting, audit log, owner-only guard notice |
| Patient portal | Default medical-summary tab, four summary cards, approved instructions only from saved records, prescription/lab/message tabs, account switching from authorized records only, session renew UI, OTP disclaimer until real, billing empty state |
| Patient record | Tabs, print action, history/visit/diagnosis/prescription/lab sections, allergy alert visibility, no URL-driven identity |
| Reception | Stats cards, clinic strip, quick booking fields, filter chips, pagination, policy cards |
| Patients management | Search, filters, table sort/pagination, add/edit dialogs with validation |
| Login | Identifier/password validation and Arabic notices; after real auth, role-based landing |
| All pages | Arabic RTL direction, full-width responsive desktop layout, no fixed 375/430 widths, no horizontal overflow at 800px |

---

## 4. Target layering inside the frontend

```text
src/
  pages/                  # existing pages preserved; only props/data hooks change
  components/             # existing presentational components preserved
  features/
    auth/                 # hooks + guards + session metadata
    platform/             # owner hooks/adapters
    patients/             # patient hooks/adapters
    appointments/         # queue/booking hooks
    encounters/           # record/exam hooks
    prescriptions/
    labs/
    portal/
    billing/
  lib/api/                # generated OpenAPI client, query client, request context
  lib/auth/               # route guards, permission helpers (UX only)
  lib/format/             # Arabic formatting helpers
```

Rules:

- `src/data/*.ts` mock modules are deleted only after the corresponding feature hooks are stable.
- Adapters keep legacy view-model shapes temporarily; new code uses API `camelCase` DTOs.
- TanStack Query keys include tenant and filters, e.g. `['tenant', tenantId, 'appointments', {status, doctorId, date}]`.
- Zustand stores only non-PHI UI state (active tenant hint, toasts, drawers, countdown).
- Route guards call `/auth/me` and `/auth/me/permissions` on bootstrap; they shape navigation but never enforce security.

---

## 5. Migration stages

### Stage 0 — Truthfulness cleanup (before any real data)

- Remove unsupported NPHIES/HIPAA/SSL/compliance text from `LoginPage.tsx` and settings panels.
- Remove hardcoded "آمن تماماً" allergy statement from `src/components/patient/PrescriptionSection.tsx:120`.
- Label all existing demo values visibly as demo; keep OTP disclaimer.
- Keep honest "will connect later" notices for unimplemented buttons.
- **Acceptance:** No false claim string remains; audit section 8.3 items 5 and related claims are addressed at UI level.

### Stage 1 — API foundation and auth contract

- Add generated OpenAPI client, query client, request-ID/CSRF handling, and shared Zod schemas.
- Add `/auth/*` wiring; keep hash router; replace unconditional login navigation with role-based landing.
- Add bootstrap route guards that redirect unauthorized users.
- **Acceptance:** Login with real credentials lands on correct shell; invalid/expired session redirects; no token in localStorage.

### Stage 2 — Platform owner data replacement

- Replace `src/data/platform.ts` with `/platform/*` hooks.
- Keep owner page layout, stats cards, filters, 5-row pagination, plan form, and confirmation behavior.
- Remove both localStorage reads/writes and client-only guard as enforcement; retain only UI notice.
- **Acceptance:** Revenue is server-derived from `paid` payments; stop/activate persists across reload; audit log comes from API; owner guard enforced by backend.

### Stage 3 — Tenant context, settings, staff

- Introduce tenant selector from `/auth/me/tenants` with `X-Tenant-Id` hint validated server-side.
- Wire `#/settings` to `/tenant/settings`, branches, departments; remove false compliance labels.
- Wire staff/doctor invitations and roles to tenant APIs.
- **Acceptance:** Switching tenant changes all data; cross-tenant attempts return 403/404; RLS isolation suite passes.

### Stage 4 — Patients and appointments

- Replace `patients.ts` and doctor/reception appointment arrays with `/patients` and `/appointments`.
- Remove patient identity from hash (`?patient=`, `?patientName=`, `?appointment=`) as an access mechanism; keep context labels only as non-authoritative display hints after server resolution.
- Unify doctor and reception appointment views into one dataset.
- Wire quick booking, filters, pagination, queue status transitions.
- **Acceptance:** Doctor counts derived from API; reception and doctor show the same appointment source; double-booking rejected; demo MRN conflict no longer present.

### Stage 5 — Medical records and encounters

- Wire `#/record` to `/patients/:id`, `/encounters`, `/allergies`, documents.
- Wire exam panel to encounter draft/sign; vital signs become real recorded observations or explicitly labeled demo.
- Implement append-only notes, diagnoses, allergy verification; remove in-place fabricated data.
- **Acceptance:** Signed notes cannot be edited; audit/access logs written; print uses API data; no hardcoded approval/safety claim.

### Stage 6 — Prescriptions and laboratory

- Replace `#/prescriptions` and `#/labs` placeholders with real lists/details.
- Wire contraindication checks; block sign on conflict; show approval only from signed records.
- Wire lab order/result/verify flows.
- **Acceptance:** Portal and staff views read the same signed/verified sources.

### Stage 7 — Patient portal replacement

- Replace `patientPortal.ts` session with `/portal/auth/otp/request` and `/verify`.
- Replace account switching with `/portal/me` authorized patient list; remove client session localStorage.
- Wire summary/instructions/prescriptions/labs/messages/billing panels to `/portal/*`.
- **Acceptance:** Tampering with URL/localStorage cannot expose another patient; OTP disclaimer removed only after real OTP is live.

### Stage 8 — Billing, notifications, and router hardening

- Provider-neutral tenant billing/owner invoice wiring is implemented (invoices, attempts, ledger, refunds, outbox, jobs, honest unavailable states); implement the concrete payment provider adapter only after D-19.
- Wire notifications and preferences.
- Switch to React Router browser history with protected wrappers, server SPA fallback, and 404 page; update bookmarks/redirects from old hashes.
- **Acceptance:** Old hash URLs redirect or resolve safely; no patient identity in URLs; webhook signature/idempotency tests pass.

### Stage 9 — Cleanup and launch readiness

- Delete remaining mock modules and unused dead code.
- Bundle fonts locally, add CSP, code-split route chunks, verify a11y/print/mobile breakpoints.
- Run full security gates and restore drill.
- **Acceptance:** All ten `SECURITY_MODEL.md` §8 gates pass; lint, typecheck, build, tests, E2E clean.

---

## 6. Data migration rules

| Current data | Decision |
|---|---|
| `patients.ts` 5 patients including `MRN-9201` | Do not import. Use synthetic seed generator with fictional names and obvious demo banner. |
| Doctor `18` appointments and reception `6` rows | Do not import. Generate synthetic appointments in staging with a single status model. |
| Platform `48` clinics, `3` plans, payments, audit log, revenue `33,550` | Do not import. Seed staging from synthetic generator; production starts empty except owner + plan config. |
| Portal demo session and account switch | Do not import. Real portal access granted only via verified `patient_portal_access`. |
| Demo vitals | Mark as demo in UI until real observations exist; never present as measurements. |
| False allergy "safe" statement | Remove; only `contraindication_checks` may produce interaction statements. |

Production data entry begins only after Phase 6/7 APIs and authorization are live. Any future real-data import requires source provenance, validation report, deduplication review, and audit entry.

---

## 7. Risk and rollback controls

| Risk | Control |
|---|---|
| Visual regression during data swap | Adapters preserve view models; screenshot comparisons; no-regression checklist §3.2 |
| Broken route/bookmarks | Hash-compatible router first; redirects and 404 after browser-router switch |
| API contract drift | Generated client in CI; contract tests; additive-only changes in v1 |
| Cross-tenant leak during migration | RLS suite must pass before enabling a new domain; feature flag per domain |
| Real data accidentally used in staging | Synthetic-only seed; banners; DB name/environment guards; no production dumps copied down |
| Owner demo actions lost meaning | Expected; platform data becomes real DB state; demo localStorage removed |
| Partial clinical history | Append-only models and audit make corrections possible without rewriting history |
| Performance regression from queries | Query budgets, indexes from `EXPLAIN ANALYZE`, pagination mandatory |

Each stage is independently deployable behind a flag. Rollback = disable flag and restore previous mock adapter; never roll back a committed database migration without a tested down-migration and data preservation plan.


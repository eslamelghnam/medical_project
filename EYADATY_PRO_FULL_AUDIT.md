# Eyadaty Pro — Full Project Audit

**Audit date:** 2026-11-25  
**Audited project root:** `C:\Users\marma\OneDrive\Desktop\test\clinic_saas`  
**Scope:** Existing Eyadaty Pro React application only. The separate Masrofy Flutter project is out of scope.  
**Constraint honored:** No application file was modified, deleted, or rewritten. This report is the only new file created.

---

## 0. Method and Evidence

This audit combines:

1. **Static source inspection** of every file under `src/`, plus root configuration files.
2. **Safe browser verification** of all hash routes on the running dev server at `http://127.0.0.1:4178/`, at an available viewport width of **800 px**.
3. **Read-only command verification:** `npm run lint` was run and passed.
4. **Earlier verification in this session:** `npm run build` completed successfully after the final Patient Portal changes. It was **not re-run during this audit** to avoid rewriting `dist/` and `node_modules/.tmp/`, per the no-modification requirement.

Items that require a backend, a real OTP service, a production build rerun, screen-reader testing, print-output inspection, or viewports below 800 px are explicitly marked **Not Verified**.

### Browser route sweep result

All 11 checked hashes rendered with `dir="rtl"`, the expected document title, no console errors, and no horizontal overflow at 800 px:

| Hash | Rendered title | Result |
|---|---|---|
| `#/login` | تسجيل الدخول | OK |
| `#/dashboard` | لوحة الطبيب والمواعيد | OK after async load |
| `#/reception` | لوحة تحكم الاستقبال | OK |
| `#/patients` | إدارة المرضى والمواعيد | OK |
| `#/record?patient=MRN-9201` | السجل الطبي للمريض | OK |
| `#/prescriptions` | الروشتات والأدوية | OK — placeholder |
| `#/labs` | المختبر والفحوصات | OK — placeholder |
| `#/settings` | إدارة العيادة والمراكز | OK |
| `#/owner` | لوحة مالك المنصة | OK after async load |
| `#/portal` | بوابة المريض الرقمية | OK after async load |
| `#/not-a-real-route` | تسجيل الدخول | Falls back to login, but hash remains invalid |

---

## 1. Executive Summary

Eyadaty Pro is currently a **high-fidelity, frontend-only React prototype**, not a production-ready SaaS system. It contains a broad Arabic RTL interface for login, doctor workflow, reception, patient management, medical records, clinic settings, platform ownership, and a patient portal. The UI is generally polished, consistent, responsive at tested width, and free of console errors.

However, the actual implementation has a critical gap: **there is no backend, no API, no database, no real authentication, and no server-side authorization**. Async behavior is simulated with `setTimeout`, records are static arrays or generated demo data, and the only persisted state is two `localStorage` keys. Role checks exist in a few demo data loaders but are client-side and incomplete. Patient medical records can be opened by changing URL hash parameters. Fake compliance, OTP, approval, signature, and allergy-safety claims are displayed in the UI.

**Readiness verdict:** suitable as an interactive design prototype or demo. **Not ready for real patient data or production deployment.**

---

## 2. Project Overview

### 2.1 Technology stack

Evidence: `package.json:1-27`, `vite.config.ts:1-8`, `index.html:1-20`, `src/index.css:1-22`, `.oxlintrc.json:1-8`.

| Area | Actual implementation |
|---|---|
| Framework | React `^19.3.1`, React DOM `^19.3.1` |
| Language | TypeScript `~7.0.2` |
| Build tool | Vite `^8.3.6` |
| Styling | Tailwind CSS `^4.3.5` via `@tailwindcss/vite` |
| Icons | `lucide-react ^1.80.0` |
| Fonts | IBM Plex Sans Arabic and JetBrains Mono loaded from Google Fonts (`index.html:8-13`), mapped in `src/index.css:3-6` |
| Lint | Oxlint `^1.90.0`, only 2 configured rules (`.oxlintrc.json:4-7`) |
| Routing | Custom hash router, no React Router (`src/appRoutes.ts:1-54`, `src/App.tsx:21-112`) |
| Tests | **No test script and no test files** (`package.json:6-10`) |
| Backend/API | **None found** |
| CI/CD | **None found** |

### 2.2 Project structure

Root files: `.gitignore`, `.oxlintrc.json`, `index.html`, `package.json`, `package-lock.json`, `README.md`, `tsconfig.json`, `tsconfig.app.json`, `tsconfig.node.json`, `vite.config.ts`.

`src/` structure:

- **Entry/routing:** `main.tsx`, `App.tsx`, `appRoutes.ts`, `index.css`, `App.css`.
- **Pages (9):** `ClinicSettingsPage.tsx`, `DoctorDashboardPage.tsx`, `LoginPage.tsx`, `ModulePlaceholderPage.tsx`, `PatientPortalPage.tsx`, `PatientRecordPage.tsx`, `PatientsManagementPage.tsx`, `PlatformOwnerDashboardPage.tsx`, `ReceptionDashboardPage.tsx`.
- **Layouts:** `components/layout/AppShell.tsx`, `components/layout/OwnerShell.tsx`.
- **Doctor components:** `components/doctor/AppointmentsPanel.tsx`, `DashboardChrome.tsx`, `DashboardTop.tsx`, `appointmentsData.ts`.
- **Patient portal components:** `components/portal/PortalHeader.tsx`, `PortalTabs.tsx`, `PortalPanels.tsx`, `PortalFooter.tsx`.
- **Medical record components:** `components/medical-record/*` (11 files including tabs, identity card, tables, alerts, dialogs).
- **Reception components:** `ReceptionOverview.tsx`, `ReceptionAppointments.tsx`, `ReceptionPolicyCards.tsx`.
- **Patients components:** `PatientsHeader.tsx`, `PatientsStats.tsx`, `PatientsTable.tsx`, `QuickBooking.tsx`, `UpcomingAppointments.tsx`, `DoctorsOnDuty.tsx`.
- **Settings components:** `SettingsHeader.tsx`, `ClinicKpis.tsx`, `ClinicStatusPanels.tsx`, `SettingsSidebar.tsx` (unused).
- **Data layers:** `src/data/patients.ts`, `src/data/platform.ts`, `src/data/patientPortal.ts`.
- **Assets:** `src/assets/hero.png`, `react.svg`, `vite.svg`; `public/favicon.svg`, `public/icons.svg`.

### 2.3 Implemented routes

Routes are defined at `src/appRoutes.ts:1-12`, titles at `:17-28`, parsing at `:30-49`, hash building at `:51-54`, and dispatch at `src/App.tsx:47-112`.

| Route | Hash / query | Page component | Status |
|---|---|---|---|
| `login` | `#/login` | `LoginPage` | Implemented; fallback for invalid hashes |
| `owner` | `#/owner?section=clinics|subscriptions|payments` | `PlatformOwnerDashboardPage` | Implemented demo dashboard |
| `portal` | `#/portal?section=overview|appointments|prescriptions|labs|billing|messages` | `PatientPortalPage` | Implemented demo portal |
| `dashboard` | `#/dashboard` | `DoctorDashboardPage` | Implemented demo workflow |
| `reception` | `#/reception` | `ReceptionDashboardPage` | Implemented static dashboard |
| `patients` | `#/patients` | `PatientsManagementPage` | Implemented static management page |
| `record` | `#/record?patient=...&patientName=...&appointment=...&appointmentCode=...&context=...` | `PatientRecordPage` | Implemented record UI |
| `prescriptions` | `#/prescriptions?appointmentCode=...&patientName=...` | `ModulePlaceholderPage` | Explicit placeholder |
| `labs` | `#/labs?appointmentCode=...&patientName=...` | `ModulePlaceholderPage` | Explicit placeholder |
| `settings` | `#/settings` | `ClinicSettingsPage` | Implemented static settings panels |

Notes:

- There are **10 routes but 9 page files**; `prescriptions` and `labs` share `ModulePlaceholderPage` (`src/App.tsx:80-106`).
- There are **no route-level guards** (`src/App.tsx:47-112`).
- `owner` and `portal` have **no in-app entry point** from login or the staff sidebar. Grep found route usage only in `appRoutes.ts`, `App.tsx`, and the pages themselves. They are effectively direct-hash-only pages.
- Login success always navigates to `dashboard` (`src/App.tsx:112`), regardless of role.

### 2.4 Roles and accessible pages

Role identities are hardcoded demo objects, not authenticated identities.

| Identity / role | Evidence | Accessible UI | Actual enforcement |
|---|---|---|---|
| Anonymous / login | `LoginForm.tsx:34-69` | `login` | Format validation only; any valid-format phone + non-empty password succeeds |
| Platform owner | `data/platform.ts:7-14,70-90` | `owner` via `OwnerShell` (`OwnerShell.tsx:41-121`) | `canManagePlatform` called on load and activate only; not a route guard |
| Doctor | `components/doctor/appointmentsData.ts:42-60,481-499` | `dashboard`, record, placeholders, settings via `navVariant="doctor"` (`AppShell.tsx:32-38,99-102`) | Data loader checks assigned clinic; sidebar filtering only hides links |
| Patient | `data/patientPortal.ts:8-16,71-140` | `portal` via `PortalHeader` | `isSessionValid` trusts client-side `localStorage`; no real OTP |
| Receptionist / clinic staff | role string only at `data/platform.ts:7` | `reception`, `patients`, `record`, `dashboard`, placeholders, `settings` | No session object or route guard found |

### 2.5 Incomplete, missing, duplicated, or disconnected features

- **No backend/API/database** anywhere in `src/`.
- **No real authentication**; login accepts arbitrary credentials and always opens the doctor dashboard.
- **Owner and patient portal pages are unreachable** through normal in-app navigation; direct hash required.
- **Staff `#/prescriptions` and `#/labs` are placeholders** while the patient portal has functional prescription/lab tabs — duplicated module names with inconsistent implementations.
- **Doctor navigation sends patient/appointment context** to prescriptions/labs (`DoctorDashboardPage.tsx:141-155`), but `App.tsx:80-106` forwards only `appointmentCode` and `patientName`, dropping other parameters.
- **Patient identities conflict across datasets** (see §4.3 and §5.3).
- **Patient record silently falls back to the first patient** for an unknown MRN (`data/patients.ts:448-450`).
- **False compliance and security claims** are rendered as if verified (`LoginPage.tsx:51-55,90-100`; `ClinicStatusPanels.tsx:143-146`; `PrescriptionSection.tsx:116-122`).
- **Unused/dead code:** `App.css`, `SettingsSidebar.tsx`, `rememberMe` state (`LoginForm.tsx:29,157-165`), `hero.png`, `react.svg`, `vite.svg`, `public/icons.svg`.
- **No persisted clinical workflow:** doctor queue changes, patient edits, bookings, and reception actions reset on reload.

---

## 3. Page-by-Page UI Audit

All pages use `dir="rtl"` and Arabic text. The dominant visual language is slate/white backgrounds, sky-950 navy, sky/teal/emerald accents, rose for warnings, rounded cards, and subtle shadows. IBM Plex Sans Arabic is used for interface text; JetBrains Mono is used for MRNs, dates, IDs, and numbers. This is coherent across the product.

### Summary table

| Page / route | UI quality and consistency | RTL / typography | Responsive behavior | Interactions and states | Main UI issues |
|---|---|---|---|---|---|
| `LoginPage` / `#/login` | Polished split hero/form, strong brand panel | Correct RTL; mono version/ID badges | Two-column grid hidden below `lg` (`LoginPage.tsx:14-48`) | Field errors, submitting, notice, success (`LoginForm.tsx:34-69,181-189`) | Fake NPHIES/HIPAA/SSL claims; registration is notice-only; no role selection |
| `DoctorDashboardPage` / `#/dashboard` | Strongest staff page: stats, queue, tabs, exam panel, demo vitals note | Correct; mono for queue/MRN | Responsive padding `px-4 sm:px-6 lg:px-8 2xl:px-10` (`DoctorDashboardPage.tsx:168`) | Search, sort, status tabs, call/start/complete, toasts, loading/error/empty (`AppointmentsPanel.tsx:419-508`) | Vitals explicitly demo-only; queue not persisted; lab/prescription context dropped |
| `ReceptionDashboardPage` / `#/reception` | Dense but coherent composition of overview, clinics, appointments, policies | Correct | Responsive wrapper (`ReceptionDashboardPage.tsx:33`) | Search/filters wired; many actions notice-only; empty table row; no visible toast | Missing loading/error; pagination hard-coded `1 / 4`; static date/identity |
| `PatientsManagementPage` / `#/patients` | Clean stats/filters/table/quick-booking layout | Correct | One column to `xl`, then two (`PatientsManagementPage.tsx:40-69`) | Search/filter wired; booking selection local; notice-only actions | Breadcrumb/title mismatch (`PatientsManagementPage.tsx:31` vs `appRoutes.ts:23`); no loading/error; pagination fake |
| `PatientRecordPage` / `#/record` | Rich record UI with identity card, summary cards, 7 tabs, tables, dialogs | Correct; MRN/dates mono | Tab panels `grid-cols-1` / `xl` split (`PatientRecordPage.tsx:116-200`) | Tabs, local edit/add-visit dialogs, real `window.print()`, visit search | No load error; unknown MRN fallback; fake drug-conflict claim; dialogs lack focus trap |
| `PatientPortalPage` / `#/portal` | High-fidelity unified portal; best visual match to supplied reference | Correct; mono MRN/dates | Responsive cards `1 → sm:2 → xl:4`; nav scrolls horizontally | Tabs, account dialog, session renew, print, local message drafts; loading/error/empty/success | Fake OTP/secure-session labels; account switcher exposes all patients; billing/messages have no real backend |
| `PlatformOwnerDashboardPage` / `#/owner` | Dedicated owner shell, computed stats, filters, pagination, plan form, audit | Correct; numbers/dates mono | Responsive grids and `overflow-x-auto` tables (`PlatformOwnerDashboardPage.tsx:348,436-437,622-632,731-732`) | All four states present; real localStorage mutations | Guard missing on some mutations; direct-hash only; demo disclaimer required |
| `ModulePlaceholderPage` / `#/prescriptions`, `#/labs` | Intentional placeholder with context strip and highlight cards | Correct | Responsive `1 → sm:2 → xl:3` grid (`ModulePlaceholderPage.tsx:49-59`) | Toast only; no data UI | Explicitly says service not connected; context params partially dropped |
| `ClinicSettingsPage` / `#/settings` | Static KPI/status panels, no real forms | Correct | Responsive padding (`ClinicSettingsPage.tsx:27-30`) | Header/panel buttons emit notices | No validation, persistence, or real settings CRUD; unused sidebar component |

### Detailed observations

**Doctor dashboard.** The layout uses a 256 px RTL sidebar, sticky top chrome, four dynamic counters, queue code `A-12`, tab counts `18 / 4 / 1 / 13`, an 18-row table, sorting, search, status filters, and an examination panel. Vitals are clearly labeled as demo-only (`AppointmentsPanel.tsx:638-644`), which is appropriate. Success feedback is an Arabic toast plus live region. The main UI weakness is that the workflow is in-memory only and its navigation into lab/prescription modules loses most context.

**Reception.** The page composes `ReceptionOverview`, `ReceptionAppointments`, and `ReceptionPolicyCards`. Search and doctor/status filters are real against a static array (`ReceptionAppointments.tsx:179-251`). The table has an empty state (`:278-283`). Pagination is hard-coded `1 / 4` and notice-only (`:392-421`). The live status is screen-reader-only (`ReceptionDashboardPage.tsx:46-48`), so sighted users get no visible feedback for many actions.

**Patients.** `PatientsTable.tsx:56-64,78-107` implements working search and filter chips. `QuickBooking.tsx` stores selected patient/time/reason in local state but only announces confirmation. Stats buttons, more-options, upcoming cancel/edit, doctor schedule, and pagination are notice-only (`PatientsHeader.tsx:23-30`; `PatientsStats.tsx:32-53`; `PatientsTable.tsx:221-241`; `UpcomingAppointments.tsx:47-60`; `DoctorsOnDuty.tsx:44-48`).

**Patient record.** `MedicalRecordTabs.tsx:18-23` drives seven tabs. `VisitHistoryTable.tsx:18-26` has a local search. `PatientRecordPage.tsx:91-99` calls `window.print()` for record/medication printing; print CSS is absent and output is **Not Verified**. Dialogs exist (`RecordDialogs.tsx:20-24,73-83,150-175`) but no Escape/focus-trap behavior was observed. `PrescriptionSection.tsx:116-122` displays a hardcoded "safe, no penicillin interaction" statement that contradicts the allergy in the shared patient record — a clinical safety problem, not merely a UI issue.

**Patient portal.** The portal has a dedicated sticky header, identity card, verification banner, four summary cards, a physician-instruction section, four tabs, appointments and billing sections, an account dialog, and a footer. Values are derived from `patients.ts` rather than copied from the supplied reference. Placeholder/missing-data states are handled honestly for billing, messages, and absent clinical arrays. However, the UI labels a client-controlled session as "جلسة آمنة برمز OTP نشط" and marks the profile/signatures as verified even though no OTP or approval service exists (`PatientPortalPage.tsx:221-232`; `data/patientPortal.ts:82-91,194-232`). On viewports below `lg`, portal nav label spans are hidden (`PortalHeader.tsx:88-100`) while the buttons have no `aria-label`, so their accessible names are effectively empty; this is a keyboard/screen-reader defect.

**Platform owner.** The owner dashboard uses `OwnerShell` instead of the staff shell, which is appropriate for a platform-wide product. Stats are computed from platform data (`data/platform.ts:258-269`), revenue only from paid payments (`:261-263`), and section links update the hash and scroll to section IDs (`PlatformOwnerDashboardPage.tsx:143-149,234-236`). The plan form validates name, duration, and non-negative price (`:265-278`) and duplicate names are rejected in the data layer (`:320-323`). Confirmation is required before stopping a clinic (`:248-257`). The demo disclaimer at `:754-756` correctly warns that figures are not real financial data.

**Placeholders and settings.** `ModulePlaceholderPage.tsx:16-20` explicitly states there is no backend connection. `ClinicSettingsPage` has no forms and simply composes static panels; `SettingsHeader.tsx:20-39,70-91` and `ClinicStatusPanels.tsx:13-22,152,202,240` emit notices only.

### Missing UI states by page

| Page | Loading | Empty | Error | Success |
|---|---|---|---|---|
| Login | Yes (spinner) | N/A | Field errors only; no server/auth failure | Yes (navigate) |
| Owner | Yes | Yes | Yes | Yes (toast/form success) |
| Portal | Yes | Yes | Yes | Yes (toast) |
| Doctor | Yes | Yes | Yes | Yes (toast) |
| Reception | **No** | Yes (table only) | **No** | Screen-reader-only live status |
| Patients | **No** | **No explicit table empty message** | **No** | Toast only |
| Patient record | **No** | Inner sections only | **No** | Toast/dialog only |
| Placeholders | **No** | N/A | **No** | Toast only |
| Settings | **No** | **No** | **No** | Toast only |

---

## 4. Functional Audit

Legend: **Wired** = real frontend state/navigation/data behavior; **Demo-local** = works in memory only; **Notice-only** = toast/announcement with no functional effect; **Static** = display-only.

| Page | Wired | Demo-local / notice-only | Search / filter / sort / pagination | CRUD / persistence |
|---|---|---|---|---|
| Login | Phone/email format + non-empty password check, 900 ms spinner, show/hide password, success navigation (`LoginForm.tsx:34-69,79-96,115-178`) | Forgot password, registration, "auto role detection" | None | No auth session; `rememberMe` local state only (`:29,157-165`). Verified: arbitrary credentials reach `#/dashboard` |
| Owner | Section navigation, search, clinic/payment filters, sorts, 5-row clinic pagination, stop dialog, activate, plan form, toasts (`PlatformOwnerDashboardPage.tsx:156-232,238-295,514-538,695-728`) | Shell action notices, demo disclaimers | All wired except no edit/delete entities | `setClinicStopped` and `createPlan` mutate and persist to `eyadaty.platform.demo.v1` (`data/platform.ts:292-335`) |
| Portal | Section/tab nav, account switch, renew session, data load by session, prescription/lab detail expansion, real print, local question drafts (`PatientPortalPage.tsx:117-212`; `PortalPanels.tsx:266-282,398-413`) | No real OTP; instruction print notice; unsent messages; help/privacy notices | No search/sort/pagination; only counts | Session persisted to `eyadaty.patient.portal.session.v1`; drafts React-local; no clinical CRUD (`data/patientPortal.ts:71,93-111`) |
| Doctor | Call-next, start/complete exam, row selection, open record/labs/prescriptions, Cmd/Ctrl+K focus, search/sort/status tabs, toasts (`DoctorDashboardPage.tsx:60-155,169-195`; `AppointmentsPanel.tsx:454-488,515-573`) | Archive, options, language, notifications, lab/prescription destinations | Search/filter/sort wired; no pagination | Appointment status changes React-local only; `refresh()` reloads static data (`appointmentsData.ts:489-499`) |
| Reception | Navigate to record, query state, search, doctor/status filters, empty row, toasts (`ReceptionDashboardPage.tsx:18-42`; `ReceptionAppointments.tsx:179-251,278-283`) | Print, full schedule, booking, call screen, row actions, pagination, policy cards | Search/filters wired; no sort; pagination notice-only | None; static arrays (`ReceptionAppointments.tsx:37-160`, `ReceptionOverview.tsx:118-167`) |
| Patients | Add-patient opens record, table search/filter, book selection, view opens record, toasts (`PatientsManagementPage.tsx:37-68`; `PatientsTable.tsx:57-64,143-166`) | New appointment, stats, options, booking confirmation, cancel/edit, doctor schedule, pagination | Search/filter wired; no sort; pagination fake | None; quick booking local state only (`QuickBooking.tsx:19-20,47-61,89-139`) |
| Patient record | Tabs, patient edit, add visit, visit/lab dialogs, real print, visit search, breadcrumb nav (`PatientRecordPage.tsx:91-99,101-114,116-234,239-255`) | Save/draft/SMS, ICD search, add drug, lab follow-up, document view/print/download | Visit-history search wired locally; no global search/sort/pagination | Patient edit/add visit React-local only; dialogs have no validation (`RecordDialogs.tsx:73-83,150-175`) |
| Prescriptions / Labs | Shell nav, context banner, notice toast | Explicit placeholder text and demo highlights | None | None |
| Settings | Shell nav, header/panel notices | Save, add service/employee/doctor, tabs, permissions, facility edit — all notice-only | None | None |

### 4.1 Routing and navigation

- Hash routing works for all verified routes; invalid hashes render login but leave the invalid hash in the address bar.
- `navigate()` sets `window.location.hash`, updates local state, and scrolls to top (`App.tsx:41-45`); owner section navigation scrolls to section IDs (`PlatformOwnerDashboardPage.tsx:143-149`).
- Staff sidebar and doctor sidebar are implemented in `AppShell.tsx:16-38,99-102`; doctor variant filters links but does not enforce access.
- No in-app link reaches `owner` or `portal`; they are direct-hash-only.
- `PatientRecordPage` reads `patient`, `patientName`, `appointment`, `appointmentCode`, `context` from hash (`App.tsx:67-77`; `appRoutes.ts:41-49`).

### 4.2 Forms, validation, and submission

| Form | Validation | Submission result |
|---|---|---|
| Login (`LoginForm.tsx:34-69`) | Email or `05\d{8}` plus non-empty password | 900 ms delay, then `onSuccess()` to doctor dashboard; no server check |
| Owner plan (`PlatformOwnerDashboardPage.tsx:259-295`) | Name required, duration enum, non-negative finite price; duplicate-name check in data layer | Persists plan to localStorage and shows success |
| Portal question (`PortalPanels.tsx:398-413`) | Minimum 10 characters | Saved to React state as "local draft — not sent" |
| Quick booking (`QuickBooking.tsx:66-73,127-139`) | Patient selected only; fixed date | Notice only |
| Patient edit / add visit (`RecordDialogs.tsx:73-83,150-175`) | **No validation** | React-local state update |
| Settings forms | **No actual forms** | Notice only |

### 4.3 Data consistency

Verified conflicts:

1. `MRN-9201`:
   - `patients.ts:101-102` → **عبدالله صالح القحطاني**, blood `O+` (`:112`).
   - `components/doctor/appointmentsData.ts:119-121,129` → **طارق عبد الرحمن الهاشمي**, blood `A+`.
   - `components/reception/ReceptionAppointments.tsx:39-42` → **طارق عبد الرحمن الهاشمي**.
2. `MRN-8432` / `MRN-8452`:
   - Reception `ReceptionAppointments.tsx:59-61` uses `MRN-8432` for **سارة إبراهيم القحطاني**.
   - Doctor `appointmentsData.ts:140-142` uses `patientId: MRN-8452` for the same name.
   - Shared `patients.ts` uses `MRN-8452` for **سارة محمد العتيبي**.
3. `findPatientByMrn()` silently returns `patients[0]` for an unknown MRN (`patients.ts:448-450`).
4. `PatientRecordPage.tsx:49-53` overrides the loaded patient's display name from the URL's `patientName`, allowing the identity shown in the record to disagree with the selected MRN.

These are not cosmetic inconsistencies: they cross patient identity, blood type, allergy, and medication context.

### 4.4 Workflow connectivity

| Workflow | Connected? | Actual behavior |
|---|---|---|
| Patient → doctor consultation | Partly | Doctor can call/start/complete and open record; status resets on reload |
| Doctor → lab/prescription module | No | Context parameters are dropped by `App.tsx:80-106`; destination is a placeholder |
| Reception → patient record | Partly | Navigation works; record may show a different identity for the same MRN |
| Reception booking / arrival | No | Notice-only; no appointment record created |
| Patient portal → approved prescriptions/labs | Partly | Read-only derived views; no source API |
| Patient portal → ask doctor | No | Local draft only; explicitly not sent |
| Owner → clinic suspend/activate and plan creation | Partly | Persists to localStorage only; no server |
| Login → role-based landing | No | Always doctor dashboard |

---

## 5. Backend and Database Audit

### 5.1 API endpoints and server code

**No application backend exists.**

Verification:

- No `fetch(`, `axios`, `XMLHttpRequest`, `WebSocket`, or `EventSource` usage in `src/`.
- No `server/`, `api/`, `prisma/`, `migrations/`, SQL, GraphQL, `.env`, or CI configuration.
- `vite.config.ts:6-7` registers only React and Tailwind plugins; no dev proxy.
- The only `fetch(` in the built bundle is Vite's module-preload polyfill, not application code.

Async behavior is simulated:

| Simulated operation | Location | Delay |
|---|---|---|
| Login | `components/LoginForm.tsx:64-68` | 900 ms |
| Doctor appointments | `components/doctor/appointmentsData.ts:494-498` | 260 ms |
| Platform data | `data/platform.ts:231-233` | 260 ms |
| Portal data | `data/patientPortal.ts:260-262` | 220 ms |
| Announcement timers | `PlatformOwnerDashboardPage.tsx:137-141`, `PatientPortalPage.tsx:111-115` | 3.6 s / 4.2 s |

### 5.2 Demo data layers and persistence

| Layer | Data source | Persistence |
|---|---|---|
| Patients | Hardcoded `patients` array (`data/patients.ts:99-446`) | None; edits are React state |
| Doctor appointments | Hardcoded `appointments` array (`components/doctor/appointmentsData.ts:113-479`) | None |
| Reception appointments | Hardcoded local array (`components/reception/ReceptionAppointments.tsx:37-160`) | None |
| Platform | Generated clinics/plans/payments/audit log (`data/platform.ts:105-224`) | `eyadaty.platform.demo.v1` (`:182,192-217`) |
| Patient portal | Derived view models from `patients.ts` (`data/patientPortal.ts:193-243`) | Session only: `eyadaty.patient.portal.session.v1` (`:71,93-111`) |

Storage validation is minimal:

- Platform localStorage is accepted if four top-level properties are arrays (`data/platform.ts:197-205`); element shape, dates, IDs, and references are not validated.
- Portal session is accepted if `role === 'patient'` and `patientId` is a string (`data/patientPortal.ts:93-99`); `otpVerified` and expiry are client-controlled.

### 5.3 Models / entities

TypeScript types exist, but there is no database schema, no migration history, and no referential-integrity enforcement.

| Domain | Types / files | Notes |
|---|---|---|
| Platform | `PlatformUser`, `PlatformPermission`, `PlanDuration`, `SubscriptionPlan`, `ClinicStatus`, `Clinic`, `PaymentStatus`, `Payment`, `AuditEntry`, `PlatformData`, `PlatformStats` (`data/platform.ts:1-68`) | Relations are string IDs: `Clinic.planId`, `Payment.clinicId`, `Payment.planId`; lookups fall back to "غير معروف" (`:271-277`) |
| Patient record | `PatientVisit`, `PatientMedication`, `PatientLab`, `PatientDiagnosis`, `PatientDocument`, `Patient` (`data/patients.ts:1-56`) | Single static array; no normalization |
| Doctor | `Appointment`, `Doctor`, `vitals`, `statusMeta` (`components/doctor/appointmentsData.ts`) | Separate appointment entity from reception |
| Reception | Local `Appointment` type/array (`components/reception/ReceptionAppointments.tsx:1-160`) | Third appointment representation |
| Portal | `PortalSession`, `PortalPrescription`, `PortalLabResult`, `PortalInstruction`, `PortalAppointment`, `PortalData` (`data/patientPortal.ts:8-69`) | View models derived from `Patient`; not new entities, but duplicate status vocabularies |

### 5.4 Validation and error handling

Working validation:

- Login format check (`LoginForm.tsx:34-54`).
- Owner plan form (`PlatformOwnerDashboardPage.tsx:265-278`) and data-layer duplicate check (`data/platform.ts:315-323`).
- Portal question minimum length (`PortalPanels.tsx:398-405`).
- Loader rejections are caught and rendered as error states on owner, portal, and doctor pages.

Weak or missing:

- Patient edit/add-visit dialogs have no validation (`RecordDialogs.tsx:73-83,150-175`).
- Quick booking checks only patient selection and uses a fixed date (`QuickBooking.tsx:66-73,78-83`).
- Stored platform dates are parsed manually (`data/platform.ts:236-239`); malformed values can produce `Invalid Date` / `NaN` in stats and sorting.
- Unknown patient MRN falls back to another patient (`patients.ts:448-450`).
- No server error, conflict, retry, or expiry-refresh handling because there is no server.

### 5.5 Frontend/backend integration status

| Capability | Status |
|---|---|
| API calls | **Not implemented** |
| Authentication token/session from server | **Not implemented** |
| Database reads/writes | **Not implemented** |
| Server-side authorization | **Not implemented** |
| Audit trail | Demo-only, platform mutations (`data/platform.ts:279-335`); no auth/PHI audit |
| File/document storage | **Not implemented** |
| Real OTP | **Not implemented** |
| Real payments/billing | **Not implemented** |
| Real messaging/consultation | **Not implemented** |

### 5.6 Mock, hardcoded, or simulated functionality still in use

- Static clinic ID `#CL-402` and doctor identity (`AppShell.tsx:169,180-183`; `appointmentsData.ts:54-66`).
- Static date `الخميس، 24 أكتوبر 2024` in staff chrome.
- Static reception stats and rows (`ReceptionOverview.tsx:118-167`; `ReceptionAppointments.tsx:37-160`).
- Generated platform data relative to current date (`data/platform.ts:98-180,219-224`).
- Fake compliance/security claims (`LoginPage.tsx:51-55,90-100`; `ClinicStatusPanels.tsx:100-153,232-235`; `ClinicKpis.tsx:67-70`).
- Fake drug-interaction claim (`PrescriptionSection.tsx:116-122`).
- Fake approvals/signatures derived from visit status and physician strings (`data/patientPortal.ts:194-232`; `PortalPanels.tsx:109,126,194-196`).
- Explicit "will be activated later" notices (`LoginForm.tsx:67,107`; `App.tsx:85,99`; `ModulePlaceholderPage.tsx:17,63-66`).

---

## 6. Security Audit

### 6.1 Authentication and sessions

**Critical: no real authentication exists.**

- `LoginForm.tsx:34-69` checks only input format and a non-empty password, waits 900 ms, then calls `onSuccess()`.
- `App.tsx:112` always navigates to `dashboard`.
- No token, cookie, session store, role claim, logout, session expiry, or refresh flow exists.
- `rememberMe` is unused React state (`LoginForm.tsx:29,157-165`).

**Critical: patient portal OTP is simulated.**

- `newSession()` sets `otpVerified: true` without any verification (`data/patientPortal.ts:82-91`).
- `isSessionValid()` trusts `role`, `patientId`, `otpVerified`, and `sessionExpiresAt` read from `localStorage` (`:93-99,143-149,250-253`).
- The UI nevertheless displays "جلسة آمنة برمز OTP نشط" and "ملف موثّق" (`PatientPortalPage.tsx:221-232`).
- The account dialog admits no real OTP service exists (`PatientPortalPage.tsx:403-406`), but the surrounding labels remain authoritative-looking.
- Any visitor can switch to any listed patient MRN without OTP (`data/patientPortal.ts:122-129`; `PatientPortalPage.tsx:381-400`).

### 6.2 Role and permission enforcement

| Mechanism | Evidence | Assessment |
|---|---|---|
| No route guards | `App.tsx:47-112` | Any role can open any hash URL |
| `canManagePlatform` | `data/platform.ts:82-90` | Called on load (`page:121`) and activate (`page:239`) only |
| Stop-clinic mutation | `PlatformOwnerDashboardPage.tsx:248-257` | **No `canManagePlatform` call** |
| Plan creation | `PlatformOwnerDashboardPage.tsx:259-295` | **No guard call**; data-layer function also unguarded (`platform.ts:311-335`) |
| Doctor clinic check | `appointmentsData.ts:481-499` | Checks `authorizedClinics` against hardcoded `clinic.id`, then filters by `doctor.clinicId` (`:496`) |
| Doctor nav variant | `AppShell.tsx:32-38,99-102` | Hides links only; no enforcement |
| Reception restriction claim | `ClinicStatusPanels.tsx:143-146` | Claims automatic blocking that is not implemented |

All guards are frontend-only. A real API/server must repeat and enforce them.

### 6.3 Patient medical data privacy

Critical weaknesses:

1. **Medical records are addressable by URL parameters.** `patient`, `patientName`, `appointment`, `appointmentCode`, and `context` are read directly from the hash (`App.tsx:67-77`; `appRoutes.ts:41-49`). Changing `patient` opens another patient's record.
2. **Unknown MRN silently shows a different patient** (`patients.ts:448-450`).
3. **URL display-name override** can make the displayed identity disagree with the loaded MRN (`PatientRecordPage.tsx:49-53`).
4. **In-app links expose MRN/name in the hash** (`DoctorDashboardPage.tsx:130-138`; `PatientsManagementPage.tsx:52-55`).
5. **Portal account switcher lists all patient names and MRNs** (`PatientPortalPage.tsx:381-400`).
6. **Raw phone numbers remain in `PortalData.patient`** (`data/patientPortal.ts:54-56,151-156,211`); masking is display-only via `maskPhone()`.
7. **Contradictory clinical context:** the same MRN maps to different names, blood types, and allergies across datasets (§4.3).
8. **Hardcoded false allergy-safety statement** (`PrescriptionSection.tsx:116-122`) for a patient whose record says penicillin is prohibited (`patients.ts:124-127`).

Positive: no `console.*` logging was found in `src/`, so sensitive data is not intentionally written to the browser console.

### 6.4 API access restrictions and sensitive-data exposure

- There is no API, so there are no server-side access restrictions to audit. All restrictions are client-side and bypassable.
- External font requests are made to Google Fonts (`index.html:8-13`); no Content-Security-Policy meta tag or header configuration exists.
- No secrets, API keys, tokens, or credentials were found in source or root config, and no `.env` files exist. Password-related identifiers exist in `LoginForm.tsx` but no values are present or printed in this report.

### 6.5 Input validation weaknesses

- Patient edit/add-visit dialogs accept unvalidated input (`RecordDialogs.tsx:73-83,150-175`).
- Visit IDs are collision-prone (`RecordDialogs.tsx:155`).
- Quick booking uses a fixed date and only patient selection (`QuickBooking.tsx:66-83`).
- Platform localStorage is not shape-validated beyond top-level arrays (`platform.ts:197-205`).
- No escaping/sanitization concerns were found because no `innerHTML`, `dangerouslySetInnerHTML`, or `eval` usage exists.

### 6.6 Obvious security weaknesses summary

| Severity | Issue | Evidence |
|---|---|---|
| Critical | No authentication; login always succeeds | `LoginForm.tsx:34-69`, `App.tsx:112` |
| Critical | Patient record accessible by URL parameter | `App.tsx:67-77`, `appRoutes.ts:41-44` |
| Critical | Client-controlled portal session marked OTP-verified | `patientPortal.ts:82-99,250-253`, `PatientPortalPage.tsx:221-232` |
| Critical | Any listed patient can be selected without authorization | `patientPortal.ts:122-129`, `PatientPortalPage.tsx:381-400` |
| Critical | No server-side authorization anywhere | Whole `src/`; no API/server |
| High | Owner mutations not guarded | `PlatformOwnerDashboardPage.tsx:248-295`, `platform.ts:292-335` |
| High | False compliance/safety claims | `LoginPage.tsx:51-55,90-100`, `PrescriptionSection.tsx:116-122`, `ClinicStatusPanels.tsx:143-146` |
| High | Patient identity/data conflicts across MRNs | §4.3 |
| Medium | External fonts with no CSP | `index.html:8-13` |
| Medium | MRN/name exposed in hash URLs | `DoctorDashboardPage.tsx:130-138`, `PatientsManagementPage.tsx:52-55` |

---

## 7. Quality and Reliability

### 7.1 Build, lint, console, assets

| Check | Result |
|---|---|
| `npm run lint` | **Passed** during this audit (`oxlint` produced no output/errors) |
| `npm run build` | **Passed earlier in this session** after final portal code; not re-run here to avoid modifying `dist/` |
| Browser console errors | **0** across all 11 route checks |
| Broken imports/routes | None found; all static imports resolve |
| Missing assets | `favicon.svg` exists and is referenced (`index.html:5`); `icons.svg` exists but unused |
| Dangerous DOM APIs | No `eval`, `innerHTML`, or `dangerouslySetInnerHTML` found |
| Test coverage | **None** — no test script or test files |
| Accessibility verification | Keyboard/screen-reader behavior **Not Verified**; code review found missing labels/focus traps |

### 7.2 Performance

- All pages are statically imported in `App.tsx:11-19`; no code splitting or lazy loading.
- Built bundle from the last successful build: `index-*.js` ≈ **509 KB** (127 KB gzip) and CSS ≈ **42.6 KB** (8.4 KB gzip). Vite emitted a chunk-size warning.
- No virtualization; doctor table renders 18 rows and platform clinics paginate 5 at a time, so current data volume is small.
- Async loaders add intentional 220–260 ms delays (`platform.ts:232`, `patientPortal.ts:261`, `appointmentsData.ts:495`).

### 7.3 Maintainability and duplication

Strengths:

- Clear folder separation by domain (doctor, portal, reception, patients, settings, medical record).
- Consistent Tailwind utility patterns and shared layout shells.
- TypeScript view models for major domains.
- Reusable computed helpers for platform stats, clinic status, and portal derivation.

Issues:

- Three separate appointment representations (`appointmentsData.ts`, `ReceptionAppointments.tsx`, portal view).
- Patient lookup/status/date logic duplicated across `patients.ts`, `patientPortal.ts`, `PatientPortalPage.tsx`, and `platform.ts`.
- `AppShell` supports full/doctor variants but owner and portal have entirely separate shells; four shell patterns total.
- Unused code/assets: `App.css`, `SettingsSidebar.tsx`, react/vite/hero SVGs/PNG, `public/icons.svg`, `rememberMe`.
- `tsconfig.app.json:20-23` enables some checks but not `strict` or `noUncheckedIndexedAccess`; `main.tsx:6` and portal code use non-null/index assumptions.
- Oxlint config has only 2 rules (`.oxlintrc.json:4-7`).
- `README.md` remains the Vite template; no architecture, security, or deployment documentation.

### 7.4 Potential runtime errors and UX defects

- Unknown MRN shows wrong patient instead of an error (`patients.ts:448-450`).
- Malformed stored platform dates can produce `NaN` stats/sorting (`platform.ts:236-239,258-269`).
- Dialogs lack Escape/focus-trap; overlay click can discard input (`RecordDialogs.tsx:17-27`; `PatientPortalPage.tsx:348-356`).
- Portal nav buttons have no accessible name below `lg` because labels are hidden and icons are `aria-hidden` (`PortalHeader.tsx:88-100`).
- Print output is unverified; no print stylesheet exists (`index.css:1-22`).
- Invalid hash remains in the URL while login is rendered.

---

## 8. Final Assessment

### 8.1 Overall readiness

**Not production-ready.** The project is a strong interactive frontend prototype with good Arabic RTL visual execution, but it lacks the backend, security, data integrity, and role enforcement required for a medical SaaS product. It must not be used with real patient data in its current state.

### 8.2 Scores

| Category | Score | Rationale |
|---|---:|---|
| UI | **8/10** | Polished, coherent, high-fidelity pages; deductions for placeholders, false claims, a11y gaps, missing states |
| Functionality | **5/10** | Many real frontend interactions, but most workflows stop at notices or local state |
| Backend integration | **1/10** | No API, database, schema, or server code exists |
| Security | **2/10** | Client-only guards, URL-based patient access, simulated OTP, false compliance claims |
| Responsiveness | **7/10** | Consistent responsive utilities; no overflow at 800 px; smaller breakpoints and print output Not Verified |
| Code quality | **6/10** | Organized and typed, lint clean, but duplicated models, dead code, no tests, minimal lint rules |

### 8.3 Critical issues that must be fixed

1. Build a real authenticated backend with OTP/session verification and server-side authorization.
2. Remove URL-hash patient identity as an access mechanism; resolve the patient from the authenticated session only.
3. Enforce patient-level, doctor-clinic, and owner permissions on every API route and mutation.
4. Unify the patient/appointment/prescription/lab model and remove conflicting MRN/name/blood-type/allergy data.
5. Remove or genuinely implement fake compliance, OTP, approval, signature, and drug-interaction claims — especially `PrescriptionSection.tsx:116-122`.
6. Add guards and role-based landing after login; currently any input reaches the doctor dashboard.
7. Implement real CRUD/persistence for bookings, queue state, patient edits, settings, messaging, billing, and lab/prescription modules.
8. Add loading/error/retry states to reception, patients, record, placeholders, and settings.
9. Fix dialog accessibility and portal nav accessible names.

### 8.4 Important improvements

- Replace all `setTimeout` loaders with real API calls and proper abort/error/retry handling.
- Move platform mutations behind the same owner guard on both client and server.
- Implement real audit logging for auth, PHI access, edits, and financial actions.
- Add validation schemas for all forms and stored data.
- Add print stylesheets and verify printed output.
- Remove unused assets/components and consolidate shell patterns.
- Add unit/integration tests and CI.
- Bundle fonts locally and add a Content-Security-Policy.

### 8.5 Optional enhancements

- Lazy-load route chunks to reduce the 509 KB bundle.
- Add real pagination/sorting to doctor, reception, and patients tables.
- Add session-expiry countdown and secure re-authentication modal.
- Add empty-state illustrations and consistent visible toasts on all pages.
- Add accessibility annotations, focus management, and screen-reader labels.
- Add deployment/environment documentation and remove the template README.

### 8.6 Prioritized roadmap

| Priority | Work | Outcome |
|---|---|---|
| **P0 — Security foundation** | Backend, real OTP/session, API auth, server-side role/patient checks, remove URL-based patient access | Stops unauthorized PHI access |
| **P0 — Data integrity** | Single normalized data model; resolve MRN conflicts; remove false allergy-safety claim | Prevents clinically unsafe contradictions |
| **P1 — Route/role enforcement** | Route guards, role-based login landing, guard owner mutations | Roles become real, not cosmetic |
| **P1 — Real CRUD** | Appointments, bookings, patient edits, queue state, settings, messages, billing, labs/prescriptions | Workflows become connected |
| **P2 — Replace placeholders** | Implement staff prescriptions/labs modules and settings forms; add missing states | Removes dead ends |
| **2 — Accessibility/QA** | Dialog focus traps, labels, print CSS, tests, mobile/tablet verification at all breakpoints | Production-quality UX |
| **P3 — Performance/docs** | Code splitting, local fonts, CSP, remove dead code, real README/CI | Maintainability and performance |

---

## Appendix A — Verification Log

### Commands

- `npm run lint` — **passed**, no findings.
- `npm run build` — **passed earlier in this session**; not re-run during this audit.
- No application files were modified during the audit.

### Browser checks performed

- Verified all 10 routes plus one invalid route.
- Confirmed Arabic RTL direction and document titles on every route.
- Confirmed zero console errors.
- Confirmed no horizontal overflow at 800 px.
- Confirmed async dashboards render after their simulated loaders.
- Confirmed arbitrary login credentials navigate to `#/dashboard`.
- Confirmed portal route renders patient data from shared records and account switching changes the session.
- Confirmed patient portal tabs, message validation, prescription/lab panels, and billing empty state from the preceding implementation verification.

### Explicitly Not Verified

- Real backend endpoints, database behavior, and server-side authorization.
- Real OTP delivery and verification.
- Production build rerun during this audit.
- Viewports below 800 px and physical mobile/tablet devices.
- Screen-reader and keyboard focus behavior.
- Printed output quality.
- Email/SMS/payment/messaging integrations.
- Any claim of NPHIES, HIPAA, ZATCA, CBAHI, or SSL compliance.




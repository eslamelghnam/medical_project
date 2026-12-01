# Clinical workflow (Phases 6, 7 and 8)

This is the implemented Phase 6 workflow after migration `0008`, the Phase 7 medical-record additions in `0009`, and the Phase 8 prescription/lab/portal additions in `0010`. It is a local product description, not a clinical-compliance claim. Billing and external integrations remain out of scope.

## 1. Patient registration and identity

1. A permitted staff member creates a patient with demographics and a reason. The server issues `MRN-######` from a tenant-scoped `mrn_counters` row; MRN, patient ID and tenant ID are immutable.
2. Optional national ID is HMAC-hashed for exact duplicate detection and optionally AES-GCM encrypted into `bytea` (`national_id_encrypted`). Phone alone is not a uniqueness key. Near-duplicate name + date-of-birth checks are performed by the service.
3. Updates may change demographics only. Activation/deactivation use `POST /tenant/patients/:id/status`; no patient row is deleted.
4. `primary_physician_id` is a composite tenant FK to `doctors(tenant_id, doctor_id)`. A cross-tenant physician is rejected, and deleting a doctor clears only that column.

## 2. Appointments and queue

- `scheduled → waiting → in_examination → completed`, with `cancelled` / `no_show` as terminal side states. Cancellation/no-show requires a reason.
- Booking validates patient, doctor, branch and department in the same tenant and checks doctor conflicts inside a transaction advisory lock. Clinic-local wall times are converted using the tenant timezone.
- Rescheduling requires the current `version` (optimistic concurrency) and a reason.
- Check-in allocates a daily queue number serialized per doctor/branch/day.
- Every status transition appends an immutable `appointment_status_events` row. The tenant role has **no `DELETE` privilege** on appointments after `0008`; corrections are new state transitions/events, not row deletion.

## 3. Encounters, notes and diagnoses

- An encounter can start from an appointment or directly. It begins `draft`, may move to `in_progress`, then `signed`.
- Draft encounters may be edited by an authorized, doctor-owned actor. Signing requires a recent authenticated session (within 30 minutes; if MFA is enrolled, `session.mfaVerifiedAt` within 30 minutes). Owner clinicians follow the same rule, with no forced MFA enrollment for solo doctors.
- Notes and diagnoses are append-only. A signed encounter accepts only `correction` notes with `supersedes_id`; a diagnosis correction inserts a new row with its own `supersedes_id`. The original row is never updated or deleted.
- ICD-10 codes are format-validated only; no diagnosis catalogue is claimed.
- Signed encounters are immutable at the service layer and by `BEFORE UPDATE` / `BEFORE DELETE` triggers; `DELETE` is rejected unconditionally by `app.reject_delete()`.

## 4. Prescriptions and amendments

1. A prescription draft may only be created from a **signed** encounter. Medication items may optionally reference a tenant medication catalog row; otherwise they are clinician-entered text (name, strength, dose, route, frequency, duration, quantity, instructions).
2. Before signing, an authorized clinician may run contraindication checks. Results are `clear`, `conflict` or `unknown`; a `conflict` blocks adding/signing, and `unknown` is shown with an explicit non-conclusive warning. `clear` means only “no match in the checked data”.
3. Signing requires the same fresh-authentication rule as encounter signing and sets `signed_by` / `signed_at` and status together. Signed prescriptions cannot be edited or deleted.
4. `correct`, `void`, `discontinue` and `complete` create a **new prescription version** linked by `amends_prescription_id`, with a required reason. Nothing mutates the signed original.
5. No drug database, interaction repository or external allergy decision-support service is shipped; the catalog is empty by default.

## 5. Lab orders

- Orders are created before results exist. Status flow: `ordered → in_progress → completed | cancelled`. Cancellation requires a reason.
- Each transition appends an immutable `lab_order_events` row. Terminal (`completed`/`cancelled`) orders reject direct `UPDATE`; `DELETE` is rejected by `app.reject_delete()`.
- Results are separate append-only `lab_results` versions with test name/code, value, unit, reference range and flag (`normal`/`abnormal`/`critical`). Corrections insert a linked version; content is never rewritten.
- Verification is a separate endpoint requiring a fresh authenticated session and sets only `verified_by`/`verified_at` under a transaction-local trigger flag. Unverified results are not shown in the patient portal.
- No attachments, instruments, HL7/FHIR integration or full LIS are implemented.

## 6. Patient record and timeline

- `GET /tenant/patients/:id/record` returns demographics, a canonical timeline and permitted sections (appointments, encounters, diagnoses, prescriptions, lab orders, allergies, observations, documents). Sections are included only when the caller holds the matching read permission.
- Timeline entries are always `{ kind, id, at, label }`. `kind` is one of `appointment`, `note`, `diagnosis`, `prescription`, `lab_order`, `allergy`, `observation`, `document`; `at` is an ISO-8601 UTC timestamp; `label` is a status, note type, code/description, severity, source or category (not PHI-bearing free text from all sections).
- Every PHI read appends one `access_logs` row. Audit records contain identifiers and state changes only, never clinical payloads.
- The `#/record` UI mirrors these sections in accessible tabs. Print output is generated from the same API-backed record, not from hardcoded strings, and states that it is not a medical certificate or legal assurance.

## 7. Allergies, observations and document links (Phase 7)

- Allergy rows are append-only. Recording requires `tenant.allergies.manage`; corrections insert a new row with `supersedes_id`. Verification is a separate endpoint requiring `tenant.allergies.verify` plus the same recent-authentication rule as signing; it writes only `verified_by`/`verified_at` under a transaction-local trigger flag. A verified allergy's content cannot be rewritten.
- Observation rows are append-only and require `tenant.vitals.record`. Each row has `sourceCode` `real` or `demo`; the API and UI always label the source explicitly. Corrections insert a new row with `supersedes_id`.
- Document links are metadata-only records (`file_objects` + `patient_documents`). The API requires storage bucket/key, MIME type, size and SHA-256 checksum but returns `downloadUrl: null` because no private storage provider is configured. No file content is uploaded or downloaded.
- Doctors see these objects only through encounters they own; other roles must hold the section permission and remain in the same tenant.

## 8. Patient portal (Phase 8)

- The portal uses the real server-issued OTP session from Phase 3. When no OTP provider is configured the request endpoint returns an explicit `503`; the page shows the error and no clinical data.
- `GET /portal/me` is the only account source. URL/localStorage patient identifiers are ignored, and every clinical read re-authorizes the patient against `patient_portal_access` before touching tenant data.
- Instructions come only from signed encounter notes; prescriptions are shown only when signed/active; labs are shown only after verification. Messages are append-only records, not a doctor-notification or delivery guarantee.
- Billing remains an honest `not_available` empty state: Phase 9 added provider-neutral owner/tenant invoices and ledgers, but no verified paid portal invoice flow or provider integration exists before D-19.

## 9. Hardening rules to remember

- Do not add a runtime query that deletes an appointment, signed record, terminal lab order, lab result, portal message, contraindication check, note, diagnosis, item, event, allergy, observation or document link. Use the documented state transition or insert a linked version.
- Do not reintroduce a single-column doctor reference on `patients.primary_physician_id`; it breaks tenant isolation.
- Do not change applied migrations `0001`–`0009`. New database changes require a new numbered forward migration plus a corresponding Drizzle mirror update and migration test.
- Do not label demo observations as real, synthesize a document download URL, or claim the application is “safe” or certified compliant.

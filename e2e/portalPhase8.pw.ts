import { expect, test, type Page } from '@playwright/test'

// Browser-level UI contract only. All /api/v1 responses are explicit synthetic
// fixtures; unknown requests fail loudly. Backend integration tests prove the
// real authorization, RLS and immutability guarantees.
const patientId = '11111111-1111-4111-8111-111111111111'
const foreignPatientId = '99999999-9999-4999-8999-999999999999'
const tenantId = 'tenant-1'

const me = {
  scope: 'patient_portal',
  user: { id: 'portal-user-1', fullName: 'مريض بوابة E2E' },
  memberships: [],
  activeTenantId: null,
  mfa: { enabled: false, verifiedInSession: false, enrollmentRequired: false },
  permissions: { platformPermissions: [], tenantPermissions: [] },
}

const portalMe = {
  status: 'ok',
  user: { id: 'portal-user-1' },
  patients: [{ patientId, tenantId, relationshipCode: 'self' }],
}

const summary = {
  patient: { patientId, fullName: 'مريض بوابة E2E', mrn: 'MRN-PORTAL-001', registeredAt: '2026-01-01T00:00:00.000Z' },
  relationshipCode: 'self',
  signedVisitCount: 1,
}

const instructions = {
  items: [{
    id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    noteType: 'plan',
    body: 'خطة علاجية موقعة من الطبيب',
    signedAt: '2026-02-01T10:00:00.000Z',
    visitAt: '2026-02-01T09:00:00.000Z',
  }],
}

const prescriptions = {
  items: [{
    id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
    status: 'active',
    prescribedAt: '2026-02-01T10:00:00.000Z',
    signedAt: '2026-02-01T10:30:00.000Z',
    notes: null,
    items: [{
      medicationName: 'دواء E2E الموقع',
      strength: '10mg',
      dose: 'قرص واحد',
      routeCode: 'oral',
      frequencyCode: 'daily',
      durationDays: 14,
      instructions: null,
    }],
  }],
}

const labs = {
  items: [{
    id: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
    testName: 'تحليل E2E الموثق',
    testCode: 'CBC',
    valueText: '7.4',
    unit: 'g/dL',
    referenceRange: '6-8',
    flagCode: 'normal',
    verifiedAt: '2026-02-02T10:00:00.000Z',
  }],
}

const billing = {
  status: 'not_available',
  items: [],
  message: 'الفوترة الإلكترونية للبوابة ستُفعّل في مرحلة لاحقة؛ لا توجد فواتير متاحة حالياً.',
}

function json(body: unknown): { status: number; contentType: string; body: string } {
  return { status: 200, contentType: 'application/json', body: JSON.stringify(body) }
}

async function stubPortalApi(page: Page, requestedPaths: string[]) {
  await page.route('**/api/v1/**', async (route) => {
    const path = new URL(route.request().url()).pathname.replace(/^\/api\/v1/, '')
    requestedPaths.push(path)
    if (path === '/auth/me') return route.fulfill(json(me))
    if (path === '/auth/csrf') return route.fulfill(json({ csrfToken: 'e2e-csrf-token' }))
    if (path === '/portal/me') return route.fulfill(json(portalMe))
    if (path === `/portal/patients/${patientId}/summary`) return route.fulfill(json(summary))
    if (path === `/portal/patients/${patientId}/instructions`) return route.fulfill(json(instructions))
    if (path === `/portal/patients/${patientId}/prescriptions`) return route.fulfill(json(prescriptions))
    if (path === `/portal/patients/${patientId}/labs`) return route.fulfill(json(labs))
    if (path === `/portal/patients/${patientId}/messages`) {
      if (route.request().method() === 'POST') {
        const body = route.request().postDataJSON() as { subject?: string; body: string }
        return route.fulfill(json({
          id: 'dddddddd-dddd-4ddd-8ddd-dddddddddddd',
          senderRole: 'patient',
          subject: body.subject ?? null,
          body: body.body,
          sentAt: '2026-02-03T10:00:00.000Z',
        }))
      }
      return route.fulfill(json({ items: [] }))
    }
    if (path === `/portal/patients/${patientId}/billing`) return route.fulfill(json(billing))
    return route.fulfill({
      status: 404,
      contentType: 'application/json',
      body: JSON.stringify({ code: 'E2E_UNEXPECTED_REQUEST', message: `Unexpected API request: ${path}` }),
    })
  })
}

test('portal ignores tampered patient identifiers and shows only server-authorized data', async ({ page }) => {
  const requestedPaths: string[] = []
  await page.addInitScript((foreignId) => {
    window.localStorage.setItem('portalPatientId', foreignId)
    window.localStorage.setItem('patientId', foreignId)
  }, foreignPatientId)
  await stubPortalApi(page, requestedPaths)

  await page.goto(`/#/portal?patient=${foreignPatientId}`)
  await expect(page.getByText('مريض بوابة E2E')).toBeVisible()
  await expect(page.getByText('خطة علاجية موقعة من الطبيب')).toBeVisible()

  await page.getByRole('tab', { name: /روشتاتي/ }).click()
  await expect(page.getByText('دواء E2E الموقع')).toBeVisible()
  await expect(page.getByText('فعالة')).toBeVisible()

  await page.getByRole('tab', { name: /نتائج التحاليل/ }).click()
  await expect(page.getByText('تحليل E2E الموثق')).toBeVisible()
  await expect(page.getByText('7.4')).toBeVisible()

  expect(requestedPaths.some((path) => path.includes(foreignPatientId))).toBe(false)
  expect(requestedPaths).toContain(`/portal/patients/${patientId}/labs`)
})

test('portal sends messages only to the server-selected patient', async ({ page }) => {
  const requestedPaths: string[] = []
  await stubPortalApi(page, requestedPaths)
  await page.goto('/#/portal')

  await expect(page.getByText('مريض بوابة E2E')).toBeVisible()
  await page.getByRole('tab', { name: /اسأل طبيبك/ }).click()
  await page.getByLabel(/سؤالك للطبيب المعالج/).fill('سؤال من بوابة E2E')
  await page.getByRole('button', { name: /إرسال الرسالة/ }).click()
  await expect(page.getByText('تم إرسال رسالتك إلى العيادة.')).toBeVisible()
  expect(requestedPaths).toContain(`/portal/patients/${patientId}/messages`)
})

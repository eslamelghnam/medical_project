import { expect, test, type Page } from '@playwright/test'

// Browser-level UI contract tests. API responses are explicit synthetic fixtures so
// CI does not need a production database. Unknown /api/v1 routes fail with 404;
// real API/security guarantees are covered by backend integration tests.
const patientId = '11111111-1111-4111-8111-111111111111'
const encounterId = '33333333-3333-4333-8333-333333333333'
const tenantId = 'tenant-1'

const me = {
  scope: 'tenant_staff',
  user: { id: 'user-1', fullName: 'د. اختبار' },
  memberships: [{ tenantId, roleName: 'doctor', branchId: null }],
  activeTenantId: tenantId,
  mfa: { enabled: true, verifiedInSession: true, enrollmentRequired: false },
  permissions: {
    platformPermissions: [],
    tenantPermissions: ['tenant.patients.read', 'tenant.encounters.read', 'tenant.encounters.sign'],
  },
}

const settings = {
  profile: {
    id: tenantId,
    displayName: 'عيادة اختبار E2E',
    slug: 'e2e-clinic',
    status: 'active',
    timezone: 'Asia/Riyadh',
    currencyCode: 'SAR',
    countryCode: 'SA',
  },
  contact: null,
  workingHours: [],
  preferences: null,
  branding: { logoUrl: null, brandColor: null },
}

const patient = {
  id: patientId,
  mrn: 'MRN-E2E-001',
  fullName: 'مريض اختبار E2E',
  phoneE164: '+966500000123',
  email: null,
  address: null,
  dateOfBirth: '1990-01-01',
  genderCode: 'male',
  bloodTypeCode: null,
  status: 'active',
  primaryPhysicianId: null,
  registeredAt: '2026-01-01T00:00:00.000Z',
  createdAt: '2026-01-01T00:00:00.000Z',
}

const record = {
  patient,
  timeline: [
    { kind: 'note', id: encounterId, at: '2026-02-01T10:00:00.000Z', label: 'examination' },
  ],
  sections: {
    encounters: [
      {
        id: encounterId,
        patientId,
        appointmentId: null,
        doctorId: null,
        branchId: null,
        departmentId: null,
        encounterType: 'consultation',
        reason: null,
        status: 'in_progress',
        startedAt: '2026-02-01T10:00:00.000Z',
        endedAt: null,
        signedAt: null,
        signedBy: null,
        createdAt: '2026-02-01T10:00:00.000Z',
        notes: [{ id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', noteType: 'examination', body: 'فحص E2E من الخادم' }],
      },
    ],
    diagnoses: [],
    prescriptions: [],
    labOrders: [],
    allergies: [
      {
        id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
        substance: 'البنسلين E2E',
        severityCode: 'severe',
        criticalFlag: true,
        verifiedAt: '2026-02-01T10:30:00.000Z',
        supersededById: null,
        isVerified: true,
      },
    ],
    observations: [
      {
        id: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
        code: 'systolic_bp',
        value: '122',
        unit: 'mmHg',
        sourceCode: 'real',
        isDemo: false,
        recordedAt: '2026-02-01T10:35:00.000Z',
        supersededById: null,
      },
      {
        id: 'dddddddd-dddd-4ddd-8ddd-dddddddddddd',
        code: 'heart_rate',
        value: '90',
        unit: 'bpm',
        sourceCode: 'demo',
        isDemo: true,
        recordedAt: '2026-02-01T10:36:00.000Z',
        supersededById: null,
      },
    ],
    documents: [
      {
        id: 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee',
        title: 'تقرير E2E',
        categoryCode: 'imaging',
        documentDate: '2026-02-01',
        scanStatus: 'pending',
        uploadStatus: 'linked',
        downloadUrl: null,
      },
    ],
  },
}

function json(body: unknown): { status: number; contentType: string; body: string } {
  return { status: 200, contentType: 'application/json', body: JSON.stringify(body) }
}

async function stubApi(page: Page) {
  await page.route('**/api/v1/**', async (route) => {
    const path = new URL(route.request().url()).pathname.replace(/^\/api\/v1/, '')
    if (path === '/auth/me') return route.fulfill(json(me))
    if (path === '/auth/csrf') return route.fulfill(json({ csrfToken: 'e2e-csrf-token' }))
    if (path === '/tenant/settings') return route.fulfill(json(settings))
    if (path.startsWith('/tenant/branches')) {
      return route.fulfill(json({ items: [], total: 0, page: 1, pageSize: 100 }))
    }
    if (path === `/tenant/patients/${patientId}`) return route.fulfill(json(patient))
    if (path === `/tenant/patients/${patientId}/record`) return route.fulfill(json(record))
    // Unknown API calls are a test failure, not a silent fallback.
    return route.fulfill({
      status: 404,
      contentType: 'application/json',
      body: JSON.stringify({ code: 'E2E_UNEXPECTED_REQUEST', message: `Unexpected API request: ${path}` }),
    })
  })
}

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    const target = window as Window & { __phase7PrintCalled?: boolean }
    target.__phase7PrintCalled = false
    window.print = () => {
      target.__phase7PrintCalled = true
    }
  })
  await stubApi(page)
})

test('patient record tabs show API-backed allergies, observations, and document metadata', async ({ page }) => {
  await page.goto(`/#/record?patient=${patientId}`)

  await expect(page.getByRole('tablist', { name: 'أقسام الملف الطبي' })).toBeVisible()
  await page.getByRole('tab', { name: 'الحساسيات' }).click()
  await expect(page.getByRole('tabpanel')).toContainText('البنسلين E2E')
  await expect(page.getByRole('tabpanel')).toContainText('موثّقة في')

  await page.getByRole('tab', { name: 'القياسات' }).click()
  await expect(page.getByRole('tabpanel')).toContainText('قياس حقيقي مسجّل')
  await expect(page.getByRole('tabpanel')).toContainText('قيمة عرض تجريبي')

  await page.getByRole('tab', { name: 'المستندات' }).click()
  await expect(page.getByRole('tabpanel')).toContainText('تقرير E2E')
  await expect(page.getByRole('tabpanel')).toContainText('لا يوجد رابط تنزيل حالياً')
})

test('print uses the loaded record data and carries an honest disclaimer', async ({ page }) => {
  await page.goto(`/#/record?patient=${patientId}`)
  await expect(page.getByText('الخط الزمني السريري')).toBeVisible()
  await page.getByRole('button', { name: 'طباعة الملف' }).click()

  const printCalled = await page.evaluate(() => {
    const target = window as Window & { __phase7PrintCalled?: boolean }
    return target.__phase7PrintCalled === true
  })
  expect(printCalled).toBe(true)

  const sheet = page.getByTestId('record-print-sheet')
  await expect(sheet).toContainText('فحص E2E من الخادم')
  await expect(sheet).toContainText('البنسلين E2E')
  await expect(sheet).toContainText('122 mmHg')
  await expect(sheet).toContainText('قيمة عرض تجريبي')
  await expect(sheet).toContainText('لا يُعد شهادة طبية')

  const bodyText = await page.locator('body').innerText()
  expect(bodyText).not.toMatch(/آمنة طبياً|مضمونة طبياً|شهادة سلامة/)
})

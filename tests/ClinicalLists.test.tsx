import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Navigate } from '../src/appRoutes'
import type { Me } from '../src/auth/types'
import { ApiError } from '../src/lib/authApi'
import { clinicApi } from '../src/lib/clinicApi'
import { clinicalApi } from '../src/lib/clinicalApi'
import { LabsPage } from '../src/pages/LabsPage'
import { PrescriptionsPage } from '../src/pages/PrescriptionsPage'
import { branches, labOrder, meWith, patient, prescription, settings } from './fixtures'

const state = vi.hoisted(() => ({ me: null as Me | null }))

vi.mock('../src/auth/useAuth', () => ({ useAuth: () => ({ me: state.me }) }))

vi.mock('../src/lib/clinicalApi', () => ({
  clinicalApi: {
    listPrescriptions: vi.fn(),
    listContraindicationChecks: vi.fn(),
    listLabOrders: vi.fn(),
    listLabResults: vi.fn(),
    createLabResult: vi.fn(),
    verifyLabResult: vi.fn(),
    listPatients: vi.fn(),
    signPrescription: vi.fn(),
    amendPrescription: vi.fn(),
    changeLabOrderStatus: vi.fn(),
  },
}))

vi.mock('../src/lib/clinicApi', () => ({
  clinicApi: { getSettings: vi.fn(), listBranches: vi.fn() },
}))

const api = vi.mocked(clinicalApi)
const fullPermissions = [
  'tenant.patients.read',
  'tenant.prescriptions.read',
  'tenant.prescriptions.create',
  'tenant.prescriptions.sign',
  'tenant.prescriptions.check',
  'tenant.labs.read',
  'tenant.labs.order',
  'tenant.labs.record',
  'tenant.labs.verify',
]

describe('PrescriptionsPage (M-9)', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    api.listPrescriptions.mockResolvedValue({ items: [prescription], total: 1, page: 1, pageSize: 10 })
    api.listPatients.mockResolvedValue({ items: [patient], total: 1, page: 1, pageSize: 100 })
    api.listContraindicationChecks.mockResolvedValue({ items: [] } as never)
    api.signPrescription.mockResolvedValue({} as never)
    api.amendPrescription.mockResolvedValue({} as never)
    vi.mocked(clinicApi.getSettings).mockResolvedValue(settings)
    vi.mocked(clinicApi.listBranches).mockResolvedValue({ items: branches, total: 1 })
    state.me = meWith(fullPermissions)
  })

  it('wires real prescriptions, shows patient names, filters and navigation in RTL', async () => {
    const navigate: Navigate = vi.fn()
    render(<PrescriptionsPage navigate={navigate} />)
    expect(await screen.findByText('مريض اختبار')).toBeTruthy()
    expect(api.listPrescriptions).toHaveBeenCalledWith({ page: 1, pageSize: 10, status: '', sort: 'created' })
    expect(screen.getByRole('main')).toHaveAttribute('dir', 'rtl')

    fireEvent.change(screen.getAllByRole('combobox')[0]!, { target: { value: 'draft' } })
    await waitFor(() => {
      expect(api.listPrescriptions).toHaveBeenCalledWith({ page: 1, pageSize: 10, status: 'draft', sort: 'created' })
    })

    fireEvent.click(screen.getByRole('button', { name: 'الملف' }))
    expect(navigate).toHaveBeenCalledWith('record', { patient: patient.id, patientName: patient.fullName })
  })

  it('shows loading, empty, permission-denied and malformed responses', async () => {
    api.listPrescriptions.mockImplementationOnce(() => new Promise<never>(() => {}))
    const loading = render(<PrescriptionsPage />)
    expect(screen.getByText('جارٍ تحميل الوصفات...')).toBeTruthy()
    loading.unmount()

    api.listPrescriptions.mockReset()
    api.listPrescriptions.mockResolvedValue({ items: [], total: 0, page: 1, pageSize: 10 })
    const empty = render(<PrescriptionsPage />)
    expect(await screen.findByText('لا توجد وصفات مطابقة.')).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'توقيع' })).toBeNull()
    empty.unmount()

    api.listPrescriptions.mockReset()
    api.listPrescriptions.mockRejectedValue(
      new ApiError({ status: 403, code: 'FORBIDDEN', message: 'لا تملك صلاحية الوصفات.' }),
    )
    const denied = render(<PrescriptionsPage />)
    expect(await screen.findByText('لا تملك صلاحية الوصفات.')).toBeTruthy()
    denied.unmount()

    api.listPrescriptions.mockReset()
    api.listPrescriptions.mockResolvedValue({ items: 'invalid', total: 0 } as never)
    render(<PrescriptionsPage />)
    expect(await screen.findByText('استجابة غير صالحة من الخادم. يُرجى المحاولة لاحقاً.')).toBeTruthy()
  })

  it('hides signing and amendment without permissions', async () => {
    state.me = meWith(['tenant.patients.read', 'tenant.prescriptions.read'])
    render(<PrescriptionsPage />)
    await screen.findByText('مريض اختبار')
    expect(screen.queryByRole('button', { name: 'توقيع' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'تصحيح' })).toBeNull()
  })

  it('validates the reason and requires explicit confirmation before signing', async () => {
    render(<PrescriptionsPage />)
    await screen.findByText('مريض اختبار')
    fireEvent.click(screen.getByRole('button', { name: 'توقيع' }))

    const dialog = await screen.findByRole('dialog')
    fireEvent.change(screen.getByLabelText(/سبب التوقيع/), { target: { value: 'قصير' } })
    fireEvent.click(screen.getByRole('button', { name: 'متابعة' }))
    expect(screen.getAllByText(/سبب العملية مطلوب/).length).toBeGreaterThan(0)
    expect(api.signPrescription).not.toHaveBeenCalled()

    fireEvent.change(screen.getByLabelText(/سبب التوقيع/), { target: { value: 'مراجعة الصيدلي مكتملة' } })
    fireEvent.click(screen.getByRole('button', { name: 'متابعة' }))
    expect(await screen.findByRole('alertdialog')).toBeTruthy()
    expect(api.signPrescription).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: 'تأكيد التوقيع' }))
    await waitFor(() => {
      expect(api.signPrescription).toHaveBeenCalledWith(prescription.id, 'مراجعة الصيدلي مكتملة')
    })
    expect(dialog).toBeTruthy()
  })

  it('requires confirmation before amending/cancelling a prescription', async () => {
    api.listPrescriptions.mockResolvedValue({
      items: [{ ...prescription, status: 'active' }],
      total: 1,
      page: 1,
      pageSize: 10,
    })
    render(<PrescriptionsPage />)
    await screen.findByText('مريض اختبار')
    fireEvent.click(screen.getByRole('button', { name: 'تصحيح' }))
    fireEvent.change(screen.getByLabelText('السبب'), { target: { value: 'تصحيح وصفة سابقة' } })
    fireEvent.click(screen.getByRole('button', { name: 'متابعة' }))
    expect(screen.getByRole('alertdialog')).toBeTruthy()
    expect(api.amendPrescription).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: 'تأكيد التعديل' }))
    await waitFor(() => {
      expect(api.amendPrescription).toHaveBeenCalledWith(
        prescription.id,
        expect.objectContaining({ action: 'void', reason: 'تصحيح وصفة سابقة' }),
      )
    })
  })
})

describe('LabsPage (M-9)', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    api.listLabOrders.mockResolvedValue({ items: [labOrder], total: 1, page: 1, pageSize: 10 })
    api.listLabResults.mockResolvedValue({ items: [], total: 0, page: 1, pageSize: 50 })
    api.listPatients.mockResolvedValue({ items: [patient], total: 1, page: 1, pageSize: 100 })
    api.changeLabOrderStatus.mockResolvedValue({} as never)
    api.createLabResult.mockResolvedValue({} as never)
    api.verifyLabResult.mockResolvedValue({} as never)
    vi.mocked(clinicApi.getSettings).mockResolvedValue(settings)
    vi.mocked(clinicApi.listBranches).mockResolvedValue({ items: branches, total: 1 })
    state.me = meWith(fullPermissions)
  })

  it('wires real lab orders, filters, navigation and RTL basics', async () => {
    const navigate: Navigate = vi.fn()
    render(<LabsPage navigate={navigate} />)
    expect(await screen.findByText('مريض اختبار')).toBeTruthy()
    expect(screen.getByText('صورة دم كاملة')).toBeTruthy()
    expect(api.listLabOrders).toHaveBeenCalledWith({ page: 1, pageSize: 10, status: '', sort: 'created' })
    expect(screen.getByRole('main')).toHaveAttribute('dir', 'rtl')

    fireEvent.change(screen.getAllByRole('combobox')[0]!, { target: { value: 'ordered' } })
    await waitFor(() => {
      expect(api.listLabOrders).toHaveBeenCalledWith({ page: 1, pageSize: 10, status: 'ordered', sort: 'created' })
    })
    fireEvent.click(screen.getByRole('button', { name: 'الملف' }))
    expect(navigate).toHaveBeenCalledWith('record', { patient: patient.id, patientName: patient.fullName })
  })

  it('shows loading, empty, error and invalid API states', async () => {
    api.listLabOrders.mockImplementationOnce(() => new Promise<never>(() => {}))
    const loading = render(<LabsPage />)
    expect(screen.getByText('جارٍ تحميل الطلبات...')).toBeTruthy()
    loading.unmount()

    api.listLabOrders.mockReset()
    api.listLabOrders.mockResolvedValue({ items: [], total: 0, page: 1, pageSize: 10 })
    const empty = render(<LabsPage />)
    expect(await screen.findByText('لا توجد طلبات تحليل مطابقة.')).toBeTruthy()
    empty.unmount()

    api.listLabOrders.mockReset()
    api.listLabOrders.mockRejectedValue(
      new ApiError({ status: 403, code: 'FORBIDDEN', message: 'لا تملك صلاحية التحاليل.' }),
    )
    const denied = render(<LabsPage />)
    expect(await screen.findByText('لا تملك صلاحية التحاليل.')).toBeTruthy()
    denied.unmount()

    api.listLabOrders.mockReset()
    api.listLabOrders.mockResolvedValue({ items: 'invalid', total: 0 } as never)
    render(<LabsPage />)
    expect(await screen.findByText('استجابة غير صالحة من الخادم. يُرجى المحاولة لاحقاً.')).toBeTruthy()
  })

  it('hides status controls without permission and validates the reason', async () => {
    state.me = meWith(['tenant.patients.read', 'tenant.labs.read'])
    render(<LabsPage />)
    await screen.findByText('صورة دم كاملة')
    expect(screen.queryByRole('button', { name: 'تحديث الحالة' })).toBeNull()

    state.me = meWith(fullPermissions)
    api.listLabOrders.mockReset()
    api.listLabOrders.mockResolvedValue({ items: [labOrder], total: 1, page: 1, pageSize: 10 })
    const view = render(<LabsPage />)
    await view.findByRole('button', { name: 'تحديث الحالة' })
    fireEvent.click(screen.getByRole('button', { name: 'تحديث الحالة' }))
    const dialog = screen.getByRole('dialog')
    fireEvent.change(within(dialog).getByLabelText(/السبب/), { target: { value: 'قصير' } })
    fireEvent.click(within(dialog).getByRole('button', { name: 'تحديث' }))
    expect(screen.getAllByText(/سبب تغيير الحالة مطلوب/).length).toBeGreaterThan(0)
    expect(api.changeLabOrderStatus).not.toHaveBeenCalled()

    fireEvent.change(within(dialog).getByLabelText(/السبب/), { target: { value: 'تم تحديث حالة الطلب' } })
    fireEvent.click(within(dialog).getByRole('button', { name: 'تحديث' }))
    await waitFor(() => {
      expect(api.changeLabOrderStatus).toHaveBeenCalledWith(labOrder.id, 'in_progress', 'تم تحديث حالة الطلب')
    })
  })
})

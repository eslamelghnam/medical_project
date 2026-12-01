import { fireEvent, render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Me } from '../src/auth/types'
import { clinicApi } from '../src/lib/clinicApi'
import { AppShell } from '../src/components/layout/AppShell'
import { branches, meWith, settings } from './fixtures'

const state = vi.hoisted(() => ({ me: null as Me | null }))

vi.mock('../src/auth/useAuth', () => ({ useAuth: () => ({ me: state.me }) }))

vi.mock('../src/lib/clinicApi', () => ({
  clinicApi: { getSettings: vi.fn(), listBranches: vi.fn() },
}))

describe('clinic shell chrome (M-4)', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(clinicApi.getSettings).mockResolvedValue(settings)
    vi.mocked(clinicApi.listBranches).mockResolvedValue({ items: branches, total: 1 })
    state.me = meWith([])
  })

  it('renders only real server clinic identity and a real date', async () => {
    render(
      <AppShell active="reception" navigate={vi.fn()} onAction={vi.fn()}>
        <div>محتوى حقيقي</div>
      </AppShell>,
    )

    expect(await screen.findByText('عيادة الحقيقة')).toBeTruthy()
    expect(await screen.findByText('الفرع الحقيقي')).toBeTruthy()
    expect(await screen.findByText('REAL-1')).toBeTruthy()
    expect(screen.getByRole('main')).toHaveAttribute('dir', 'rtl')
    expect(screen.queryByText(/مستشفى النور التخصصي|مجمع النخبة الطبي|CL-001|#CL-402/)).toBeNull()
    expect(screen.queryByText('EN / ع')).toBeNull()
    expect(screen.queryByLabelText('التنبيهات')).toBeNull()
    expect(screen.queryByText('الخميس، 24 أكتوبر 2024')).toBeNull()
    expect(screen.getByText(new RegExp(String(new Date().getFullYear())))).toBeTruthy()
  })

  it('navigates the new-patient button to the real patients page', async () => {
    const navigate = vi.fn()
    render(
      <AppShell active="reception" navigate={navigate} onAction={vi.fn()}>
        <div>محتوى حقيقي</div>
      </AppShell>,
    )
    await screen.findByText('عيادة الحقيقة')
    fireEvent.click(screen.getByRole('button', { name: 'مريض جديد' }))
    expect(navigate).toHaveBeenCalledWith('patients')
  })

  it('only renders a clinic switcher when a real handler is supplied', async () => {
    const onSwitchClinic = vi.fn()
    const view = render(
      <AppShell active="reception" navigate={vi.fn()} onAction={vi.fn()} onSwitchClinic={onSwitchClinic}>
        <div>محتوى حقيقي</div>
      </AppShell>,
    )
    const switcher = await screen.findByRole('button', { name: /عيادة الحقيقة/ })
    fireEvent.click(switcher)
    expect(onSwitchClinic).toHaveBeenCalledOnce()
    view.unmount()

    render(
      <AppShell active="reception" navigate={vi.fn()} onAction={vi.fn()}>
        <div>محتوى حقيقي</div>
      </AppShell>,
    )
    await screen.findByText('عيادة الحقيقة')
    expect(screen.queryByRole('button', { name: /عيادة الحقيقة/ })).toBeNull()
  })

  it('hides identity controls when the server does not provide them', async () => {
    vi.mocked(clinicApi.getSettings).mockRejectedValueOnce(
      new Error('لا تملك صلاحية إعدادات العيادة.'),
    )
    render(
      <AppShell active="reception" navigate={vi.fn()} onAction={vi.fn()}>
        <div>محتوى حقيقي</div>
      </AppShell>,
    )
    expect(await screen.findByText('محتوى حقيقي')).toBeTruthy()
    expect(screen.queryByText('عيادة الحقيقة')).toBeNull()
    expect(screen.queryByText('REAL-1')).toBeNull()
  })
})

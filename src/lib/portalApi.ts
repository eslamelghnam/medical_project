import { apiRequest, resetCsrfCache } from './authApi'

export type PortalAccount = {
  patientId: string
  tenantId: string
  relationshipCode: string
}

export type PortalMe = {
  status: 'ok'
  user: { id: string }
  patients: PortalAccount[]
}

export type PortalSummary = {
  patient: {
    patientId: string
    fullName: string
    mrn: string
    registeredAt: string | null
  }
  relationshipCode: string
  signedVisitCount: number
}

export type PortalInstruction = {
  id: string
  noteType: string
  body: string
  signedAt: string | null
  visitAt: string | null
}

export type PortalPrescriptionItem = {
  medicationName: string
  strength: string | null
  dose: string
  routeCode: string
  frequencyCode: string
  durationDays: number | null
  instructions: string | null
}

export type PortalPrescription = {
  id: string
  status: 'active' | 'completed'
  prescribedAt: string | null
  signedAt: string | null
  notes: string | null
  items: PortalPrescriptionItem[]
}

export type PortalLab = {
  id: string
  testName: string
  testCode: string | null
  valueText: string
  unit: string | null
  referenceRange: string | null
  flagCode: 'normal' | 'abnormal' | 'critical'
  verifiedAt: string | null
}

export type PortalMessage = {
  id: string
  senderRole: string
  subject: string | null
  body: string
  sentAt: string | null
}

export type PortalBilling = {
  status: 'not_available'
  items: []
  message: string
}

export type SendPortalMessageInput = {
  subject?: string
  body: string
}

/**
 * The browser never supplies a patient id to choose an account: every request
 * uses an id returned by the server for the current portal session, and the
 * server re-authorises it before any tenant query runs.
 */
export const portalApi = {
  requestOtp(identifier: string) {
    return apiRequest<{ status: 'accepted'; message: string }>('/portal/auth/otp/request', {
      method: 'POST',
      body: { identifier: identifier.trim().toLowerCase() },
    })
  },

  async verifyOtp(identifier: string, code: string) {
    const outcome = await apiRequest<{ status: 'ok'; scope: 'patient_portal'; landing: 'portal' }>(
      '/portal/auth/otp/verify',
      { method: 'POST', body: { identifier: identifier.trim().toLowerCase(), code: code.trim() } },
    )
    resetCsrfCache()
    return outcome
  },

  getMe() {
    return apiRequest<PortalMe>('/portal/me')
  },

  logout() {
    return apiRequest<{ status: 'ok' }>('/auth/logout', { method: 'POST', body: {} })
  },

  summary(patientId: string) {
    return apiRequest<PortalSummary>(`/portal/patients/${encodeURIComponent(patientId)}/summary`)
  },

  instructions(patientId: string) {
    return apiRequest<{ items: PortalInstruction[] }>(
      `/portal/patients/${encodeURIComponent(patientId)}/instructions`,
    )
  },

  prescriptions(patientId: string) {
    return apiRequest<{ items: PortalPrescription[] }>(
      `/portal/patients/${encodeURIComponent(patientId)}/prescriptions`,
    )
  },

  labs(patientId: string) {
    return apiRequest<{ items: PortalLab[] }>(`/portal/patients/${encodeURIComponent(patientId)}/labs`)
  },

  messages(patientId: string) {
    return apiRequest<{ items: PortalMessage[] }>(
      `/portal/patients/${encodeURIComponent(patientId)}/messages`,
    )
  },

  sendMessage(patientId: string, input: SendPortalMessageInput) {
    return apiRequest<PortalMessage>(`/portal/patients/${encodeURIComponent(patientId)}/messages`, {
      method: 'POST',
      body: input,
    })
  },

  billing(patientId: string) {
    return apiRequest<PortalBilling>(`/portal/patients/${encodeURIComponent(patientId)}/billing`)
  },
}

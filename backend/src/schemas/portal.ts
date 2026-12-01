import { z } from 'zod'

const uuid = z.string().uuid()

export const portalPatientParamsSchema = z.strictObject({
  patientId: uuid,
})

export const portalMessageBodySchema = z.strictObject({
  subject: z.string().trim().max(200).optional(),
  body: z.string().trim().min(2).max(4000),
})

export type PortalPatientParams = z.infer<typeof portalPatientParamsSchema>
export type PortalMessageInput = z.infer<typeof portalMessageBodySchema>

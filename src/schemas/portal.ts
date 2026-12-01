import { z } from 'zod'

// Client-side only: the server validates and authorises every portal request.
export const portalOtpRequestSchema = z.object({
  identifier: z.string().trim().min(3, 'أدخل رقم الجوال أو البريد المسجل').max(254),
})

export const portalOtpVerifySchema = z.object({
  identifier: z.string().trim().min(3, 'أدخل رقم الجوال أو البريد المسجل').max(254),
  code: z.string().regex(/^\d{6}$/, 'أدخل رمزاً مكوّناً من 6 أرقام'),
})

export const portalMessageSchema = z.object({
  subject: z.string().trim().max(120, 'العنوان طويل جداً').optional().or(z.literal('')),
  body: z.string().trim().min(2, 'اكتب رسالة قبل الإرسال').max(2000, 'الرسالة طويلة جداً'),
})

export type PortalOtpRequestForm = z.infer<typeof portalOtpRequestSchema>
export type PortalOtpVerifyForm = z.infer<typeof portalOtpVerifySchema>
export type PortalMessageForm = z.infer<typeof portalMessageSchema>

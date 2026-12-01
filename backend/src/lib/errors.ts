import type { ZodError } from 'zod'

export type FieldError = {
  field: string
  message: string
}

export class AppError extends Error {
  readonly status: number
  readonly code: string
  readonly fieldErrors: FieldError[]
  readonly title: string

  constructor(options: {
    status: number
    code: string
    message: string
    title?: string
    fieldErrors?: FieldError[]
  }) {
    super(options.message)
    this.name = 'AppError'
    this.status = options.status
    this.code = options.code
    this.title = options.title ?? defaultTitle(options.status)
    this.fieldErrors = options.fieldErrors ?? []
  }
}

export type Problem = {
  type: string
  title: string
  status: number
  code: string
  message: string
  traceId: string
  fieldErrors: FieldError[]
}

function defaultTitle(status: number): string {
  if (status === 400) return 'Bad Request'
  if (status === 403) return 'Forbidden'
  if (status === 404) return 'Not Found'
  if (status === 409) return 'Conflict'
  if (status === 429) return 'Too Many Requests'
  if (status >= 500) return 'Internal Server Error'
  return 'Error'
}

export function zodFieldErrors(error: ZodError): FieldError[] {
  return error.issues.map((issue) => ({
    field: issue.path.join('.') || '(root)',
    message: issue.message,
  }))
}

export function toProblem(error: unknown, requestId: string): Problem {
  if (error instanceof AppError) {
    return {
      type: `https://errors.eyadatypro.com/${error.code.toLowerCase().replaceAll('_', '-')}`,
      title: error.title,
      status: error.status,
      code: error.code,
      message: error.message,
      traceId: requestId,
      fieldErrors: error.fieldErrors,
    }
  }

  return {
    type: 'https://errors.eyadatypro.com/internal-error',
    title: 'Internal Server Error',
    status: 500,
    code: 'INTERNAL_ERROR',
    message: 'حدث خطأ داخلي. يُرجى المحاولة لاحقاً.',
    traceId: requestId,
    fieldErrors: [],
  }
}

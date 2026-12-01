import { AppError } from '../lib/errors.js'
import {
  isProviderCode,
  type PaymentProviderAdapter,
  type ProviderCheckout,
  type ProviderCheckoutInput,
  type ProviderEvent,
  type ProviderPaymentStatus,
  type ProviderRefund,
  type ProviderRefundInput,
  type ProviderWebhookInput,
} from './provider.js'

export const PAYMENT_PROVIDER_NOT_CONFIGURED = 'PAYMENT_PROVIDER_NOT_CONFIGURED'
export const PAYMENT_PROVIDER_UNKNOWN = 'PAYMENT_PROVIDER_UNKNOWN'

function notConfigured(): AppError {
  return new AppError({
    status: 503,
    code: PAYMENT_PROVIDER_NOT_CONFIGURED,
    message: 'إدارة الدفع غير مفعّلة بعد؛ لا يمكن إتمام هذه العملية.',
  })
}

/**
 * Explicit stand-in until D-19 is decided. It never returns a neutral or
 * successful payment result; every operation fails closed.
 */
export const noneProviderAdapter: PaymentProviderAdapter = {
  code: 'none',
  mode: 'sandbox',
  async verifyWebhook(_input: ProviderWebhookInput): Promise<ProviderEvent | null> {
    throw notConfigured()
  },
  async createCheckout(_input: ProviderCheckoutInput): Promise<ProviderCheckout> {
    throw notConfigured()
  },
  async fetchPayment(_providerPaymentRef: string): Promise<ProviderPaymentStatus> {
    throw notConfigured()
  },
  async refund(_input: ProviderRefundInput): Promise<ProviderRefund> {
    throw notConfigured()
  },
}

export type ProviderAdapterFactory = (env: NodeJS.ProcessEnv) => PaymentProviderAdapter

/**
 * Holds adapter factories only. Secrets are read from the environment by a
 * factory after D-19; they are never stored in the registry, database, logs or
 * API responses.
 */
export class PaymentProviderRegistry {
  private readonly factories: ReadonlyMap<string, ProviderAdapterFactory>
  private readonly env: NodeJS.ProcessEnv

  constructor(env: NodeJS.ProcessEnv = process.env, factories: Record<string, ProviderAdapterFactory> = {}) {
    this.env = env
    this.factories = new Map(Object.entries(factories))
  }

  resolve(code: string): PaymentProviderAdapter {
    if (!isProviderCode(code)) {
      throw new AppError({ status: 400, code: PAYMENT_PROVIDER_UNKNOWN, message: 'مزوّد الدفع غير صالح.' })
    }
    if (code === 'none') return noneProviderAdapter
    const factory = this.factories.get(code)
    if (!factory) {
      throw new AppError({ status: 404, code: PAYMENT_PROVIDER_UNKNOWN, message: 'مزوّد الدفع غير متاح.' })
    }
    return factory(this.env)
  }

  /** The active provider for checkout/refund operations. D-19 keeps this as `none`. */
  configured(): PaymentProviderAdapter {
    return noneProviderAdapter
  }

  availableCodes(): string[] {
    return ['none', ...this.factories.keys()]
  }
}

export function createPaymentProviderRegistry(
  env: NodeJS.ProcessEnv = process.env,
  factories: Record<string, ProviderAdapterFactory> = {},
): PaymentProviderRegistry {
  return new PaymentProviderRegistry(env, factories)
}

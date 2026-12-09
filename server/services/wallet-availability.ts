import type { MiddlewareHandler } from 'hono'
import { ApiError } from '../lib/errors.js'
import { WALLET_BAAS_PAUSED } from './payment-availability.js'

/** Cancellation remains available; inbound webhooks are mounted separately. */
export const requireWalletAvailable: MiddlewareHandler = async (c, next) => {
  const cancellation = c.req.method === 'POST' && c.req.path.endsWith('/wallet/billing/cancel')
  if (WALLET_BAAS_PAUSED && !cancellation) {
    throw new ApiError(503, 'api_error', 'A Carteira está temporariamente indisponível.', { code: 'wallet_temporarily_unavailable' })
  }
  await next()
}

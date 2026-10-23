import { createHmac, timingSafeEqual } from 'node:crypto'

export function mtlsWebhookBase(provider: string, environment = 'production'): string | null {
  if (environment !== 'production' || !/^[a-z0-9_]+$/.test(provider)) return null
  const value = process.env[`WEBHOOK_MTLS_URL_${provider.toUpperCase()}`]
  if (!value) return null
  const url = new URL(value)
  if (url.protocol !== 'https:' || url.pathname !== '/' || url.search || url.hash || url.username || url.password)
    throw new Error(`WEBHOOK_MTLS_URL_${provider.toUpperCase()} must be an HTTPS origin`)
  return url.origin
}

export function webhookMode(provider: string, environment: string): 'push' | 'polling' {
  return provider === 'inter' && environment === 'production' && !(mtlsWebhookBase(provider, environment) && (process.env.WEBHOOK_INGRESS_SECRET?.length ?? 0) >= 32)
    ? 'polling' : 'push'
}

export function webhookIngressSignature(secret: string, timestamp: string, path: string, body: string): string {
  return createHmac('sha256', secret).update(`${timestamp}\n${path}\n${body}`).digest('hex')
}

export function verifyWebhookIngress(secret: string, timestamp: string | undefined, signature: string | undefined, path: string, body: string, now = Date.now()): boolean {
  if (!timestamp || !signature || !/^\d{13}$/.test(timestamp) || !/^[a-f0-9]{64}$/.test(signature)) return false
  if (Math.abs(now - Number(timestamp)) > 5 * 60_000) return false
  const expected = Buffer.from(webhookIngressSignature(secret, timestamp, path, body), 'hex')
  return timingSafeEqual(expected, Buffer.from(signature, 'hex'))
}

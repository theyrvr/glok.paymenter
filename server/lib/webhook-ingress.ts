import { createHmac, timingSafeEqual } from 'node:crypto'

export function mtlsWebhookBase(provider: string, environment = 'production'): string | null {
  if (!/^[a-z0-9_]+$/.test(provider)) return null
  if (provider === 'inter' && environment !== 'production') return null
  if (provider !== 'inter' && provider !== 'efi') return null
  const key = provider === 'efi' && environment === 'sandbox'
    ? 'WEBHOOK_MTLS_URL_EFI_SANDBOX'
    : `WEBHOOK_MTLS_URL_${provider.toUpperCase()}`
  const value = process.env[key]
  if (!value) return null
  const url = new URL(value)
  if (url.protocol !== 'https:' || url.pathname !== '/' || url.search || url.hash || url.username || url.password)
    throw new Error(`${key} must be an HTTPS origin`)
  return url.origin
}

export function webhookIngressSecret(provider: string, environment = 'production'): string | null {
  if (!/^[a-z0-9_]+$/.test(provider)) return null
  const scoped = provider === 'efi' && environment === 'sandbox'
    ? 'WEBHOOK_INGRESS_SECRET_EFI_SANDBOX'
    : `WEBHOOK_INGRESS_SECRET_${provider.toUpperCase()}`
  return process.env[scoped] || process.env.WEBHOOK_INGRESS_SECRET || null
}

export function webhookMode(provider: string, environment: string): 'push' | 'polling' {
  const requiresMtlIngress = provider === 'efi' || provider === 'inter' && environment === 'production'
  return requiresMtlIngress && !(mtlsWebhookBase(provider, environment) && (webhookIngressSecret(provider, environment)?.length ?? 0) >= 32)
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

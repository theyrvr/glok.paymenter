/**
 * The vault's own iframe posts here. Behind a TLS-terminating proxy the Node request URL is HTTP, so use an
 * explicitly configured public origin rather than trusting client-supplied forwarded-proto or forwarded-host headers.
 * With no override (direct HTTPS and local development), preserve the original same-origin check.
 */
export function allowedTokenOrigin(requestUrl: string, origin: string | undefined, publicOrigin?: string): boolean {
  if (!origin) return true
  try {
    const url = new URL(publicOrigin || requestUrl)
    if (!['http:', 'https:'].includes(url.protocol)) return false
    return origin === url.origin
  } catch { return false }
}

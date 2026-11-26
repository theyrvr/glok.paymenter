import { readFileSync } from 'node:fs'
import { isIP } from 'node:net'
import { checkServerIdentity, type PeerCertificate } from 'node:tls'

/** Verify both the server certificate and its hostname. Private CAs must be supplied explicitly. */
export function redisTlsOptions(url: string, caFile = process.env.REDIS_TLS_CA_FILE, caPem = process.env.REDIS_TLS_CA_PEM, expectedName = process.env.REDIS_TLS_SERVERNAME) {
  if (!/^rediss:\/\//i.test(url)) return undefined
  const parsed = new URL(url)
  // ioredis prioritizes URL query options over constructor options; never let ?tls= disable verification or TLS.
  if (parsed.searchParams.has('tls')) throw new Error('REDIS_URL must not override TLS through a query parameter')
  if (caFile && caPem) throw new Error('Set only one Redis CA source')
  const hostname = parsed.hostname.replace(/^\[|\]$/g, '')
  if (expectedName && !isIP(expectedName) && !/^[a-z0-9](?:[a-z0-9.-]{0,251}[a-z0-9])?$/i.test(expectedName))
    throw new Error('REDIS_TLS_SERVERNAME must be a hostname or IP address')
  const identity = expectedName || hostname
  const ca = caFile ? readFileSync(caFile) : caPem?.replace(/\\n/g, '\n')
  return {
    rejectUnauthorized: true,
    ...(!isIP(identity) ? { servername: identity } : {}),
    ...(expectedName ? { checkServerIdentity: (_name: string, cert: PeerCertificate) => checkServerIdentity(identity, cert) } : {}),
    ...(ca ? { ca } : {}),
  }
}

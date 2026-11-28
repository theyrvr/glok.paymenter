import { createHash, createHmac } from 'node:crypto'
import { env } from '../env.js'

/*
 * Public files (company logos) on Cloudflare R2, through its S3 API signed with SigV4. No SDK: two calls (put and
 * delete) don't justify one. Objects are public through R2_PUBLIC_URL (normally
 * api.sarah.rest/public/files), so only what passed
 * lib/image.ts is ever written, always with the content type we decided, never the one the browser sent.
 */

const hash = (data: string | Buffer) => createHash('sha256').update(data).digest('hex')
const hmac = (key: string | Buffer, data: string) => createHmac('sha256', key).update(data).digest()

export const storageReady = () => !!env.R2

async function send(method: 'GET' | 'PUT' | 'DELETE', key: string, body?: Buffer, headers: Record<string, string> = {}) {
  const r2 = env.R2
  if (!r2) throw new Error('R2 is not configured')
  const host = `${r2.accountId}.r2.cloudflarestorage.com`
  const path = `/${r2.bucket}/${key.split('/').map(encodeURIComponent).join('/')}`
  const now = new Date().toISOString().replace(/[-:]|\.\d{3}/g, '')
  const day = now.slice(0, 8)
  const all: Record<string, string> = { ...Object.fromEntries(Object.entries(headers).map(([k, v]) => [k.toLowerCase(), v])), host, 'x-amz-content-sha256': hash(body ?? ''), 'x-amz-date': now }
  const names = Object.keys(all).sort()
  const canonical = [method, path, '', ...names.map((n) => `${n}:${all[n].trim()}`), '', names.join(';'), all['x-amz-content-sha256']].join('\n')
  const scope = `${day}/auto/s3/aws4_request`
  const toSign = ['AWS4-HMAC-SHA256', now, scope, hash(canonical)].join('\n')
  const signingKey = hmac(hmac(hmac(hmac(`AWS4${r2.secretAccessKey}`, day), 'auto'), 's3'), 'aws4_request')
  const signature = createHmac('sha256', signingKey).update(toSign).digest('hex')
  const { host: _host, ...sent } = all
  const res = await fetch(`https://${host}${path}`, {
    method, body: body ? new Uint8Array(body) : undefined,
    headers: { ...sent, authorization: `AWS4-HMAC-SHA256 Credential=${r2.accessKeyId}/${scope}, SignedHeaders=${names.join(';')}, Signature=${signature}` },
    signal: AbortSignal.timeout(15000),
  })
  if (!res.ok && !(method !== 'PUT' && res.status === 404)) throw new Error(`R2 ${method} ${res.status}: ${(await res.text()).slice(0, 200)}`)
  return res
}

/**
 * Reads a file of the bucket through the S3 API. The public address sits behind Cloudflare, which answers 403 to
 * datacenter addresses (Vercel, GitHub runners); the signed API doesn't. Null when the file doesn't exist.
 */
export async function getFile(key: string) {
  const res = await send('GET', key)
  return res.status === 404 ? null : res
}

/** Writes a public, never-changing file: a new version always gets a new key, so it can be cached for a year */
export async function putPublic(key: string, body: Buffer, contentType: string) {
  await send('PUT', key, body, {
    'content-type': contentType,
    'cache-control': 'public, max-age=31536000, immutable',
    'content-disposition': 'inline',
  })
}

export async function deletePublic(key: string) {
  await send('DELETE', key)
}

export const publicUrl = (key: string | null | undefined) => (key && env.R2 ? `${env.R2.publicUrl}/${key}` : null)

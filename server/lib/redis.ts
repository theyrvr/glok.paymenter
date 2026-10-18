import { Redis } from 'ioredis'
import { env } from '../env.js'

let client: Redis | undefined

export function redis(): Redis {
  if (!client) {
    client = new Redis(env.REDIS_URL, {
      lazyConnect: false,
      maxRetriesPerRequest: 2,
      enableAutoPipelining: true,
      tls: env.REDIS_URL.startsWith('rediss://') ? { rejectUnauthorized: false } : undefined,
    })
    client.on('error', (e) => console.error('[redis]', e.message))
  }
  return client
}

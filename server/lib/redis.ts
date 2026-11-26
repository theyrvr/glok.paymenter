import { Redis } from 'ioredis'
import { env } from '../env.js'
import { redisTlsOptions } from './redis-tls.js'

let client: Redis | undefined

export function redis(): Redis {
  if (!client) {
    client = new Redis(env.REDIS_URL, {
      lazyConnect: false,
      maxRetriesPerRequest: 2,
      enableAutoPipelining: true,
      tls: redisTlsOptions(env.REDIS_URL),
    })
    client.on('error', (e) => console.error('[redis]', e.message))
  }
  return client
}

/** Release the process-local connection used by one-shot jobs before they exit. */
export function closeRedis() {
  const open = client
  client = undefined
  open?.disconnect()
}

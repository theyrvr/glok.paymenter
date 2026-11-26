import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { connect, createServer, type ConnectionOptions } from 'node:tls'
import { test } from 'node:test'
import { Redis } from 'ioredis'
import { closeRedis } from '../server/lib/redis.js'
import { redisTlsOptions } from '../server/lib/redis-tls.js'

test('one-shot processes can always release the optional Redis client', () => {
  assert.doesNotThrow(() => closeRedis())
})

test('Redis TLS checks the CA and hostname; private CAs can be configured explicitly', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'suypay-redis-tls-'))
  const key = join(dir, 'server.key'), cert = join(dir, 'server.crt')
  let server: ReturnType<typeof createServer> | undefined
  try {
    execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-keyout', key, '-out', cert, '-days', '1', '-subj', '/CN=localhost', '-addext', 'subjectAltName=DNS:localhost', '-addext', 'basicConstraints=critical,CA:FALSE'], { stdio: 'ignore' })
    server = createServer({ key: readFileSync(key), cert: readFileSync(cert) }, (socket) => {
      // This TLS-only test endpoint responds to a synthetic Redis PING; it never uses a real Redis service.
      socket.on('data', () => socket.write('+PONG\r\n'))
    })
    const port = await new Promise<number>((resolve) => server!.listen(0, '127.0.0.1', () => resolve((server!.address() as { port: number }).port)))
    const handshake = (options: ConnectionOptions) => new Promise<void>((resolve, reject) => {
      const socket = connect({ host: '127.0.0.1', port, ...options }, () => { socket.end(); resolve() })
      socket.once('error', reject)
    })
    assert.equal(redisTlsOptions('redis://localhost:6379', '', '', ''), undefined)
    assert.equal(redisTlsOptions('rediss://localhost:6379', '', '', '')?.rejectUnauthorized, true)
    assert.equal(redisTlsOptions('rediss://localhost:6379', '', '', '')?.servername, 'localhost')
    assert.throws(() => redisTlsOptions('rediss://localhost:6379?tls=', '', '', ''), /must not override TLS/)
    assert.throws(() => redisTlsOptions('rediss://localhost:6379', cert, 'another-ca', ''), /only one Redis CA/)
    assert.throws(() => redisTlsOptions('rediss://localhost:6379', cert, '', 'https://wrong.example'), /hostname or IP/)
    await assert.rejects(handshake({ ...redisTlsOptions('rediss://localhost:6379', '', '', ''), servername: 'localhost' }))
    await handshake({ ...redisTlsOptions('rediss://localhost:6379', cert, '', ''), servername: 'localhost' })
    await handshake({ ...redisTlsOptions('rediss://localhost:6379', '', readFileSync(cert, 'utf8').replace(/\n/g, '\\n'), ''), servername: 'localhost' })
    await assert.rejects(handshake({ ...redisTlsOptions('rediss://localhost:6379', cert, '', ''), servername: 'wrong.example' }))
    await assert.rejects(handshake({ ...redisTlsOptions('rediss://127.0.0.1:6379', cert, '', '') }))
    await handshake({ ...redisTlsOptions('rediss://127.0.0.1:6379', cert, '', 'localhost') })

    const url = `rediss://127.0.0.1:${port}`
    const ping = async (caFile: string, expectedName: string) => {
      const client = new Redis(url, {
        lazyConnect: true, retryStrategy: null, enableReadyCheck: false, disableClientInfo: true,
        tls: redisTlsOptions(url, caFile, '', expectedName),
      })
      let errorCode: string | undefined
      client.on('error', (error: NodeJS.ErrnoException) => { errorCode ??= error.code })
      try {
        await client.connect()
        return { pong: await client.ping() }
      } catch {
        return { errorCode }
      } finally {
        client.disconnect()
      }
    }
    assert.deepEqual(await ping('', 'localhost'), { errorCode: 'DEPTH_ZERO_SELF_SIGNED_CERT' })
    assert.deepEqual(await ping(cert, ''), { errorCode: 'ERR_TLS_CERT_ALTNAME_INVALID' })
    assert.deepEqual(await ping(cert, 'localhost'), { pong: 'PONG' })
  } finally {
    if (server) await new Promise<void>((resolve) => server!.close(() => resolve()))
    rmSync(dir, { recursive: true, force: true })
  }
})

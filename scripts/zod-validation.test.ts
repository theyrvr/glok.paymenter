import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { z } from 'zod'
import type { Context } from 'hono'
import { ApiError } from '../server/lib/errors.js'
import { body } from '../server/lib/validate.js'

const request = (raw: string) => ({ req: { text: async () => raw } }) as unknown as Context

test('Zod 4 keeps Portuguese API validation, strict object errors and string records', async () => {
  const schema = z.object({
    interval: z.enum(['monthly', 'annual']),
    credentials: z.record(z.string(), z.string()),
  }, 'Use apenas interval e credentials.').strict()

  await assert.rejects(
    body(request('{}'), schema),
    (error: unknown) => error instanceof ApiError && error.message === 'Preencha “interval”.' && error.extra.param === 'interval',
  )
  await assert.rejects(
    body(request('{"interval":"weekly","credentials":{}}'), schema),
    (error: unknown) => error instanceof ApiError && error.message === '“interval” precisa ser um destes: monthly, annual.',
  )
  await assert.rejects(
    body(request('{"interval":"monthly","credentials":{},"other":true}'), schema),
    (error: unknown) => error instanceof ApiError && error.message === 'Use apenas interval e credentials.',
  )

  assert.deepEqual(
    await body(request('{"interval":"annual","credentials":{"token":"abc"}}'), schema),
    { interval: 'annual', credentials: { token: 'abc' } },
  )

  const fingerprints = z.partialRecord(z.enum(['mercadopago', 'pagarme', 'pagbank']), z.string())
  assert.deepEqual(
    fingerprints.parse({ pagarme: 'device_123' }),
    { pagarme: 'device_123' },
  )
  const payments = readFileSync(new URL('../server/services/payments.ts', import.meta.url), 'utf8')
  const providers = readFileSync(new URL('../server/routes/providers.ts', import.meta.url), 'utf8')
  assert.match(payments, /z\.partialRecord\(z\.enum\(/)
  assert.match(providers, /const fees = z\.partialRecord\(method, fee\)/)
})

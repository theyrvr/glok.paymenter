import { createHash, timingSafeEqual } from 'node:crypto'
import { Hono } from 'hono'
import { z } from 'zod'
import { sql } from '../lib/db.js'
import { ApiError } from '../lib/errors.js'
import { sendPush } from '../lib/push.js'
import { redis } from '../lib/redis.js'
import { body } from '../lib/validate.js'
import { env } from '../env.js'
import { forgetAppLatest } from './public.js'

/*
 * CI tells the API that a new build of an app is out (.github/workflows/mobile.yml and desktop.yml, right after the
 * upload to R2). Android phones get a notification that opens the update prompt; the computer apps update by
 * themselves (electron-updater), so for them this only drops the kept copy of latest.json.
 *
 * The caller holds a token made only for this (GitHub secret APP_RELEASE_TOKEN). Only its SHA-256 is here, so the
 * repository never has anything that calls this route, and no Vercel variable is needed. To change it: a new random
 * token in the secret (`gh secret set APP_RELEASE_TOKEN`) and its SHA-256 below.
 */
const RELEASE_TOKEN_SHA256 = '425b855f20a033a32f4ffbe657d3575efb0a345d34b640cd909e9738462397ce'

export const releases = new Hono()

releases.post('/app-release', async (c) => {
  const given = (c.req.header('authorization') ?? '').replace(/^Bearer\s+/i, '')
  const got = createHash('sha256').update(given).digest()
  if (!given || !timingSafeEqual(got, Buffer.from(RELEASE_TOKEN_SHA256, 'hex'))) throw new ApiError(401, 'authentication', 'Token inválido.')
  const input = await body(c, z.object({
    platform: z.enum(['android', 'windows', 'linux']),
    version: z.string().regex(/^[\w.-]{1,40}$/),
    notes: z.string().trim().max(300).optional(),
  }).strict())
  forgetAppLatest(input.platform)
  if (input.platform !== 'android') return c.json({ notified: 0 })
  // the same version announced twice (a re-run of the workflow) rings the phones once
  const fresh = await redis().set(`app-release:${input.platform}:${input.version}`, '1', 'EX', 90 * 86400, 'NX')
  if (!fresh || !env.FCM) return c.json({ notified: 0, already: !fresh })

  const devices = await sql`select id, token from devices where platform = 'android'`
  const msg = {
    title: 'Nova versão do app',
    body: input.notes || `A versão ${input.version} da SuyPay chegou. Toque para atualizar.`,
    channel: 'updates' as const,
    tag: 'app-update',
    data: { kind: 'app.update', url: '/app', version: input.version },
  }
  let notified = 0
  const gone: string[] = []
  // a few at a time: FCM takes one request per device
  for (let i = 0; i < devices.length; i += 50) {
    const batch = devices.slice(i, i + 50)
    const results = await Promise.all(batch.map((d) => sendPush(d.token, msg)))
    results.forEach((r, j) => { if (r === 'sent') notified++; if (r === 'gone') gone.push(batch[j].id) })
  }
  if (gone.length) await sql`delete from devices where id in ${sql(gone)}`
  return c.json({ notified })
})

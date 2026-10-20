import { Hono } from 'hono'
import { z } from 'zod'
import { sessionOnly, type AppEnv } from '../auth.js'
import { sql } from '../lib/db.js'
import { notFound } from '../lib/errors.js'
import { id } from '../lib/ids.js'
import { body } from '../lib/validate.js'
import { PUSH_EVENTS } from '../services/notify.js'

/**
 * The phones and computers of the person signed in (the SuyPay apps): registered by the app itself after the person
 * allows notifications, and listed in the panel to choose what each one hears about. A person sees only their own.
 * A computer's "token" is a random secret its app keeps (desktop/main.cjs): it has no push service, it listens to
 * /me/devices/:id/stream instead.
 */
export const deviceRoutes = new Hono<AppEnv>()
deviceRoutes.use('/me/*', sessionOnly)

const prefsSchema = z.object({
  events: z.array(z.enum(PUSH_EVENTS)).max(PUSH_EVENTS.length),
  test: z.boolean(),
}).strict()

const serialize = (d: any) => ({
  id: d.id, object: 'device', platform: d.platform, name: d.name, prefs: d.prefs, muted_orgs: d.muted_orgs,
  last_seen_at: d.last_seen_at, created_at: d.created_at,
})

deviceRoutes.get('/me/devices', async (c) => {
  const rows = await sql`select * from devices where user_id = ${c.get('auth').userId!} order by last_seen_at desc`
  return c.json({ object: 'list', data: rows.map(serialize), events: PUSH_EVENTS })
})

// The same phone registering again (token refreshed, app reopened) updates its row; a token that belonged to
// someone else who signed out on that phone moves to whoever is signed in now.
deviceRoutes.post('/me/devices', async (c) => {
  const input = await body(c, z.object({
    token: z.string().trim().min(20).max(4096),
    platform: z.enum(['android', 'ios', 'desktop']),
    name: z.string().trim().max(80).optional(),
  }).strict())
  const [d] = await sql`
    insert into devices ${sql({ id: id('dev'), user_id: c.get('auth').userId!, token: input.token, platform: input.platform, name: input.name ?? null })}
    on conflict (token) do update set user_id = excluded.user_id, platform = excluded.platform, name = coalesce(excluded.name, devices.name), last_seen_at = now()
    returning *`
  return c.json(serialize(d), 201)
})

deviceRoutes.patch('/me/devices/:id', async (c) => {
  const input = await body(c, z.object({ prefs: prefsSchema.optional(), muted_orgs: z.array(z.string().max(40)).max(200).optional(), name: z.string().trim().max(80).optional() }).strict())
  const [d] = await sql`
    update devices set prefs = coalesce(${input.prefs ? sql.json(input.prefs) : null}, prefs),
      muted_orgs = coalesce(${input.muted_orgs ?? null}::text[], muted_orgs), name = coalesce(${input.name ?? null}, name)
    where id = ${c.req.param('id')} and user_id = ${c.get('auth').userId!} returning *`
  if (!d) throw notFound('Aparelho')
  return c.json(serialize(d))
})

deviceRoutes.delete('/me/devices/:id', async (c) => {
  const r = await sql`delete from devices where id = ${c.req.param('id')} and user_id = ${c.get('auth').userId!}`
  if (!r.count) throw notFound('Aparelho')
  return c.json({ deleted: true })
})

/** The computer app listens here for its notifications (services/live.ts); `last` = the last one it showed */
deviceRoutes.get('/me/devices/:id/stream', async (c) => {
  const [d] = await sql`update devices set last_seen_at = now() where id = ${c.req.param('id')} and user_id = ${c.get('auth').userId!} and platform = 'desktop' returning id`
  if (!d) throw notFound('Aparelho')
  const last = Number(c.req.header('last-event-id') ?? c.req.query('last') ?? 0)
  const { deviceStream } = await import('../services/live.js')
  return deviceStream(c, d.id, Number.isSafeInteger(last) && last > 0 ? last : 0)
})

/** A test notification to this one phone or computer, to check it arrives */
deviceRoutes.post('/me/devices/:id/test', async (c) => {
  const [d] = await sql`select * from devices where id = ${c.req.param('id')} and user_id = ${c.get('auth').userId!}`
  if (!d) throw notFound('Aparelho')
  const title = 'Notificações ligadas', text = 'É assim que as vendas aprovadas vão aparecer.'
  if (d.platform === 'desktop') {
    const { deliverToDevice } = await import('../services/live.js')
    const r = await deliverToDevice(d.id, { title, body: text, url: '/app/settings', tone: 'ok', org: '', mode: '', kind: 'test' })
    // queued = the app is closed (or the computer asleep): it shows when it opens, within the hour
    return c.json({ result: r === 'sent' ? 'sent' : 'offline' })
  }
  const { sendPush } = await import('../lib/push.js')
  const { env } = await import('../env.js')
  if (!env.FCM) return c.json({ error: { type: 'invalid_request', message: 'As notificações ainda não estão ligadas neste servidor (FCM).' } }, 400)
  const result = await sendPush(d.token, { title, body: text, channel: 'sales', data: { url: '/app', kind: 'test' } })
  if (result === 'gone') await sql`delete from devices where id = ${d.id}`
  return c.json({ result })
})

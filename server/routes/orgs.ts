import { Hono } from 'hono'
import { z } from 'zod'
import { requireRole, sessionOnly, type AppEnv } from '../auth.js'
import { sql } from '../lib/db.js'
import { ApiError, notFound } from '../lib/errors.js'
import { env } from '../env.js'
import { id, randomString, sha256 } from '../lib/ids.js'
import { body } from '../lib/validate.js'

export const orgs = new Hono<AppEnv>()

orgs.use('*', sessionOnly)

orgs.post('/', async (c) => {
  const { name } = await body(c, z.object({ name: z.string().min(2).max(80) }))
  const slug = `${name.toLowerCase().normalize('NFD').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40)}-${randomString(4).toLowerCase()}`
  const orgId = id('org')
  await sql.begin(async (tx) => {
    await tx`insert into organizations (id, name, slug) values (${orgId}, ${name}, ${slug})`
    await tx`insert into memberships (org_id, user_id, role) values (${orgId}, ${c.get('auth').userId!}, 'owner')`
  })
  return c.json({ id: orgId, name, slug, role: 'owner' }, 201)
})

orgs.get('/current', async (c) => {
  const [o] = await sql`select * from organizations where id = ${c.get('auth').orgId}`
  return c.json({ ...o, role: c.get('auth').role })
})

orgs.patch('/current', requireRole('admin'), async (c) => {
  const { name } = await body(c, z.object({ name: z.string().min(2).max(80) }))
  const [o] = await sql`update organizations set name = ${name} where id = ${c.get('auth').orgId} returning *`
  return c.json(o)
})

orgs.get('/current/members', async (c) => {
  const rows = await sql`
    select u.id, u.login, u.name, u.avatar_url, m.role, m.created_at from memberships m join users u on u.id = m.user_id
    where m.org_id = ${c.get('auth').orgId} order by m.created_at`
  return c.json({ data: rows })
})

// Invite links — the token is only shown once; we store its hash.
orgs.get('/current/invites', requireRole('admin'), async (c) => {
  const rows = await sql`
    select i.id, i.role, i.max_uses, i.uses, i.expires_at, i.created_at, u.login as created_by
    from invites i left join users u on u.id = i.created_by
    where i.org_id = ${c.get('auth').orgId} and i.revoked_at is null and i.expires_at > now()
      and (i.max_uses is null or i.uses < i.max_uses)
    order by i.created_at desc`
  return c.json({ data: rows })
})

orgs.post('/current/invites', requireRole('admin'), async (c) => {
  const input = await body(c, z.object({
    role: z.enum(['admin', 'member']).default('member'),
    expires_in_days: z.number().int().min(1).max(30).default(7),
    max_uses: z.number().int().min(1).max(100).nullable().default(null),
  }))
  const token = randomString(32)
  const row = {
    id: id('inv'), org_id: c.get('auth').orgId, token_hash: sha256(token), role: input.role, created_by: c.get('auth').userId!,
    max_uses: input.max_uses, expires_at: new Date(Date.now() + input.expires_in_days * 86400_000),
  }
  await sql`insert into invites ${sql(row)}`
  return c.json({ id: row.id, role: row.role, max_uses: row.max_uses, expires_at: row.expires_at, url: `${env.APP_URL}/convite/${token}` }, 201)
})

orgs.delete('/current/invites/:id', requireRole('admin'), async (c) => {
  const r = await sql`update invites set revoked_at = now() where id = ${c.req.param('id')} and org_id = ${c.get('auth').orgId} and revoked_at is null`
  if (!r.count) throw notFound('Convite')
  return c.json({ revoked: true })
})

orgs.delete('/current/members/:userId', requireRole('admin'), async (c) => {
  const userId = c.req.param('userId')
  const [m] = await sql`select role from memberships where org_id = ${c.get('auth').orgId} and user_id = ${userId}`
  if (!m) throw notFound('Membro')
  if (m.role === 'owner') throw new ApiError(403, 'permission', 'A dona da empresa não pode ser removida.')
  await sql`delete from memberships where org_id = ${c.get('auth').orgId} and user_id = ${userId}`
  return c.json({ deleted: true })
})

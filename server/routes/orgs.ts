import { Hono } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import { z } from 'zod'
import { forgetMembership, rateLimit, sessionOnly, type AppEnv, type Role } from '../auth.js'
import { sql } from '../lib/db.js'
import { ApiError, badRequest, notFound } from '../lib/errors.js'
import { env } from '../env.js'
import { id, randomString, sha256 } from '../lib/ids.js'
import { slugProblem, withUniqueSlug } from '../lib/slug.js'
import { body } from '../lib/validate.js'
import { cleanImage, ImageProblem } from '../lib/image.js'
import { deletePublic, publicUrl, putPublic, storageReady } from '../lib/storage.js'

export const orgs = new Hono<AppEnv>()

orgs.use('*', sessionOnly)

/** Roles someone can be given by invite or change; "owner" only moves by transfer */
const ASSIGNABLE = ['admin', 'developer', 'finance', 'member', 'viewer'] as const

orgs.post('/', async (c) => {
  const { name } = await body(c, z.object({ name: z.string().trim().min(2).max(80) }))
  const orgId = id('org')
  const slug = await withUniqueSlug(name, (slug) => sql.begin(async (tx) => {
    await tx`insert into organizations (id, name, slug) values (${orgId}, ${name}, ${slug})`
    await tx`insert into memberships (org_id, user_id, role) values (${orgId}, ${c.get('auth').userId!}, 'owner')`
    return slug
  }))
  return c.json({ id: orgId, name, slug, role: 'owner' }, 201)
})

orgs.get('/current', async (c) => {
  const [o] = await sql`select id, name, slug, logo_key, created_at from organizations where id = ${c.get('auth').orgId}`
  const { logo_key, ...rest } = o
  return c.json({ ...rest, logo_url: publicUrl(logo_key), role: c.get('auth').role })
})

/**
 * The company logo, shown in the panel and on its payment pages. The body is the image itself (PNG, JPEG or WebP,
 * up to 2 MB); lib/image.ts checks it by its bytes and strips its metadata. Each upload gets a new random key, so
 * the public file never changes under a cached URL, and the previous one is deleted.
 */
const LOGO_MAX = 2 * 1024 * 1024
orgs.put('/current/logo', bodyLimit({ maxSize: LOGO_MAX, onError: () => { throw badRequest('A imagem passa de 2 MB. Use uma menor.') } }), async (c) => {
  const orgId = c.get('auth').orgId!
  if (!storageReady()) throw new ApiError(503, 'api_error', 'O envio de imagens não está configurado agora. Tente mais tarde.')
  await rateLimit(`logo:${orgId}`, 10, 600)
  let image
  try { image = cleanImage(Buffer.from(await c.req.arrayBuffer())) }
  catch (e) { if (e instanceof ImageProblem) throw badRequest(e.message); throw e }
  // random only: the public URL says nothing about which company it belongs to
  const key = `logos/${randomString(32)}.${image.ext}`
  await putPublic(key, image.body, image.type)
  const [old] = await sql`select logo_key from organizations where id = ${orgId}`
  await sql`update organizations set logo_key = ${key} where id = ${orgId}`
  if (old?.logo_key) await deletePublic(old.logo_key).catch((e) => console.error('logo delete', e))
  return c.json({ logo_url: publicUrl(key) })
})

orgs.delete('/current/logo', async (c) => {
  const orgId = c.get('auth').orgId!
  const [old] = await sql`update organizations o set logo_key = null from (select logo_key from organizations where id = ${orgId}) prev
    where o.id = ${orgId} returning prev.logo_key`
  if (old?.logo_key) await deletePublic(old.logo_key).catch((e) => console.error('logo delete', e))
  return c.json({ logo_url: null })
})

orgs.patch('/current', async (c) => {
  const input = await body(c, z.object({ name: z.string().trim().min(2).max(80).optional(), slug: z.string().trim().toLowerCase().optional() }))
  if (input.slug !== undefined) {
    const problem = slugProblem(input.slug)
    if (problem) throw badRequest(problem, 'slug')
  }
  try {
    const [o] = await sql`update organizations set name = coalesce(${input.name ?? null}, name), slug = coalesce(${input.slug ?? null}, slug)
      where id = ${c.get('auth').orgId} returning id, name, slug, logo_key, created_at`
    const { logo_key, ...rest } = o
    return c.json({ ...rest, logo_url: publicUrl(logo_key) })
  } catch (e) {
    if ((e as { code?: string }).code === '23505') throw new ApiError(409, 'conflict', 'Outra empresa já usa esse endereço. Escolha outro.', { param: 'slug' })
    throw e
  }
})

orgs.get('/current/members', async (c) => {
  const rows = await sql`
    select u.id, u.login, u.name, u.avatar_url, m.role, m.created_at from memberships m join users u on u.id = m.user_id
    where m.org_id = ${c.get('auth').orgId} order by (m.role = 'owner') desc, m.created_at`
  return c.json({ data: rows })
})

/**
 * Change someone's role. Only the owner gives or takes "admin" (an admin can't promote a friend to admin, or demote
 * another admin), and "owner" moves only by transfer: the current owner becomes admin in the same step.
 */
orgs.patch('/current/members/:userId', async (c) => {
  const a = c.get('auth')
  const { role } = await body(c, z.object({ role: z.enum(['owner', ...ASSIGNABLE]) }))
  const userId = c.req.param('userId')
  if (userId === a.userId) throw badRequest('Você não muda o próprio cargo. Peça a quem é dona da empresa.')
  const [m] = await sql`select role from memberships where org_id = ${a.orgId} and user_id = ${userId}`
  if (!m) throw notFound('Membro')
  if (m.role === 'owner') throw new ApiError(403, 'permission', 'O cargo de dona só muda quando ela transfere a empresa.')
  if (a.role !== 'owner' && (role === 'admin' || m.role === 'admin' || role === 'owner')) {
    throw new ApiError(403, 'permission', 'Só a dona da empresa dá ou tira o cargo de admin.')
  }
  if (role === 'owner') {
    await sql.begin(async (tx) => {
      await tx`update memberships set role = 'owner' where org_id = ${a.orgId} and user_id = ${userId}`
      await tx`update memberships set role = 'admin' where org_id = ${a.orgId} and user_id = ${a.userId!}`
    })
    forgetMembership(userId); forgetMembership(a.userId!)
    return c.json({ id: userId, role: 'owner', transferred: true })
  }
  await sql`update memberships set role = ${role} where org_id = ${a.orgId} and user_id = ${userId}`
  forgetMembership(userId)
  return c.json({ id: userId, role })
})

orgs.delete('/current/members/:userId', async (c) => {
  const a = c.get('auth')
  const userId = c.req.param('userId')
  const [m] = await sql`select role from memberships where org_id = ${a.orgId} and user_id = ${userId}`
  if (!m) throw notFound('Membro')
  if (m.role === 'owner') throw new ApiError(403, 'permission', 'A dona da empresa não pode ser removida.')
  if (m.role === 'admin' && a.role !== 'owner') throw new ApiError(403, 'permission', 'Só a dona da empresa remove um admin.')
  await sql`delete from memberships where org_id = ${a.orgId} and user_id = ${userId}`
  forgetMembership(userId)
  return c.json({ deleted: true })
})

/** Anyone but the owner can leave; the owner transfers the company first */
orgs.post('/current/leave', async (c) => {
  const a = c.get('auth')
  if (a.role === 'owner') throw badRequest('Transfira a empresa para outra pessoa antes de sair.')
  await sql`delete from memberships where org_id = ${a.orgId} and user_id = ${a.userId!}`
  forgetMembership(a.userId!)
  return c.json({ left: true })
})

// Invite links — the token is only shown once; we store its hash.
orgs.get('/current/invites', async (c) => {
  const rows = await sql`
    select i.id, i.role, i.max_uses, i.uses, i.expires_at, i.created_at, u.login as created_by
    from invites i left join users u on u.id = i.created_by
    where i.org_id = ${c.get('auth').orgId} and i.revoked_at is null and i.expires_at > now()
      and (i.max_uses is null or i.uses < i.max_uses)
    order by i.created_at desc`
  return c.json({ data: rows })
})

orgs.post('/current/invites', async (c) => {
  const a = c.get('auth')
  const input = await body(c, z.object({
    role: z.enum(ASSIGNABLE).default('member'),
    expires_in_days: z.number().int().min(1).max(30).default(7),
    max_uses: z.number().int().min(1).max(100).nullable().default(null),
  }))
  if (input.role === 'admin' && a.role !== 'owner') throw new ApiError(403, 'permission', 'Só a dona da empresa convida admins.')
  const token = randomString(32)
  const row = {
    id: id('inv'), org_id: a.orgId, token_hash: sha256(token), role: input.role as Role, created_by: a.userId!,
    max_uses: input.max_uses, expires_at: new Date(Date.now() + input.expires_in_days * 86400_000),
  }
  await sql`insert into invites ${sql(row)}`
  return c.json({ id: row.id, role: row.role, max_uses: row.max_uses, expires_at: row.expires_at, url: env.panelUrl(`/convite/${token}`) }, 201)
})

orgs.delete('/current/invites/:id', async (c) => {
  const r = await sql`update invites set revoked_at = now() where id = ${c.req.param('id')} and org_id = ${c.get('auth').orgId} and revoked_at is null`
  if (!r.count) throw notFound('Convite')
  return c.json({ revoked: true })
})

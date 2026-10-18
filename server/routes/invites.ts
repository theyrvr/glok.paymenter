import { Hono } from 'hono'
import { sessionUser } from '../auth.js'
import { sql } from '../lib/db.js'
import { ApiError } from '../lib/errors.js'
import { sha256 } from '../lib/ids.js'

/** Public: preview an invite; authenticated (cookie): accept it. */
export const invites = new Hono()

async function findInvite(token: string) {
  const [inv] = await sql`
    select i.*, o.name as org_name, u.login as inviter_login, u.name as inviter_name, u.avatar_url as inviter_avatar
    from invites i join organizations o on o.id = i.org_id left join users u on u.id = i.created_by
    where i.token_hash = ${sha256(token)}`
  if (!inv) throw new ApiError(404, 'not_found', 'Este convite não existe.')
  if (inv.revoked_at) throw new ApiError(410 as any, 'not_found', 'Este convite foi cancelado.')
  if (new Date(inv.expires_at) < new Date()) throw new ApiError(410 as any, 'not_found', 'Este convite expirou.')
  if (inv.max_uses != null && inv.uses >= inv.max_uses) throw new ApiError(410 as any, 'not_found', 'Este convite já foi usado.')
  return inv
}

invites.get('/:token', async (c) => {
  const inv = await findInvite(c.req.param('token'))
  return c.json({
    organization: { name: inv.org_name },
    role: inv.role,
    invited_by: inv.inviter_login ? { login: inv.inviter_login, name: inv.inviter_name, avatar_url: inv.inviter_avatar } : null,
    expires_at: inv.expires_at,
  })
})

invites.post('/:token/accept', async (c) => {
  const userId = await sessionUser(c)
  if (!userId) throw new ApiError(401, 'authentication', 'Entre com o GitHub para aceitar o convite.')
  const inv = await findInvite(c.req.param('token'))
  const [existing] = await sql`select role from memberships where org_id = ${inv.org_id} and user_id = ${userId}`
  if (!existing) {
    await sql.begin(async (tx) => {
      await tx`insert into memberships (org_id, user_id, role) values (${inv.org_id}, ${userId}, ${inv.role})`
      await tx`update invites set uses = uses + 1 where id = ${inv.id}`
    })
  }
  return c.json({ organization: { id: inv.org_id, name: inv.org_name }, role: existing?.role ?? inv.role, already_member: !!existing })
})

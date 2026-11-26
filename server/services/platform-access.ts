import { env } from '../env.js'
import { ApiError, notFound } from '../lib/errors.js'
import { id, randomString, sha256 } from '../lib/ids.js'
import { sql } from '../lib/db.js'
import { revokePlatformAdminSessions, type PlatformRole } from '../admin-auth.js'
import { auditPlatform } from './platform-audit.js'

export type AssignablePlatformRole = Exclude<PlatformRole, 'owner'>

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
const normalizeEmail = (value: string) => {
  const email = value.trim().toLowerCase()
  if (!EMAIL.test(email)) throw new ApiError(400, 'invalid_request', 'Informe um e-mail válido.', { param: 'email' })
  return email
}

export async function listPlatformAccess() {
  const [admins, invites] = await Promise.all([
    sql`
      select pa.user_id, pa.role, pa.created_at, u.login, u.name, u.email, u.avatar_url
      from platform_admins pa join users u on u.id = pa.user_id
      where pa.revoked_at is null
      order by case pa.role when 'owner' then 0 when 'operator' then 1 else 2 end, pa.created_at`,
    sql`
      select i.id, i.email, i.role, i.expires_at, i.created_at, u.login as created_by
      from platform_admin_invites i left join users u on u.id = i.created_by
      where i.revoked_at is null and i.accepted_at is null and i.expires_at > now()
      order by i.created_at desc`,
  ])
  return { admins, invites }
}

export async function createPlatformInvite(input: {
  email: string
  role: AssignablePlatformRole
  expiresInDays: number
  actorUserId: string
}) {
  const email = normalizeEmail(input.email)
  const token = randomString(40)
  const row = {
    id: id('painv'),
    email,
    role: input.role,
    token_hash: sha256(token),
    created_by: input.actorUserId,
    expires_at: new Date(Date.now() + input.expiresInDays * 86400_000),
  }
  await sql.begin(async (tx) => {
    // There is deliberately one live bearer link per e-mail. Serializing this
    // replacement prevents two concurrent clicks from leaving two secrets
    // usable for the same recipient.
    await tx`select pg_advisory_xact_lock(hashtext(${`suypay_platform_admin_invite:${email}`}))`
    const [alreadyActive] = await tx`
      select pa.user_id
      from platform_admins pa join users u on u.id = pa.user_id
      where lower(coalesce(u.email, '')) = ${email} and pa.revoked_at is null
      limit 1`
    if (alreadyActive) throw new ApiError(409, 'conflict', 'Essa pessoa já tem acesso ao painel.')
    // Re-sending an invitation replaces its old secret. Leaving both valid
    // would make a copied, forgotten link an active credential.
    await tx`
      update platform_admin_invites
      set revoked_at = now()
      where email = ${email} and revoked_at is null and accepted_at is null`
    // An acceptance can have completed while the update waited on the invite
    // row. Re-check before minting a replacement link for an active person.
    const [becameActive] = await tx`
      select pa.user_id
      from platform_admins pa join users u on u.id = pa.user_id
      where lower(coalesce(u.email, '')) = ${email} and pa.revoked_at is null
      limit 1`
    if (becameActive) throw new ApiError(409, 'conflict', 'Essa pessoa já tem acesso ao painel.')
    await tx`insert into platform_admin_invites ${tx(row)}`
    await auditPlatform(tx, {
      action: 'platform_access.invited',
      actorUserId: input.actorUserId,
      targetType: 'platform_admin_invite',
      targetId: row.id,
      detail: { role: row.role, expires_at: row.expires_at.toISOString() },
    })
  })
  // The secret is intentionally returned only at creation; the database has
  // only a hash and the administrator chooses a secure channel to share it.
  return { id: row.id, email, role: row.role, expires_at: row.expires_at, url: env.adminUrl(`/access/${token}`) }
}

export async function revokePlatformInvite(idValue: string, actorUserId: string) {
  await sql.begin(async (tx) => {
    const [invite] = await tx`
      update platform_admin_invites
      set revoked_at = now()
      where id = ${idValue} and revoked_at is null and accepted_at is null
      returning id`
    if (!invite) throw notFound('Convite')
    await auditPlatform(tx, {
      action: 'platform_access.invite_revoked',
      actorUserId,
      targetType: 'platform_admin_invite',
      targetId: idValue,
    })
  })
  return { revoked: true }
}

export async function revokePlatformAccess(userId: string, actorUserId: string) {
  if (userId === actorUserId) throw new ApiError(400, 'invalid_request', 'Use outra pessoa com papel de dona antes de remover o seu próprio acesso.')
  await sql.begin(async (tx) => {
    const [member] = await tx`select role from platform_admins where user_id = ${userId} and revoked_at is null for update`
    if (!member) throw notFound('Acesso')
    if (member.role === 'owner') throw new ApiError(403, 'permission', 'A dona inicial não pode ser removida por este painel.')
    await tx`update platform_admins set revoked_at = now() where user_id = ${userId}`
    await auditPlatform(tx, {
      action: 'platform_access.revoked',
      actorUserId,
      targetType: 'platform_admin',
      targetId: userId,
      detail: { role: member.role },
    })
  })
  // Authorization also checks `revoked_at` on every request. Removing the
  // short-lived sessions makes the revocation visible immediately in open tabs.
  await revokePlatformAdminSessions(userId).catch((error) => console.error('[platform-admin] session revocation', error))
  return { revoked: true }
}

export async function acceptPlatformInvite(input: { token: string; user: { id: string; email: string | null; email_verified: boolean } }) {
  const email = input.user.email?.trim().toLowerCase()
  if (!input.user.email_verified || !email || !EMAIL.test(email)) {
    throw new ApiError(403, 'permission', 'O GitHub desta conta não disponibilizou um e-mail verificado para confirmar o acesso.')
  }
  const tokenHash = sha256(input.token)
  return sql.begin(async (tx) => {
    const [invite] = await tx`
      select * from platform_admin_invites
      where token_hash = ${tokenHash} and revoked_at is null and accepted_at is null and expires_at > now()
      for update`
    if (!invite) throw new ApiError(404, 'not_found', 'Este acesso não existe mais ou venceu.')
    if (invite.email !== email) {
      throw new ApiError(403, 'permission', 'Este acesso foi criado para outro e-mail do GitHub.')
    }
    const [active] = await tx`select role from platform_admins where user_id = ${input.user.id} and revoked_at is null for update`
    if (active?.role === 'owner') throw new ApiError(409, 'conflict', 'Esta conta já é a dona do painel.')
    await tx`
      insert into platform_admins (user_id, role, granted_by)
      values (${input.user.id}, ${invite.role}, ${invite.created_by})
      on conflict (user_id) do update
      set role = excluded.role, granted_by = excluded.granted_by, revoked_at = null`
    await tx`
      update platform_admin_invites
      set accepted_by = ${input.user.id}, accepted_at = now()
      where id = ${invite.id}`
    await auditPlatform(tx, {
      action: 'platform_access.accepted',
      actorUserId: input.user.id,
      targetType: 'platform_admin_invite',
      targetId: invite.id,
      detail: { role: invite.role },
    })
    return { role: invite.role as AssignablePlatformRole }
  })
}

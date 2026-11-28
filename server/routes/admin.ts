import { Hono } from 'hono'
import { z } from 'zod'
import {
  assertPlatformAdminHost,
  beginPlatformAdminLogin,
  clearPlatformAdminSession,
  completePlatformAdminLogin,
  platformAdminSession,
  requirePlatformAdmin,
  requirePlatformIdentity,
  requirePlatformRole,
  type PlatformAdminEnv,
} from '../admin-auth.js'
import { env } from '../env.js'
import { sql } from '../lib/db.js'
import { ApiError } from '../lib/errors.js'
import { pageOf } from '../lib/page.js'
import { body } from '../lib/validate.js'
import {
  fiscalGatewayCapabilities,
  listPlatformBillingDisputes,
  listPlatformBillingPayments,
  listPlatformFiscalInvoices,
  platformFinanceOverview,
  platformFinanceSettings,
  platformOperationalCsv,
  updatePlatformFinanceSettings,
} from '../services/platform-finance.js'
import {
  acceptPlatformInvite,
  createPlatformInvite,
  listPlatformAccess,
  revokePlatformAccess,
  revokePlatformInvite,
} from '../services/platform-access.js'
import { auditPlatform } from '../services/platform-audit.js'
import {
  adminWalletDetail,
  listAdminWallets,
  reinstateWalletAfterReview,
  suspendWalletForReview,
  syncWalletById,
} from '../services/wallets.js'

export const admin = new Hono<PlatformAdminEnv>()

const safePath = (value: string | undefined) => value && /^\/(?![\/\\])[^\s]*$/.test(value) ? value : '/'
const nullableText = (max: number) => z.string().trim().max(max).transform((value) => value || null).nullable().optional()

const settingsSchema = z.object({
  asaas_fee_bps: z.number().int().min(0).max(10_000).optional(),
  tax_reserve_bps: z.number().int().min(0).max(10_000).nullable().optional(),
  fiscal_enabled: z.boolean().optional(),
  legal_name: nullableText(160),
  legal_document: nullableText(32),
  municipal_service_id: nullableText(160),
  municipal_service_code: nullableText(80),
  municipal_service_name: nullableText(240),
  fiscal_description: nullableText(2_000),
}).strict().refine((value) => Object.keys(value).length > 0, 'Informe ao menos um campo para alterar.')

const inviteSchema = z.object({
  email: z.string().trim().email().max(254),
  role: z.enum(['operator', 'viewer']),
  expires_in_days: z.number().int().min(1).max(30).default(7),
}).strict()

const rangeSchema = z.object({
  from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
}).strict()

const walletSuspendSchema = z.object({
  reason: z.string().trim().min(5).max(300),
}).strict()

function dateStart(value: string) {
  const date = new Date(`${value}T00:00:00.000Z`)
  // Date parses 2026-02-31 by overflowing it into March. Reports must reject
  // that typo instead of exporting an adjacent period.
  if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== value) {
    throw new ApiError(400, 'invalid_request', 'A data informada não é válida.')
  }
  return date
}

admin.use('*', async (c, next) => {
  assertPlatformAdminHost(c)
  c.header('Cache-Control', 'no-store, max-age=0')
  c.header('Pragma', 'no-cache')
  c.header('Referrer-Policy', 'no-referrer')
  c.header('X-Frame-Options', 'DENY')
  c.header('Content-Security-Policy', "frame-ancestors 'none'")
  await next()
})

/**
 * This begins on the host-only admin surface, then uses the standard GitHub
 * callback only as an identity bridge. The callback returns a one-time code,
 * not the shared dashboard session.
 */
admin.get('/auth/login', async (c) => c.redirect(await beginPlatformAdminLogin(c, safePath(c.req.query('return')))))

admin.get('/auth/callback', async (c) => {
  const done = await completePlatformAdminLogin(c, c.req.query('code'), c.req.query('state'))
  if (!done) return c.redirect(env.adminUrl('/login?error=admin_login'))
  return c.redirect(env.adminUrl(done.returnPath))
})

admin.get('/auth/identity', async (c) => {
  const current = await platformAdminSession(c)
  if (!current) return c.json({ authenticated: false })
  const [grant] = await sql`
    select role from platform_admins
    where user_id = ${current.user.id} and revoked_at is null
    limit 1`
  const pending = !grant && current.user.email_verified && current.user.email
    ? !!(await sql`select 1 from platform_admin_invites where email = ${current.user.email.toLowerCase()} and revoked_at is null and accepted_at is null and expires_at > now() limit 1`)[0]
    : false
  return c.json({
    authenticated: true,
    user: { login: current.user.login, name: current.user.name, email: current.user.email },
    role: grant?.role ?? null,
    pending_invite: pending,
    csrf_token: current.session.csrf,
  })
})

admin.post('/auth/logout', async (c) => {
  await requirePlatformIdentity(c)
  await clearPlatformAdminSession(c)
  return c.json({ ok: true })
})

admin.post('/access/:token/accept', async (c) => {
  const current = await requirePlatformIdentity(c)
  const token = c.req.param('token')
  if (!/^[A-Za-z0-9]{40}$/.test(token)) throw new ApiError(404, 'not_found', 'Este acesso não existe mais ou venceu.')
  return c.json(await acceptPlatformInvite({ token, user: current.user }))
})

admin.get('/overview', requirePlatformAdmin, async (c) => {
  const days = c.req.query('days')
  if (days !== undefined && (!/^\d{1,3}$/.test(days) || Number(days) < 1 || Number(days) > 366)) {
    throw new ApiError(400, 'invalid_request', '“days” vai de 1 a 366.', { param: 'days' })
  }
  return c.json(await platformFinanceOverview(days ? Number(days) : 30))
})

admin.get('/billing/payments', requirePlatformAdmin, async (c) => c.json(await listPlatformBillingPayments(c.req.query())))
admin.get('/billing/disputes', requirePlatformAdmin, async (c) => c.json(await listPlatformBillingDisputes(c.req.query())))

// BaaS operations stay on the host-only platform surface. These responses
// intentionally omit decrypted KYC snapshots, wallet keys and raw webhooks.
admin.get('/wallets', requirePlatformAdmin, async (c) => {
  const limit = c.req.query('limit')
  if (limit !== undefined && (!/^\d{1,3}$/.test(limit) || Number(limit) < 1 || Number(limit) > 100)) {
    throw new ApiError(400, 'invalid_request', '“limit” vai de 1 a 100.', { param: 'limit' })
  }
  return c.json({ data: await listAdminWallets({
    status: c.req.query('status'),
    q: c.req.query('q'),
    limit: limit ? Number(limit) : 50,
  }) })
})

admin.get('/wallets/:id', requirePlatformAdmin, async (c) => c.json(await adminWalletDetail(c.req.param('id'))))

admin.post('/wallets/:id/sync', requirePlatformAdmin, async (c) => {
  const actor = requirePlatformRole(c, 'owner', 'operator')
  return c.json(await syncWalletById(c.req.param('id'), `platform:${actor.userId}`))
})

admin.post('/wallets/:id/suspend', requirePlatformAdmin, async (c) => {
  const actor = requirePlatformRole(c, 'owner', 'operator')
  const wallet = await suspendWalletForReview(c.req.param('id'), (await body(c, walletSuspendSchema)).reason, actor.userId)
  await sql.begin((tx) => auditPlatform(tx, {
    action: 'wallet.operator_suspended',
    actorUserId: actor.userId,
    targetType: 'wallet',
    targetId: wallet.id,
    detail: { status: wallet.status },
  }))
  return c.json({ id: wallet.id, status: wallet.status })
})

admin.post('/wallets/:id/reinstate', requirePlatformAdmin, async (c) => {
  const actor = requirePlatformRole(c, 'owner')
  const wallet = await reinstateWalletAfterReview(c.req.param('id'), actor.userId)
  await sql.begin((tx) => auditPlatform(tx, {
    action: 'wallet.operator_reinstated',
    actorUserId: actor.userId,
    targetType: 'wallet',
    targetId: wallet.id,
    detail: { status: wallet.status },
  }))
  return c.json(wallet)
})

admin.get('/fiscal/invoices', requirePlatformAdmin, async (c) => {
  requirePlatformRole(c, 'owner', 'operator')
  return c.json(await listPlatformFiscalInvoices(c.req.query()))
})

admin.get('/fiscal/capabilities', requirePlatformAdmin, async (c) => c.json(fiscalGatewayCapabilities()))

admin.get('/settings', requirePlatformAdmin, async (c) => {
  requirePlatformRole(c, 'owner', 'operator')
  return c.json(await platformFinanceSettings())
})

admin.patch('/settings', requirePlatformAdmin, async (c) => {
  const actor = requirePlatformRole(c, 'owner')
  return c.json(await updatePlatformFinanceSettings(await body(c, settingsSchema), actor.userId))
})

admin.get('/access', requirePlatformAdmin, async (c) => {
  requirePlatformRole(c, 'owner')
  return c.json(await listPlatformAccess())
})

admin.post('/access/invites', requirePlatformAdmin, async (c) => {
  const actor = requirePlatformRole(c, 'owner')
  const input = await body(c, inviteSchema)
  return c.json(await createPlatformInvite({
    email: input.email,
    role: input.role,
    expiresInDays: input.expires_in_days,
    actorUserId: actor.userId,
  }), 201)
})

admin.delete('/access/invites/:id', requirePlatformAdmin, async (c) => {
  const actor = requirePlatformRole(c, 'owner')
  return c.json(await revokePlatformInvite(c.req.param('id'), actor.userId))
})

admin.delete('/access/:userId', requirePlatformAdmin, async (c) => {
  const actor = requirePlatformRole(c, 'owner')
  return c.json(await revokePlatformAccess(c.req.param('userId'), actor.userId))
})

/**
 * The export is intentionally labelled operational. It is a traceable input
 * for an accountant, not a declaration, PGDAS-D file, DAS calculation, or
 * substitute for a document authorized by an issuer.
 */
admin.post('/reports/operational-export', requirePlatformAdmin, async (c) => {
  const actor = requirePlatformRole(c, 'owner', 'operator')
  const input = await body(c, rangeSchema)
  const from = dateStart(input.from)
  const to = dateStart(input.to)
  if (to <= from || to.getTime() - from.getTime() > 367 * 86400_000) {
    throw new ApiError(400, 'invalid_request', 'Escolha um período de até 366 dias, com fim posterior ao início.')
  }
  const csv = await platformOperationalCsv(from, to)
  await sql.begin((tx) => auditPlatform(tx, {
    action: 'platform_finance.operational_exported',
    actorUserId: actor.userId,
    targetType: 'platform_operational_report',
    targetId: `${input.from}:${input.to}`,
    detail: { from: input.from, to: input.to },
  }))
  c.header('Content-Type', 'text/csv; charset=utf-8')
  c.header('Content-Disposition', `attachment; filename="suypay-operacional-${input.from}-${input.to}.csv"`)
  c.header('X-Content-Type-Options', 'nosniff')
  return c.body(`\uFEFF${csv}`)
})

admin.get('/audit', requirePlatformAdmin, async (c) => {
  requirePlatformRole(c, 'owner')
  const pg = pageOf(c.req.query(), { def: 40 })
  const rows = await sql`
    select a.id, a.action, a.target_type, a.target_id, a.detail, a.created_at,
      u.login as actor_login, u.name as actor_name
    from platform_audit_log a
    left join users u on u.id = a.actor_user_id
    where true
      ${pg.after ? sql`and (a.created_at, a.id) < (select created_at, id from platform_audit_log where id = ${pg.after})` : sql``}
    order by a.created_at desc, a.id desc
    limit ${pg.limit + 1} offset ${pg.offset}`
  const data = rows.slice(0, pg.limit)
  return c.json({
    object: 'list',
    data,
    has_more: rows.length > pg.limit,
    page: pg.after ? null : pg.page,
    limit: pg.limit,
    next_page: rows.length > pg.limit && !pg.after ? pg.page + 1 : null,
  })
})

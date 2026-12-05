import { ROLE_PERMS, type Role } from '../auth.js'
import { env } from '../env.js'
import { sql } from '../lib/db.js'
import { sendPush, type PushChannel, type PushMessage } from '../lib/push.js'
import { deliverToDevice } from './live.js'

/*
 * Notifications: the same words on the phone (FCM), on the computer app (its own stream, services/live.ts) and in the open panel (a toast from the live stream). Each kind is
 * a choice the person makes per phone; the panel shows every kind of the company and mode on screen.
 * Never blocks the event: a slow FCM only delays the push.
 */

/** What a phone can be told about: the event types it listens to, plus "risk.blocked" (a charge Proteção stopped) */
export const PUSH_EVENTS = [
  'payment.succeeded', 'payment.refunded', 'risk.blocked',
  'dispute.created', 'dispute.closed',
  'payout.paid', 'payout.failed',
  'subscription.activated', 'subscription.past_due', 'subscription.canceled',
] as const
export type PushEvent = (typeof PUSH_EVENTS)[number]

/** The choice an event falls under, or null when it is never a notification */
export function kindOf(type: string, d: any): PushEvent | null {
  // an OAuth app's fee sent by Pix after each sale (services/appfees.ts) is not a saque someone asked for
  if (type.startsWith('payout.') && d?.metadata?.app_fee_for) return null
  if (type === 'payment.partially_refunded') return 'payment.refunded'
  if (type === 'payment.failed') return d?.failure_code === 'risk_blocked' ? 'risk.blocked' : null
  return (PUSH_EVENTS as readonly string[]).includes(type) ? type as PushEvent : null
}

const brl = (cents: number) => (Number(cents) / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })
const METHOD: Record<string, string> = { pix: 'Pix', card: 'cartão', boleto: 'boleto' }
const first = (name?: string | null) => (name ?? '').trim().split(/\s+/)[0] || null
const nameOf = (d: any) => first(typeof d?.customer === 'object' ? d.customer?.name : null)
const clip = (s: unknown, n: number) => String(s ?? '').slice(0, n)

export type Notice = {
  kind: PushEvent
  title: string
  body: string
  /** Panel path (written with /app) the notification opens */
  url: string
  tone: 'ok' | 'bad' | 'info'
  channel: PushChannel
}

/**
 * The words. A buyer shows by first name only: a lock screen is seen by anyone nearby. `org` (the company name) goes
 * on the phone, where several companies share one list; the panel already says which company is open.
 */
export function notice(type: string, d: any, org?: string): Notice | null {
  const kind = kindOf(type, d)
  if (!kind) return null
  // the test mode says so first thing (a lock screen may cut the end of the title) and rings in its own channels:
  // its sales with the sale sound, so the test shows what a real sale will sound like
  const isTest = d?.mode === 'test'
  const tail = org ? ` · ${org}` : ''
  const who = nameOf(d)
  const walletProvider = d?.wallet_baas?.provider === 'asaas' ? ' · Asaas (Carteira)' : ''
  const n = (title: string, body: string, url: string, tone: Notice['tone'], channel: PushChannel): Notice =>
    ({ kind, title: isTest ? `Teste · ${title}` : title, body: `${body}${tail}`, url, tone, channel: isTest ? (channel === 'sales' ? 'test_sales' : 'tests') : channel })
  switch (kind) {
    case 'payment.succeeded':
      return n(`Venda aprovada: ${brl(d.amount)}`, `${who ? `${who} pagou` : 'Pago'} com ${METHOD[d.method] ?? 'pagamento'}${walletProvider}${d.description ? ` · ${clip(d.description, 60)}` : ''}`, `/app/payments/${d.id}`, 'ok', 'sales')
    case 'payment.refunded': {
      const partial = type === 'payment.partially_refunded'
      return n(`${partial ? 'Devolução parcial' : 'Devolução feita'}: ${brl(d.amount_refunded || d.amount)}`, `${partial ? `De uma venda de ${brl(d.amount)}` : 'O valor voltou para o cliente'}${walletProvider}${who ? ` · ${who}` : ''}`, `/app/payments/${d.id}`, 'info', 'activity')
    }
    case 'risk.blocked':
      return n(`Cobrança barrada pela Proteção: ${brl(d.amount)}`, d.failure_reason ? clip(d.failure_reason, 90) : 'Veja o motivo no painel', `/app/payments/${d.id}`, 'bad', 'alerts')
    case 'dispute.created':
      return n(`Nova contestação: ${brl(d.amount)}`, `${d.kind === 'med' ? 'MED do Pix' : 'Chargeback'}: responda até o prazo para não perder o valor`, d.payment_id ? `/app/payments/${d.payment_id}` : '/app/disputes', 'bad', 'alerts')
    case 'dispute.closed': {
      const won = d.status === 'won'
      return n(won ? `Contestação ganha: ${brl(d.amount)}` : d.status === 'lost' ? `Contestação perdida: ${brl(d.amount)}` : `Contestação encerrada`,
        won ? 'O valor fica com você' : d.status === 'lost' ? 'O valor foi devolvido ao cliente' : 'O cliente desistiu ou a conta encerrou o caso', d.payment_id ? `/app/payments/${d.payment_id}` : '/app/disputes', won ? 'ok' : 'info', 'alerts')
    }
    case 'payout.paid':
      return n(`Saque pago: ${brl(d.amount)}`, 'O dinheiro caiu no destino', '/app/payouts', 'ok', 'activity')
    case 'payout.failed':
      return n(`Saque não concluído: ${brl(d.amount)}`, d.failure_reason ? clip(d.failure_reason, 90) : 'Veja o motivo no painel', '/app/payouts', 'bad', 'alerts')
    case 'subscription.activated':
      return n(`Nova assinatura${d.amount ? `: ${brl(d.amount)}` : ''}`, `${who ?? 'Um cliente'} ${d.method === 'card' ? 'assinou no cartão' : 'autorizou o Pix Automático'}${d.description ? ` · ${clip(d.description, 60)}` : ''}`, `/app/subscriptions/${d.id}`, 'ok', 'sales')
    case 'subscription.past_due':
      return n(`Assinatura atrasada`, `Os ciclos no cartão falharam${who ? ` · ${who}` : ''}`, `/app/subscriptions/${d.id}`, 'bad', 'alerts')
    case 'subscription.canceled':
      return n(`Assinatura cancelada`, `${who ?? 'Um cliente'}${d.description ? ` · ${clip(d.description, 60)}` : ''}`, `/app/subscriptions/${d.id}`, 'info', 'activity')
  }
}

const CAN_SEE: Record<string, Role[]> = {}
const rolesWith = (perm: string) => (CAN_SEE[perm] ??= (Object.entries(ROLE_PERMS) as [Role, string[]][]).filter(([, p]) => p.includes(perm)).map(([r]) => r))

/**
 * `mode` comes from emit (the payment's, for a dispute). An event whose mode isn't known is never sent: told as a
 * real sale it could be a test one, and every kind that notifies belongs to a payment, payout or subscription.
 */
export async function notifyDevices(orgId: string, type: string, data: any, mode: 'test' | 'live' | null) {
  const kind = kindOf(type, data)
  if (!kind || (mode !== 'test' && mode !== 'live')) return
  const perm = kind.startsWith('payout') ? 'payouts.read' : 'payments.read'
  const m = mode
  const devices = await sql`
    select d.id, d.token, d.platform, o.name as org_name from devices d
    join memberships m on m.user_id = d.user_id and m.org_id = ${orgId} and m.role in ${sql(rolesWith(perm))}
    join organizations o on o.id = m.org_id
    where d.prefs->'events' ? ${kind} and not (${orgId} = any(d.muted_orgs)) and (${m} = 'live' or (d.prefs->>'test')::boolean)`
  if (!devices.length) return
  const n = notice(type, { ...data, mode: m }, devices[0].org_name)
  if (!n) return
  const msg: PushMessage = { title: n.title, body: n.body, channel: n.channel, tag: typeof data?.id === 'string' ? `${m}:${data.id}` : undefined, data: { url: n.url, org: orgId, mode: m, type, kind, ...(typeof data?.id === 'string' ? { id: data.id } : {}) } }
  // phones through FCM; computers (desktop/) through their own stream, with the same words and the same target
  const results = await Promise.all(devices.map(async (d) => [d.id, d.platform === 'desktop'
    ? (await deliverToDevice(d.id, { title: n.title, body: n.body, url: n.url, tone: n.tone, org: orgId, mode: m, kind, tag: msg.tag }), 'sent' as const)
    : env.FCM ? await sendPush(d.token, msg) : 'failed' as const] as const))
  const gone = results.filter(([, r]) => r === 'gone').map(([id]) => id)
  if (gone.length) await sql`delete from devices where id in ${sql(gone)}`
}

import { ROLE_PERMS, type Role } from '../auth.js'
import { env } from '../env.js'
import { sql } from '../lib/db.js'
import { sendPush, type PushMessage } from '../lib/push.js'

/*
 * Phone notifications: a sale, a dispute, a payout that failed, on the SuyPay app of every person of the company who
 * can see payments and asked for it on that phone. Never blocks the event: a slow FCM only delays the push.
 */

export const PUSH_EVENTS = ['payment.succeeded', 'dispute.created', 'payout.paid', 'payout.failed', 'subscription.past_due'] as const
export type PushEvent = (typeof PUSH_EVENTS)[number]

const brl = (cents: number) => (Number(cents) / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })
const METHOD: Record<string, string> = { pix: 'Pix', card: 'cartão', boleto: 'boleto' }
const first = (name?: string | null) => (name ?? '').trim().split(/\s+/)[0] || null

/** The words on the phone. A buyer shows by first name only: a lock screen is seen by anyone nearby. */
function message(type: PushEvent, d: any, org: string): PushMessage | null {
  const test = d?.mode === 'test' ? ' (teste)' : ''
  if (type === 'payment.succeeded') {
    const who = first(d.customer?.name)
    return {
      title: `Venda aprovada${test}: ${brl(d.amount)}`,
      body: `${who ? `${who} pagou` : 'Pago'} com ${METHOD[d.method] ?? 'pagamento'}${d.description ? ` · ${String(d.description).slice(0, 60)}` : ''} · ${org}`,
      data: { url: `/app/payments/${d.id}` }, tag: d.id,
    }
  }
  if (type === 'dispute.created') return { title: `Nova contestação${test}: ${brl(d.amount)}`, body: `Responda até o prazo para não perder o valor · ${org}`, data: { url: `/app/disputes/${d.id}` }, tag: d.id }
  if (type === 'payout.paid') return { title: `Saque pago${test}: ${brl(d.amount)}`, body: `O dinheiro caiu na chave Pix · ${org}`, data: { url: '/app/payouts' }, tag: d.id }
  if (type === 'payout.failed') return { title: `Saque não concluído${test}: ${brl(d.amount)}`, body: `${d.failure_reason ? String(d.failure_reason).slice(0, 90) : 'Veja o motivo no painel'} · ${org}`, data: { url: '/app/payouts' }, tag: d.id }
  if (type === 'subscription.past_due') return { title: `Assinatura atrasada${test}`, body: `Os ciclos no cartão falharam · ${org}`, data: { url: `/app/subscriptions/${d.id}` }, tag: d.id }
  return null
}

const CAN_SEE: Record<string, Role[]> = {}
const rolesWith = (perm: string) => (CAN_SEE[perm] ??= (Object.entries(ROLE_PERMS) as [Role, string[]][]).filter(([, p]) => p.includes(perm)).map(([r]) => r))

export async function notifyDevices(orgId: string, type: string, data: any) {
  if (!env.FCM || !(PUSH_EVENTS as readonly string[]).includes(type)) return
  const perm = type.startsWith('payout') ? 'payouts.read' : 'payments.read'
  // a dispute has no mode of its own: it is the payment's
  const [pay] = !data?.mode && data?.payment_id ? await sql`select mode from payments where id = ${data.payment_id}` : []
  const mode = data?.mode ?? pay?.mode ?? 'live'
  data = { ...data, mode }
  const devices = await sql`
    select d.id, d.token, o.name as org_name from devices d
    join memberships m on m.user_id = d.user_id and m.org_id = ${orgId} and m.role in ${sql(rolesWith(perm))}
    join organizations o on o.id = m.org_id
    where d.prefs->'events' ? ${type} and not (${orgId} = any(d.muted_orgs)) and (${mode} = 'live' or (d.prefs->>'test')::boolean)`
  if (!devices.length) return
  const m = message(type as PushEvent, data, devices[0].org_name)
  if (!m) return
  m.data = { ...m.data, org: orgId, mode, type }
  const results = await Promise.all(devices.map(async (d) => [d.id, await sendPush(d.token, m)] as const))
  const gone = results.filter(([, r]) => r === 'gone').map(([id]) => id)
  if (gone.length) await sql`delete from devices where id in ${sql(gone)}`
}

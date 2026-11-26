import { z } from 'zod'
import { decrypt, encrypt } from '../lib/crypto.js'
import { sql } from '../lib/db.js'
import { badRequest, notFound } from '../lib/errors.js'
import { id } from '../lib/ids.js'
import { integrationCredentials } from '../lib/secrets.js'
import { integrationKinds, type IntegrationPayment } from '../integrations/index.js'
import type { EventType } from './events.js'

// Integrations: Sarah tells a marketing/analytics tool about each sale (Utmify, Meta, TikTok). Like webhooks: every event
// becomes a delivery, tried at once and again with backoff; the payment is read fresh when sent.
const BACKOFF_MIN = [1, 5, 30, 120, 360, 720, 1440]
const MAX_ATTEMPTS = BACKOFF_MIN.length + 1
const aad = integrationCredentials.aad

export const integrationSchema = z.object({
  kind: z.string().refine((k) => k in integrationKinds, 'Essa integração não existe.'),
  name: z.string().trim().max(80).optional(),
  credentials: z.record(z.string(), z.string().trim().max(2000)).default({}),
  modes: z.array(z.enum(['test', 'live'])).min(1).default(['live']),
  enabled: z.boolean().default(true),
})
export const updateIntegrationSchema = integrationSchema.omit({ kind: true }).partial()

function serialize(i: any) {
  const kind = integrationKinds[i.kind]
  const creds = decrypt<Record<string, string>>(i.credentials, aad(i))
  return {
    id: i.id, object: 'integration', kind: i.kind, name: i.name, modes: i.modes, enabled: i.enabled,
    // secrets never come back: only that they are set, and the last characters of the rest
    credentials: Object.fromEntries((kind?.credentialFields ?? []).map((f) => [f.key, creds[f.key] ? (f.secret ? '••••' + creds[f.key].slice(-4) : creds[f.key]) : null])),
    created_at: i.created_at, updated_at: i.updated_at,
  }
}

function checkCredentials(kindId: string, creds: Record<string, string>) {
  for (const f of integrationKinds[kindId].credentialFields) if (!f.optional && !creds[f.key]) throw badRequest(`Preencha “${f.label}”.`, `credentials.${f.key}`)
  return Object.fromEntries(integrationKinds[kindId].credentialFields.filter((f) => creds[f.key]).map((f) => [f.key, creds[f.key]]))
}

export const catalog = () => Object.values(integrationKinds).map((k) => ({ id: k.id, name: k.name, description: k.description, help: k.help, credential_fields: k.credentialFields, events: k.events }))

export async function listIntegrations(orgId: string) {
  return (await sql`select * from integrations where org_id = ${orgId} order by created_at`).map(serialize)
}

async function getIntegration(orgId: string, integrationId: string): Promise<any> {
  const [i] = await sql`select * from integrations where id = ${integrationId} and org_id = ${orgId}`
  if (!i) throw notFound('Integração')
  return i
}

export async function createIntegration(orgId: string, input: z.infer<typeof integrationSchema>, createdBy?: string) {
  const creds = checkCredentials(input.kind, input.credentials)
  const row = { id: id('int'), org_id: orgId }
  const [i] = await sql`insert into integrations ${sql({
    ...row, kind: input.kind, name: input.name || integrationKinds[input.kind].name, credentials: encrypt(creds, aad(row)),
    modes: input.modes, enabled: input.enabled, created_by: createdBy ?? null,
  })} returning *`
  return serialize(i)
}

export async function updateIntegration(orgId: string, integrationId: string, input: z.infer<typeof updateIntegrationSchema>) {
  const i = await getIntegration(orgId, integrationId)
  // a secret left blank keeps the one stored
  const current = decrypt<Record<string, string>>(i.credentials, aad(i))
  const creds = input.credentials ? checkCredentials(i.kind, { ...current, ...Object.fromEntries(Object.entries(input.credentials).filter(([, v]) => v)) }) : current
  const [u] = await sql`update integrations set name = ${input.name ?? i.name}, modes = ${input.modes ?? i.modes}, enabled = ${input.enabled ?? i.enabled},
    credentials = ${encrypt(creds, aad(i))}, updated_at = now() where id = ${i.id} returning *`
  return serialize(u)
}

export async function deleteIntegration(orgId: string, integrationId: string) {
  const i = await getIntegration(orgId, integrationId)
  await sql`delete from integrations where id = ${i.id}`
  return { id: i.id, object: 'integration', deleted: true }
}

export async function integrationDeliveries(orgId: string, integrationId: string) {
  const i = await getIntegration(orgId, integrationId)
  const rows = await sql`select d.id, d.status, d.attempts, d.response_code, d.response_body, d.payment_id, d.created_at, d.updated_at, e.type as event
    from integration_deliveries d join events e on e.id = d.event_id where d.integration_id = ${i.id} order by d.created_at desc limit 50`
  return { object: 'list', data: rows }
}

async function paymentFor(paymentId: string): Promise<IntegrationPayment | null> {
  const [p] = await sql`select p.*, cu.id as cu_id, cu.name as cu_name, cu.email as cu_email, cu.document as cu_document, cu.phone as cu_phone
    from payments p left join customers cu on cu.id = p.customer_id where p.id = ${paymentId}`
  if (!p) return null
  const n = (v: unknown) => (v == null ? null : Number(v))
  return {
    id: p.id, mode: p.mode, method: p.method, status: p.status, amount: Number(p.amount), amount_refunded: n(p.amount_refunded), fee: n(p.fee), net: n(p.net),
    description: p.description, subscription_id: p.subscription_id, tracking: p.tracking, client: p.client ?? undefined,
    customer: p.cu_id ? { id: p.cu_id, name: p.cu_name, email: p.cu_email, document: p.cu_document, phone: p.cu_phone } : null,
    paid_at: p.paid_at?.toISOString?.() ?? p.paid_at, created_at: p.created_at.toISOString(), updated_at: p.updated_at.toISOString(),
  }
}

/** Called by emit(): one delivery per enabled integration that listens to this event in the payment's mode */
export async function fanOut(orgId: string, type: EventType, eventId: string, paymentId?: string) {
  if (!paymentId || !type.startsWith('payment.')) return
  const [p] = await sql`select mode from payments where id = ${paymentId}`
  if (!p) return
  const targets = (await sql`select id, kind from integrations where org_id = ${orgId} and enabled and ${p.mode} = any(modes)`)
    .filter((i) => integrationKinds[i.kind]?.events.includes(type))
  if (!targets.length) return
  const rows = targets.map((i) => ({ id: id('ind'), integration_id: i.id, event_id: eventId, payment_id: paymentId, status: 'pending', next_retry_at: new Date() }))
  await sql`insert into integration_deliveries ${sql(rows)}`
  await Promise.allSettled(rows.map((r) => deliverIntegration(r.id)))
}

export async function deliverIntegration(deliveryId: string, opts: { test?: boolean } = {}) {
  const [d] = await sql`select d.*, i.kind, i.credentials, i.org_id, e.type from integration_deliveries d join integrations i on i.id = d.integration_id
    join events e on e.id = d.event_id where d.id = ${deliveryId}`
  if (!d || d.status !== 'pending') return d
  const kind = integrationKinds[d.kind]
  const payment = d.payment_id ? await paymentFor(d.payment_id) : null
  let status: string, code: number | null = null, text = ''
  if (!kind || !payment) { status = 'skipped'; text = 'Cobrança ou integração não existe mais.' }
  else {
    try {
      const r = await kind.send(decrypt<Record<string, string>>(d.credentials, aad({ id: d.integration_id, org_id: d.org_id })), payment, d.type, opts)
      if (r.status === 'skipped') { status = 'skipped'; text = r.reason }
      else {
        code = r.code; text = r.body
        // a 4xx says the request itself is wrong: sending it again won't change that (429 is retried)
        status = code >= 200 && code < 300 ? 'succeeded' : code >= 400 && code < 500 && code !== 429 ? 'failed' : 'pending'
      }
    } catch (e) {
      status = 'pending'; text = (e as Error).name === 'TimeoutError' ? 'demorou demais' : 'sem resposta'
    }
  }
  const attempts = d.attempts + 1
  if (status === 'pending' && attempts >= MAX_ATTEMPTS) status = 'failed'
  const next = status === 'pending' ? new Date(Date.now() + BACKOFF_MIN[attempts - 1] * 60_000) : null
  const [u] = await sql`update integration_deliveries set status = ${status}, attempts = ${attempts}, response_code = ${code}, response_body = ${text.slice(0, 1000)},
    next_retry_at = ${next}, updated_at = now() where id = ${deliveryId} returning *`
  return u
}

export async function retryDueIntegrations(limit = 200) {
  const due = await sql`select id from integration_deliveries where status = 'pending' and next_retry_at <= now() order by next_retry_at limit ${limit}`
  await Promise.allSettled(due.map((d) => deliverIntegration(d.id)))
  return { attempted: due.length }
}

/** Send the latest approved sale (or a sample) as a test: Utmify gets isTest, Meta needs the test event code */
export async function testIntegration(orgId: string, integrationId: string) {
  const i = await getIntegration(orgId, integrationId)
  const kind = integrationKinds[i.kind]
  const [p] = await sql`select id from payments where org_id = ${orgId} and status = 'succeeded' order by created_at desc limit 1`
  const payment = p ? await paymentFor(p.id) : null
  if (!payment) throw badRequest('Faça uma venda (pode ser de teste) antes de testar a integração.')
  try {
    const r = await kind.send(decrypt<Record<string, string>>(i.credentials, aad(i)), { ...payment, created_at: new Date().toISOString() }, 'payment.succeeded', { test: true })
    return r.status === 'skipped' ? { ok: false, message: r.reason } : { ok: r.code >= 200 && r.code < 300, code: r.code, response: r.body }
  } catch (e) {
    return { ok: false, message: (e as Error).name === 'TimeoutError' ? 'A integração demorou demais para responder.' : 'A integração não respondeu.' }
  }
}

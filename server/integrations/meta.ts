import { createHash } from 'node:crypto'
import type { IntegrationKind } from './types.js'

// Meta Conversions API: one "Purchase" per approved sale, with event_id = the payment id so the browser pixel and
// this server event count once. Personal data goes hashed (SHA-256), as Meta asks.
const VERSION = 'v21.0'
const hash = (v?: string | null) => (v ? createHash('sha256').update(v.trim().toLowerCase()).digest('hex') : undefined)
const phoneE164 = (p?: string | null) => { const d = (p ?? '').replace(/\D/g, '').replace(/^55(?=\d{10,11}$)/, ''); return d.length >= 10 ? `55${d}` : null }

export const meta: IntegrationKind = {
  id: 'meta',
  name: 'Meta (Facebook e Instagram)',
  description: 'Cada venda aprovada vira um evento de compra no seu pixel, pela API de Conversões.',
  help: 'No Gerenciador de Eventos: escolha o pixel › Configurações › API de Conversões › Gerar token de acesso. O ID do pixel fica no topo da mesma página.',
  credentialFields: [
    { key: 'pixel_id', label: 'ID do pixel' },
    { key: 'access_token', label: 'Token de acesso', secret: true },
    { key: 'test_event_code', label: 'Código de teste', optional: true, help: 'Aparece em Eventos de teste. Use para ver os eventos chegando sem contar nos relatórios.' },
  ],
  events: ['payment.succeeded'],

  async send(c, p, event, opts) {
    if (event !== 'payment.succeeded' || p.status !== 'succeeded' && p.status !== 'partially_refunded') return { status: 'skipped', reason: 'Só vendas aprovadas viram compra no pixel.' }
    if (!/^\d{5,20}$/.test(c.pixel_id ?? '')) return { status: 'skipped', reason: 'ID do pixel inválido.' }
    const t = p.tracking ?? {}
    // fbc from the ad click when the merchant didn't send the cookie: "fb.1.<time>.<fbclid>"
    const fbc = t.fbc ?? (t.fbclid ? `fb.1.${new Date(p.created_at).getTime()}.${t.fbclid}` : undefined)
    const [first, ...rest] = (p.customer?.name ?? '').trim().split(/\s+/)
    const body = {
      data: [{
        event_name: 'Purchase', event_time: Math.floor(new Date(p.paid_at ?? p.updated_at).getTime() / 1000), event_id: p.id, action_source: 'website',
        user_data: {
          em: p.customer?.email ? [hash(p.customer.email)] : undefined, ph: phoneE164(p.customer?.phone) ? [hash(phoneE164(p.customer?.phone))] : undefined,
          fn: first ? [hash(first)] : undefined, ln: rest.length ? [hash(rest.join(' '))] : undefined, country: [hash('br')],
          external_id: p.customer?.id ? [hash(p.customer.id)] : undefined, fbc, fbp: t.fbp,
          client_ip_address: p.client?.ip ?? undefined, client_user_agent: p.client?.user_agent ?? undefined,
        },
        custom_data: { currency: 'BRL', value: p.amount / 100, order_id: p.id, content_type: 'product', contents: [{ id: p.subscription_id ?? p.id, quantity: 1, item_price: p.amount / 100 }] },
      }],
      ...((opts.test || p.mode === 'test') && c.test_event_code ? { test_event_code: c.test_event_code } : {}),
    }
    if ((opts.test || p.mode === 'test') && !c.test_event_code) return { status: 'skipped', reason: 'Para testar, informe o código de teste do Gerenciador de Eventos: sem ele a compra contaria nos relatórios.' }
    const res = await fetch(`https://graph.facebook.com/${VERSION}/${encodeURIComponent(c.pixel_id)}/events`, {
      method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${c.access_token}` },
      body: JSON.stringify(body), signal: AbortSignal.timeout(10_000),
    })
    return { status: 'sent', code: res.status, body: (await res.text()).slice(0, 1000) }
  },
}

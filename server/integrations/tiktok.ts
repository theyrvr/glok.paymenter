import { createHash } from 'node:crypto'
import type { IntegrationKind } from './types.js'

// TikTok Events API (business-api.tiktok.com, v1.3): one "CompletePayment" per approved sale, with event_id = the
// payment id so the browser pixel and this server event count once. E-mail, phone and the customer id go hashed
// (SHA-256), as TikTok asks. TikTok answers HTTP 200 even when it refuses: the verdict is the `code` in the body.
const URL = 'https://business-api.tiktok.com/open_api/v1.3/event/track/'
const hash = (v?: string | null) => (v ? createHash('sha256').update(v.trim().toLowerCase()).digest('hex') : undefined)
const phoneE164 = (p?: string | null) => { const d = (p ?? '').replace(/\D/g, '').replace(/^55(?=\d{10,11}$)/, ''); return d.length >= 10 ? `+55${d}` : null }

export const tiktok: IntegrationKind = {
  id: 'tiktok',
  name: 'TikTok',
  description: 'Cada venda aprovada vira uma compra no seu pixel do TikTok, pela Events API.',
  help: 'No TikTok Ads Manager: Ferramentas › Gerenciador de eventos › escolha o pixel › Configurações › Events API › Gerar token de acesso. O código do pixel aparece no topo da mesma página.',
  credentialFields: [
    { key: 'pixel_code', label: 'Código do pixel' },
    { key: 'access_token', label: 'Token de acesso', secret: true },
    { key: 'test_event_code', label: 'Código de teste', optional: true, help: 'Aparece em Eventos de teste. Use para ver os eventos chegando sem contar nos relatórios.' },
  ],
  events: ['payment.succeeded'],

  async send(c, p, event, opts) {
    if (event !== 'payment.succeeded' || p.status !== 'succeeded' && p.status !== 'partially_refunded') return { status: 'skipped', reason: 'Só vendas aprovadas viram compra no pixel.' }
    if (!/^[A-Z0-9]{10,30}$/i.test(c.pixel_code ?? '')) return { status: 'skipped', reason: 'Código do pixel inválido.' }
    const test = opts.test || p.mode === 'test'
    if (test && !c.test_event_code) return { status: 'skipped', reason: 'Para testar, informe o código de teste do Gerenciador de eventos: sem ele a compra contaria nos relatórios.' }
    const t = p.tracking ?? {}
    const phone = phoneE164(p.customer?.phone)
    const body = {
      event_source: 'web', event_source_id: c.pixel_code,
      ...(test ? { test_event_code: c.test_event_code } : {}),
      data: [{
        event: 'CompletePayment', event_time: Math.floor(new Date(p.paid_at ?? p.updated_at).getTime() / 1000), event_id: p.id,
        user: {
          email: hash(p.customer?.email), phone: phone ? hash(phone) : undefined, external_id: hash(p.customer?.id),
          ttclid: t.ttclid, ttp: t.ttp, ip: p.client?.ip ?? undefined, user_agent: p.client?.user_agent ?? undefined,
        },
        properties: {
          currency: 'BRL', value: p.amount / 100, order_id: p.id, content_type: 'product',
          contents: [{ content_id: p.subscription_id ?? p.id, content_name: p.description ?? undefined, quantity: 1, price: p.amount / 100 }],
        },
      }],
    }
    const res = await fetch(URL, {
      method: 'POST', headers: { 'Content-Type': 'application/json', 'Access-Token': c.access_token },
      body: JSON.stringify(body), signal: AbortSignal.timeout(10_000),
    })
    const text = await res.text()
    let code = res.status
    try {
      // a refusal inside a 200 (bad token, bad pixel) is not retried; TikTok's own rate limit is
      const j = JSON.parse(text)
      if (res.ok && typeof j?.code === 'number' && j.code !== 0) code = j.code === 40100 ? 429 : 400
    } catch { /* keep the HTTP status */ }
    return { status: 'sent', code, body: text.slice(0, 1000) }
  },
}

import { audit } from './audit.js'
import { luhn } from './card.js'
import { sql } from './db.js'
import { env } from './env.js'
import { cardOf, reveal } from './cards.js'

// The only way card data leaves the vault: a request the app signed, to an allowed account API, with expressions
//   {{vault:<card id>:<field>}}   field = number | exp_month (2 digits) | exp_year (4) | exp_year2 (2) | cvc
// in the body. The vault fills them in, sends it, and gives back the account's answer with any card number blanked.
const EXPR = /\{\{vault:(tok_[A-Za-z0-9]+):(number|exp_month|exp_year|exp_year2|cvc)\}\}/g
const DROP = new Set(['host', 'content-length', 'connection', 'keep-alive', 'transfer-encoding', 'upgrade', 'te', 'trailer', 'proxy-authorization'])

type ProxyInput = { merchant: string; url: string; method?: string; headers?: Record<string, string>; body?: string }

export async function proxy(input: ProxyInput) {
  const fail = async (status: number, message: string, code: string, card?: string) => {
    await audit('card.proxy', 'app', false, { merchant: input.merchant, card, detail: code })
    return { status, body: { error: { type: 'vault', code, message } } }
  }
  let url: URL
  try { url = new URL(input.url) } catch { return fail(400, 'invalid destination', 'invalid_destination') }
  if (url.protocol !== 'https:' || url.port || url.username || !env.PROXY_HOSTS.has(url.hostname.toLowerCase())) return fail(403, `destination not allowed: ${url.hostname}`, 'destination_not_allowed')
  const method = (input.method ?? 'POST').toUpperCase()
  if (!['POST', 'PUT', 'PATCH'].includes(method)) return fail(400, 'method not allowed', 'invalid_method')
  const body = input.body ?? ''
  const headers = Object.fromEntries(Object.entries(input.headers ?? {}).filter(([k]) => !DROP.has(k.toLowerCase()) && !k.toLowerCase().startsWith('x-suy')))
  if (input.url.includes('{{') || Object.values(headers).some((v) => String(v).includes('{{'))) return fail(400, 'card data goes only in the body', 'invalid_expression')

  const refs = [...body.matchAll(EXPR)]
  const ids = [...new Set(refs.map((r) => r[1]))]
  if (ids.length !== 1) return fail(400, ids.length ? 'one card per request' : 'no card expression in the body', 'invalid_expression')
  const c = await cardOf(input.merchant, ids[0])
  if (!c || c.deleted_at) return fail(404, 'card not found', 'card_not_found', ids[0])
  const needCvc = refs.some((r) => r[2] === 'cvc')
  const card = await reveal(c, needCvc)
  if (!card) return fail(404, 'card not found', 'card_not_found', c.id)
  if (needCvc && !card.cvc) return fail(409, 'the CVC is no longer kept for this card', 'cvc_unavailable', c.id)
  const value = (field: string) => field === 'number' ? card.number : field === 'exp_month' ? String(card.exp_month).padStart(2, '0')
    : field === 'exp_year' ? String(card.exp_year) : field === 'exp_year2' ? String(card.exp_year).slice(-2) : card.cvc!
  let filled: string | null = body.replace(EXPR, (_m, _id, field) => value(field))

  let res: Response
  try {
    // redirects are not followed: a 3xx could point the card somewhere else
    res = await fetch(url, { method, headers, body: filled, redirect: 'manual', signal: AbortSignal.timeout(25_000) })
  } catch (e) {
    filled = null
    return fail(502, (e as Error).name === 'TimeoutError' ? 'destination timeout' : 'destination unreachable', 'destination_unreachable', c.id)
  }
  filled = null
  const text = blank(await res.text(), card.number)
  await sql`update cards set last_used_at = now() where id = ${c.id}`
  await audit('card.proxy', 'app', true, { merchant: input.merchant, card: c.id, detail: `${url.hostname} ${res.status}${needCvc ? ' cvc' : ''}` })
  return { status: 200, body: { status: res.status, headers: { 'content-type': res.headers.get('content-type') ?? '' }, body: text } }
}

/** The card number, and anything else that looks like one, never goes back to the app */
function blank(text: string, number: string) {
  return text.split(number).join('[cartão]').replace(/\b(?:\d[ -]?){12,18}\d\b/g, (m) => (luhn(m.replace(/\D/g, '')) ? '[cartão]' : m))
}

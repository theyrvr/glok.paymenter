import { Hono } from 'hono'
import { sql } from '../lib/db.js'
import { safeEqual } from '../lib/crypto.js'
import { rateLimit } from '../auth.js'
import { notFound } from '../lib/errors.js'
import { syncPayment } from '../services/payments.js'
import { simulatePaid } from '../services/payments.js'
import { payToken } from '../services/serialize.js'

// Public payment page data (/pay/:id?t=...). Only what the payer needs: no customer data, no ids of accounts.
export const publicRoutes = new Hono()

publicRoutes.get('/payments/:id', async (c) => {
  const pid = c.req.param('id')
  if (!safeEqual(c.req.query('t') ?? '', payToken(pid))) throw notFound('Cobrança')
  await rateLimit(`pub:${pid}`, 60, 60)
  let [p] = await sql`select p.*, o.name as org_name from payments p join organizations o on o.id = p.org_id where p.id = ${pid}`
  if (!p) throw notFound('Cobrança')
  // the page polls while open: refresh from the account at most every 20s if no webhook arrived yet
  if (['pending', 'processing'].includes(p.status) && p.provider_account_id && Date.now() - new Date(p.updated_at).getTime() > 20_000) {
    try { p = { ...(await syncPayment(p.org_id, p.id)), org_name: p.org_name } } catch { /* keep what we have */ }
  }
  c.header('Cache-Control', 'no-store')
  c.header('Referrer-Policy', 'no-referrer')
  return c.json({
    id: p.id, status: p.status, method: p.method, amount: Number(p.amount), description: p.description, merchant: p.org_name,
    next_action: p.status === 'pending' ? p.next_action : null, expires_at: p.expires_at, paid_at: p.paid_at, mode: p.mode,
    can_simulate: p.mode === 'test' && p.status === 'pending' && ['sandbox', 'asaas'].includes(p.provider),
    test_provider: p.mode === 'test' ? p.provider : null,
  })
})

publicRoutes.post('/payments/:id/simulate', async (c) => {
  const pid = c.req.param('id')
  if (!safeEqual(c.req.header('x-payment-token') ?? '', payToken(pid))) throw notFound('Cobrança')
  await rateLimit(`pubsim:${pid}`, 6, 60)
  const [p] = await sql`select org_id, mode, provider from payments where id = ${pid}`
  if (!p || p.mode !== 'test' || !['sandbox', 'asaas'].includes(p.provider)) throw notFound('Cobrança')
  const updated = await simulatePaid(p.org_id, pid)
  c.header('Cache-Control', 'no-store')
  return c.json({ status: updated.status })
})

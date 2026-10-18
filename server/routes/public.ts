import { Hono } from 'hono'
import { z } from 'zod'
import { sql } from '../lib/db.js'
import { safeEqual } from '../lib/crypto.js'
import { rateLimit } from '../auth.js'
import { badRequest, notFound } from '../lib/errors.js'
import { emit } from '../services/events.js'
import { getProvider, type Method } from '../providers/index.js'
import { decideRoute, type Mode } from '../services/routing.js'
import { customerSchema, missingFields, paymentWithCustomer, processPayment, publicMethodOptions, syncPayment, upsertCustomer } from '../services/payments.js'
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
  if (p.status === 'requires_method' && p.expires_at && new Date(p.expires_at).getTime() <= Date.now()) {
    const [expired] = await sql`update payments set status = 'canceled', updated_at = now() where id = ${p.id} and status = 'requires_method' returning *`
    if (expired) {
      await emit(p.org_id, 'payment.canceled', await paymentWithCustomer(expired), { paymentId: p.id })
      p = { ...expired, org_name: p.org_name }
    } else [p] = await sql`select p.*, o.name as org_name from payments p join organizations o on o.id = p.org_id where p.id = ${pid}`
  }
  // the page polls while open: refresh from the account at most every 20s if no webhook arrived yet
  if (['pending', 'processing'].includes(p.status) && p.provider_account_id && Date.now() - new Date(p.updated_at).getTime() > 20_000) {
    try { p = { ...(await syncPayment(p.org_id, p.id)), org_name: p.org_name } } catch { /* keep what we have */ }
  }
  c.header('Cache-Control', 'no-store')
  c.header('Referrer-Policy', 'no-referrer')
  let methods: Method[] = []
  let requirements: Partial<Record<Method, string[]>> = {}
  let wallets = false
  if (p.status === 'requires_method' && (!p.expires_at || new Date(p.expires_at).getTime() > Date.now())) {
    const [customer] = await sql<any[]>`select * from customers where id = ${p.customer_id}`
    const options = await publicMethodOptions({ org_id: p.org_id, mode: p.mode as Mode, amount: Number(p.amount), metadata: p.metadata ?? {}, provider_account_id: p.provider_account_id }, customer)
    methods = options.methods; requirements = options.requirements; wallets = options.wallets
  }
  return c.json({
    id: p.id, status: p.status, method: p.method, amount: Number(p.amount), description: p.description, merchant: p.org_name,
    next_action: p.status === 'pending' ? p.next_action : null, expires_at: p.expires_at, paid_at: p.paid_at, mode: p.mode,
    can_simulate: p.mode === 'test' && p.status === 'pending' && ['sandbox', 'asaas'].includes(p.provider),
    test_provider: p.mode === 'test' ? p.provider : null,
    available_methods: methods, method_requirements: requirements, wallets,
  })
})

publicRoutes.post('/payments/:id/select-method', async (c) => {
  const pid = c.req.param('id')
  if (!safeEqual(c.req.header('x-payment-token') ?? '', payToken(pid))) throw notFound('Cobrança')
  await rateLimit(`pubchoose:${pid}`, 8, 60)
  if (Number(c.req.header('content-length') ?? 0) > 4096) return c.json({ error: { message: 'Pedido grande demais.' } }, 413)
  const input = await c.req.json().catch(() => null)
  const method = input?.method
  if (!['pix', 'card', 'boleto'].includes(method)) return c.json({ error: { message: 'Escolha Pix, cartão ou boleto.' } }, 400)
  const [row] = await sql<any[]>`select p.*, cu.name as customer_name, cu.email as customer_email, cu.document as customer_document,
    cu.phone as customer_phone, cu.address as customer_address from payments p join customers cu on cu.id = p.customer_id where p.id = ${pid}`
  if (!row || row.status !== 'requires_method' || row.expires_at && new Date(row.expires_at).getTime() <= Date.now()) throw notFound('Cobrança disponível')
  const customer = { name: row.customer_name, email: row.customer_email, document: row.customer_document,
    phone: row.customer_phone, address: row.customer_address }
  const payerInput = z.object({
    document: z.string().max(24).optional(), email: z.string().max(254).optional(), phone: z.string().max(24).optional(),
    address: customerSchema.shape.address,
  }).strict().safeParse(input?.customer ?? {})
  if (!payerInput.success) throw badRequest('Confira os dados do comprador e tente novamente.', 'customer')
  const merged = {
    ...customer,
    email: payerInput.data.email || customer.email || undefined,
    document: payerInput.data.document || customer.document || undefined,
    phone: payerInput.data.phone || customer.phone || undefined,
    address: payerInput.data.address ? { ...(customer.address ?? {}), ...payerInput.data.address } : customer.address || undefined,
  }
  const checked = customerSchema.safeParse(merged)
  if (!checked.success) throw badRequest(checked.error.issues[0]?.message ?? 'Confira os dados do comprador.', 'customer')
  const options = await publicMethodOptions(row, checked.data)
  if (!options.methods.includes(method)) return c.json({ error: { message: 'Esta forma não está disponível para a cobrança. Escolha outra.' } }, 422)
  const candidates = row.provider_account_id
    ? await sql`select * from provider_accounts where id = ${row.provider_account_id} and org_id = ${row.org_id} and enabled = true and environment = ${row.mode === 'live' ? 'production' : 'sandbox'} and ${method} = any(methods)`
    : (await decideRoute(row.org_id, row.mode, method, Number(row.amount), row.metadata ?? {})).candidates.map((c) => c.account)
  if (!candidates.some((a: any) => {
    const provider = getProvider(a.provider)
    return !missingFields(provider, method, checked.data).length && (method !== 'card' || provider.capabilities?.publicCardCheckout)
  })) return c.json({ error: { message: 'Complete os dados necessários para esta forma de pagamento.' } }, 422)
  const reserved = await sql`update payments set method = ${method}, status = 'processing', updated_at = now()
    where id = ${pid} and status = 'requires_method' returning *`
  if (!reserved.length) return c.json({ error: { message: 'Esta cobrança já está sendo preparada. Atualize a página.' } }, 409)
  let selected = reserved[0]
  if (Object.keys(payerInput.data).length) {
    const updatedCustomer = await upsertCustomer(row.org_id, checked.data)
    const [withCustomer] = await sql`update payments set customer_id = ${updatedCustomer.id} where id = ${pid} returning *`
    selected = withCustomer
  }
  await emit(row.org_id, 'payment.processing', await paymentWithCustomer(selected), { paymentId: pid })
  const ip = c.req.header('x-forwarded-for')?.split(',')[0]?.trim()
  const result = await processPayment(row.org_id, row.mode, {
    method, amount: Number(row.amount), currency: 'BRL', description: row.description ?? undefined, customer: checked.data,
    metadata: row.metadata ?? {}, provider_account_id: row.provider_account_id ?? undefined,
    expires_in_minutes: row.expires_at ? Math.max(5, Math.ceil((new Date(row.expires_at).getTime() - Date.now()) / 60000)) : undefined,
  }, row, ip)
  c.header('Cache-Control', 'no-store')
  return c.json({ status: result.status })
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

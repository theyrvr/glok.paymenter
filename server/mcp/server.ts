import { Hono } from 'hono'
import { actorOf, allowedForScope, ownOnly, resolveBearer, type AuthCtx } from '../auth.js'
import { env } from '../env.js'
import { num, sql } from '../lib/db.js'
import { ApiError, badRequest } from '../lib/errors.js'
import { cancelPayment, createPayment, createPaymentSchema, paymentWithCustomer, reachablePayment, refundPayment, simulatePaid, syncPayment } from '../services/payments.js'
import { evidenceSchema, listDisputes, recordFulfillment, submitEvidence } from '../services/disputes.js'
import { fulfillmentSchema } from '../services/evidence.js'
import { runReconciliation } from '../services/reconcile.js'
import { cancelSubscription, chargeSchema, chargeSubscription, createSubscription, createSubscriptionSchema, listSubscriptions, subscriptionDetail } from '../services/subscriptions.js'
import { decideRoute } from '../services/routing.js'
import { listCards } from '../services/cards.js'
import { disputeProofs } from '../services/disputes.js'
import { eventPayload } from '../services/events.js'
import { providers } from '../providers/index.js'
import { serializeAccount, serializePayment } from '../services/serialize.js'
import { balances, serializePayout } from '../services/payouts.js'
import { listOf, pageOf } from '../lib/page.js'
import { requireBillingFeature, type BillingFeature } from '../services/billing.js'

/** limit and page of a list tool, checked like the API's (lib/page.ts) */
const mcpPage = (q: any, def: number) => pageOf({ limit: q.limit === undefined ? undefined : String(q.limit), page: q.page === undefined ? undefined : String(q.page) }, { def })
import { serializeSubaccount } from '../services/subaccounts.js'

/**
 * Sarah MCP server — Model Context Protocol over Streamable HTTP (stateless, JSON responses).
 * POST /mcp with JSON-RPC 2.0; auth with the same API key as the REST API.
 */
const SUPPORTED = ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05']

type Tool = {
  name: string
  title: string
  description: string
  inputSchema: Record<string, unknown>
  annotations?: Record<string, boolean>
  billingFeature?: BillingFeature
  run: (auth: AuthCtx, args: any) => Promise<unknown>
}

const obj = (properties: Record<string, unknown>, required: string[] = []) => ({ type: 'object', properties, required, additionalProperties: false })
const brl = (cents: number | null) => (cents == null ? '-' : (cents / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' }))

const tools: Tool[] = [
  {
    name: 'create_payment',
    title: 'Create payment',
    description: 'Create a Pix, boleto or card charge. For a Pix charge with a due date (CobV), provide pix_due_date. Sarah routes it to a compatible gateway with automatic failover. Amount in cents (BRL). Returns the payment with next_action and payment_url.',
    inputSchema: obj({
      method: { type: 'string', enum: ['pix', 'boleto', 'card'] },
      amount: { type: 'integer', minimum: 1, description: 'Cents. 1990 = R$ 19,90' },
      description: { type: 'string' },
      customer: obj({
        name: { type: 'string' }, email: { type: 'string' }, document: { type: 'string', description: 'CPF/CNPJ (required for boleto and card on most accounts)' },
        phone: { type: 'string', description: 'With area code. Some accounts (Appmax) require it' },
        ip: { type: 'string', description: "Buyer's IP, used against fraud. Leave out if you don't know it" },
      }, ['name']),
      card_token: { type: 'string', description: "For card: token from the account's own card form (only that account can charge it)" },
      card_id: { type: 'string', description: 'For card: a card saved in Sarah (card_..., see list_cards). Any account that takes saved cards can charge it, with failover' },
      installments: { type: 'integer', minimum: 1, maximum: 21 },
      expires_in_minutes: { type: 'integer', minimum: 5 },
      pix_due_date: { type: 'string', format: 'date', description: 'Optional Pix CobV due date (YYYY-MM-DD); only valid with Pix. Asaas QR codes remain valid for up to 12 months after due date; Efí, Inter and Woovi are configured with zero extra days. Woovi requires the customer CPF/CNPJ and full address.' },
      metadata: { type: 'object', additionalProperties: { type: 'string' } },
      splits: {
        type: 'array', description: 'Send part of the amount to subaccounts (see list_subaccounts). Each part has amount (cents) or percentage of the gross amount. The main account keeps the rest and pays the fees.',
        items: obj({ subaccount_id: { type: 'string' }, amount: { type: 'integer', minimum: 1 }, percentage: { type: 'number', exclusiveMinimum: 0, maximum: 99.99 } }, ['subaccount_id']),
      },
      idempotency_key: { type: 'string' },
      application_fee_amount: { type: 'integer', minimum: 0, description: 'OAuth apps only: your fee on this sale in cents, up to what the company accepted (default: all of it).' },
    }, ['method', 'amount', 'customer']),
    billingFeature: 'payments',
    run: async (a, args) => {
      if (args.splits?.length) await requireBillingFeature(a.orgId, 'subaccounts')
      if (args.splits?.length && !a.perms.has('subaccounts.manage')) throw new ApiError(403, 'permission', 'Esta credencial não divide pagamentos.')
      if (args.card_id && !a.perms.has('payments.create')) throw new ApiError(403, 'permission', 'Esta credencial não cobra cartão salvo.')
      const { card_token, card_id, installments, idempotency_key, ...rest } = args
      const input = createPaymentSchema.parse({ ...rest, card: card_token || card_id ? { token: card_token, id: card_id, installments } : undefined })
      const { feeForPayment } = await import('../services/appfees.js')
      return createPayment(a.orgId, a.mode, input, args.idempotency_key, undefined, { createdBy: actorOf(a), ownOnly: ownOnly(a), applicationFee: await feeForPayment(a, input.amount, input.application_fee_amount) })
    },
  },
  {
    name: 'create_payment_link',
    title: 'Create payment link',
    description: 'Create a payment link: the customer chooses an available method and completes any data the account needs. pix_due_date creates a Pix-only link for a Pix CobV due-date charge. Amount in cents (BRL).',
    inputSchema: obj({
      amount: { type: 'integer', minimum: 1, description: 'Cents. 1990 = R$ 19,90' },
      description: { type: 'string' },
      customer: obj({ name: { type: 'string' }, email: { type: 'string' }, document: { type: 'string', description: 'CPF/CNPJ. If missing, the page asks the customer when the chosen method needs it' }, phone: { type: 'string' } }, ['name']),
      payment_methods: { type: 'array', items: { type: 'string', enum: ['pix', 'card', 'boleto'] }, description: 'Limit the methods offered. Default: every method a connected account takes' },
      pix_due_date: { type: 'string', format: 'date', description: 'Optional Pix CobV due date (YYYY-MM-DD); link will offer Pix only. Asaas QR codes remain valid for up to 12 months after due date; Efí, Inter and Woovi are configured with zero extra days. Woovi requires the customer CPF/CNPJ and full address.' },
      expires_in_minutes: { type: 'integer', minimum: 5 },
      metadata: { type: 'object', additionalProperties: { type: 'string' } },
      idempotency_key: { type: 'string' },
    }, ['amount', 'customer']),
    billingFeature: 'payments',
    run: async (a, args) => {
      const { idempotency_key, ...rest } = args
      const input = createPaymentSchema.parse(rest)
      const { feeForPayment } = await import('../services/appfees.js')
      return createPayment(a.orgId, a.mode, input, idempotency_key, undefined, { createdBy: actorOf(a), ownOnly: ownOnly(a), applicationFee: await feeForPayment(a, input.amount, input.application_fee_amount) })
    },
  },
  {
    name: 'get_payment',
    title: 'Get payment',
    description: 'Retrieve a payment by id (pay_...), including every provider attempt and refunds.',
    inputSchema: obj({ id: { type: 'string' }, sync: { type: 'boolean', description: 'Re-fetch status from the gateway first' } }, ['id']),
    annotations: { readOnlyHint: true },
    run: async (a, { id, sync }) => {
      await reachablePayment(a, id)
      const p = sync ? await syncPayment(a.orgId, id) : await reachablePayment(a, id)
      const attempts = await sql`select provider, status, error, latency_ms, created_at from payment_attempts where payment_id = ${p.id} order by created_at`
      return { ...(await paymentWithCustomer(p)), attempts }
    },
  },
  {
    name: 'simulate_test_payment',
    title: 'Confirm a sandbox payment',
    description: 'Confirm a pending test payment through the Sarah test account or the sandbox endpoint of the account (Asaas, Inter, AbacatePay). Requires a test API key. Other providers must use their own documented sandbox flow.',
    inputSchema: obj({ id: { type: 'string', description: 'pay_... payment id' } }, ['id']),
    run: async (a, { id }) => {
      if (a.mode !== 'test') throw new ApiError(400, 'invalid_request', 'Use uma chave de teste para simular pagamentos.')
      await reachablePayment(a, id)
      return paymentWithCustomer(await simulatePaid(a.orgId, id))
    },
  },
  {
    name: 'list_payments',
    title: 'List payments',
    description: 'List recent payments, newest first. Filter by status, method or provider.',
    inputSchema: obj({
      status: { type: 'string', enum: ['pending', 'processing', 'succeeded', 'failed', 'canceled', 'refunded', 'partially_refunded'] },
      method: { type: 'string', enum: ['pix', 'boleto', 'card'] }, provider: { type: 'string' }, limit: { type: 'integer', minimum: 1, maximum: 100 }, page: { type: 'integer', minimum: 1, maximum: 1000, description: 'Page number, from 1. has_more says if there is a next one.' },
    }),
    annotations: { readOnlyHint: true },
    run: async (a, q) => {
      const pg = mcpPage(q, 20)
      const rows = await sql`
        select * from payments where org_id = ${a.orgId} and mode = ${a.mode} ${ownOnly(a) ? sql`and created_by = ${actorOf(a)}` : sql``}
          ${q.status ? sql`and status = ${q.status}` : sql``} ${q.method ? sql`and method = ${q.method}` : sql``} ${q.provider ? sql`and provider = ${q.provider}` : sql``}
        order by created_at desc, id desc limit ${pg.limit + 1} offset ${pg.offset}`
      return listOf(rows, pg, (p) => serializePayment(p))
    },
  },
  {
    name: 'refund_payment',
    title: 'Refund payment',
    description: 'Refund a succeeded payment fully, or partially when amount (cents) is given. This moves real money in live mode.',
    inputSchema: obj({ id: { type: 'string' }, amount: { type: 'integer' }, reason: { type: 'string' } }, ['id']),
    annotations: { destructiveHint: true },
    run: (a, { id, amount, reason }) => refundPayment(a.orgId, id, amount, reason),
  },
  {
    name: 'record_fulfillment',
    title: 'Record delivery',
    description: 'Record how a paid sale was delivered (shipping tracking, delivered_at, digital access log, invoice). It is the strongest proof if the customer opens a MED (Pix) or chargeback: Sarah puts it in the defense and the dossier. type: physical | digital | service. Dates in ISO 8601.',
    inputSchema: obj({
      id: { type: 'string' }, type: { type: 'string', enum: ['physical', 'digital', 'service'] }, carrier: { type: 'string' }, tracking_code: { type: 'string' }, tracking_url: { type: 'string' },
      delivered_at: { type: 'string' }, delivered_to: { type: 'string' }, access_granted_at: { type: 'string' },
      access_log: { type: 'array', items: { type: 'object', properties: { at: { type: 'string' }, what: { type: 'string' }, ip: { type: 'string' } }, required: ['at', 'what'] } },
      invoice_number: { type: 'string' }, invoice_url: { type: 'string' }, customer_contact: { type: 'string' }, notes: { type: 'string' }, urls: { type: 'array', items: { type: 'string' } },
    }, ['id', 'type']),
    run: async (a, { id, ...input }) => {
      const p = await reachablePayment(a, id)
      const parsed = fulfillmentSchema.safeParse(input)
      if (!parsed.success) throw badRequest(parsed.error.issues[0]?.message ?? 'Confira os dados da entrega.')
      return paymentWithCustomer(await recordFulfillment(p, parsed.data))
    },
  },
  {
    name: 'cancel_payment',
    title: 'Cancel payment',
    description: 'Cancel a payment the customer has not paid yet (pending Pix QR, boleto or card waiting). The QR code or boleto stops working. For paid payments use refund_payment.',
    inputSchema: obj({ id: { type: 'string' } }, ['id']),
    annotations: { destructiveHint: true },
    run: async (a, { id }) => { await reachablePayment(a, id); return paymentWithCustomer(await cancelPayment(a.orgId, id)) },
  },
  {
    name: 'list_subaccounts',
    title: 'List subaccounts',
    description: 'Subaccounts (sellers, partners) registered under the connected accounts of the current mode, with their status. Use their id in create_payment.splits. Only "active" and "pending" ones can receive.',
    inputSchema: obj({ status: { type: 'string', enum: ['pending', 'active', 'refused', 'blocked', 'inactive'] }, limit: { type: 'integer', minimum: 1, maximum: 100 }, page: { type: 'integer', minimum: 1, maximum: 1000, description: 'Page number, from 1. has_more says if there is a next one.' } }),
    annotations: { readOnlyHint: true },
    run: async (a, q) => {
      const pg = mcpPage(q, 50)
      const rows = await sql`select * from subaccounts where org_id = ${a.orgId} and mode = ${a.mode} ${q.status ? sql`and status = ${q.status}` : sql``}
        order by created_at desc, id desc limit ${pg.limit + 1} offset ${pg.offset}`
      return listOf(rows, pg, serializeSubaccount)
    },
  },
  {
    name: 'list_providers',
    title: 'List connected gateways',
    description: 'Connected gateway accounts for the current mode with methods, fees and health.',
    inputSchema: obj({}),
    annotations: { readOnlyHint: true },
    run: async (a) => {
      const rows = await sql`select * from provider_accounts where org_id = ${a.orgId} and environment = ${a.mode === 'live' ? 'production' : 'sandbox'} order by priority`
      return { data: rows.map((r) => serializeAccount(r, env.APP_URL)) }
    },
  },
  {
    name: 'simulate_routing',
    title: 'Simulate routing',
    description: 'Dry-run: which gateway would process a payment of this method and amount, in which failover order, and the estimated fee of each.',
    inputSchema: obj({ method: { type: 'string', enum: ['pix', 'boleto', 'card'] }, amount: { type: 'integer' }, installments: { type: 'integer', minimum: 1, maximum: 21 }, metadata: { type: 'object' } }, ['method', 'amount']),
    annotations: { readOnlyHint: true },
    run: async (a, { method, amount, metadata, installments }) => {
      const d = await decideRoute(a.orgId, a.mode, method, amount, metadata ?? {}, method === 'card' ? installments ?? 1 : 1)
      return {
        rule: d.rule?.name ?? 'default (lowest_cost)', strategy: d.strategy, failover: d.failover,
        order: d.candidates.map((c, i) => `${i + 1}. ${c.account.label} (${c.account.provider}) — fee ${brl(c.estimatedFee)}${c.health.circuitOpen ? ' [circuit open]' : ''}`),
        excluded: d.excluded,
      }
    },
  },
  {
    name: 'create_pix_automatic',
    title: 'Create subscription (Pix Automático or card)',
    description: 'Start a subscription. method "pix_automatic" (default): returns approval.qr_code; the customer scans it in the bank app, pays the first cycle and authorizes the next ones (accounts with Pix Automático, see list_providers; CPF/CNPJ required, some accounts also the full address). method "card" with card_id: charges a card saved in Sarah (see list_cards) now and on every cycle. method "card" without card_id: returns approval.url, a card-only page where the customer types the card and pays the first cycle; the card is saved and the next cycles are charged by Sarah. Cards go through any account that takes saved cards, with failover; failed cycles are retried 3 times, 2 days apart, then the subscription turns past_due.',
    inputSchema: obj({
      method: { type: 'string', enum: ['pix_automatic', 'card'] },
      card_id: { type: 'string', description: 'Optional for method "card": a saved card. Without it the customer types the card on approval.url' },
      customer: obj({ name: { type: 'string' }, document: { type: 'string' }, email: { type: 'string' }, phone: { type: 'string' }, address: { type: 'object' } }, ['name']),
      frequency: { type: 'string', enum: ['weekly', 'monthly', 'quarterly', 'semiannually', 'annually'] },
      amount: { type: 'integer', description: 'Cents per cycle. Omit for a variable amount' },
      first_amount: { type: 'integer', description: 'Cents charged on approval. Defaults to amount' },
      description: { type: 'string' },
      start_date: { type: 'string', description: 'YYYY-MM-DD, defaults to today' },
      end_date: { type: 'string', description: 'YYYY-MM-DD, last cycle. Omit for no end' },
      retry: { type: 'boolean', description: 'Retry a failed cycle (Pix: the bank, up to 3 times in 7 days; card: 3 times, 2 days apart)' },
      provider_account_id: { type: 'string', description: 'Force one connected account. Default: the cheapest able one (card: the routing rules)' },
      metadata: { type: 'object', additionalProperties: { type: 'string' } },
    }, ['customer', 'frequency']),
    billingFeature: 'recurring',
    run: (a, args) => createSubscription(a.orgId, a.mode, createSubscriptionSchema.parse(args)),
  },
  {
    name: 'list_cards',
    title: 'List saved cards',
    description: 'Cards saved in Sarah (card_...): brand, last 4 digits, expiry and customer. Never the number. Filter by customer_id.',
    inputSchema: obj({ customer_id: { type: 'string' }, limit: { type: 'integer', minimum: 1, maximum: 100 }, page: { type: 'integer', minimum: 1, maximum: 1000, description: 'Page number, from 1. has_more says if there is a next one.' } }),
    annotations: { readOnlyHint: true },
    run: (a, q) => listCards(a.orgId, a.mode, { customer_id: q.customer_id, limit: String(q.limit ?? 20), page: q.page && String(q.page) }),
  },
  {
    name: 'list_pix_automatic',
    title: 'List subscriptions',
    description: 'Subscriptions (Pix Automático and card), newest first. status: pending (waiting the customer or the first charge), active, past_due (card cycles kept failing), canceled, refused, expired.',
    inputSchema: obj({ status: { type: 'string', enum: ['pending', 'active', 'past_due', 'canceled', 'refused', 'expired'] }, limit: { type: 'integer', minimum: 1, maximum: 100 }, page: { type: 'integer', minimum: 1, maximum: 1000, description: 'Page number, from 1. has_more says if there is a next one.' } }),
    annotations: { readOnlyHint: true },
    run: (a, q) => listSubscriptions(a.orgId, a.mode, { status: q.status, limit: String(q.limit ?? 20), page: q.page && String(q.page) }),
  },
  {
    name: 'get_pix_automatic',
    title: 'Get subscription',
    description: 'One subscription (sub_..., Pix Automático or card) with the cycles charged so far and, while pending, approval (QR code or link).',
    inputSchema: obj({ id: { type: 'string' } }, ['id']),
    annotations: { readOnlyHint: true },
    run: (a, { id }) => subscriptionDetail(a.orgId, id),
  },
  {
    name: 'charge_pix_automatic',
    title: 'Charge a subscription cycle',
    description: 'Charge a cycle now. Card: the saved card is charged at once (also how a past_due subscription comes back). Pix Automático: creates the next cycle on accounts where Sarah creates the cycles; due_date must be 2 to 10 business days ahead. Fixed amounts are charged automatically; use this for variable amounts.',
    inputSchema: obj({ id: { type: 'string' }, amount: { type: 'integer' }, due_date: { type: 'string', description: 'YYYY-MM-DD' } }, ['id']),
    billingFeature: 'recurring',
    run: (a, { id, ...rest }) => chargeSubscription(a.orgId, id, chargeSchema.parse(rest)),
  },
  {
    name: 'cancel_pix_automatic',
    title: 'Cancel subscription',
    description: 'Cancel a subscription (Pix Automático or card). No further cycles are charged; a pending card link stops working. Confirm with the user first.',
    inputSchema: obj({ id: { type: 'string' } }, ['id']),
    annotations: { destructiveHint: true },
    run: (a, { id }) => cancelSubscription(a.orgId, id),
  },
  {
    name: 'list_disputes',
    title: 'List disputes (MED and chargebacks)',
    description: 'Pix MED requests and card chargebacks reported by the connected accounts. Open ones come first, ordered by deadline (due_at).',
    inputSchema: obj({ status: { type: 'string', enum: ['open', 'under_review', 'won', 'lost', 'canceled'] }, payment_id: { type: 'string' }, limit: { type: 'integer', minimum: 1, maximum: 100 }, page: { type: 'integer', minimum: 1, maximum: 1000, description: 'Page number, from 1. has_more says if there is a next one.' } }),
    annotations: { readOnlyHint: true },
    run: (a, q) => listDisputes(a.orgId, a.mode, { status: q.status, payment_id: q.payment_id, limit: q.limit && String(q.limit), page: q.page && String(q.page) }),
  },
  {
    name: 'submit_dispute_evidence',
    title: 'Answer a dispute',
    description: 'Send the merchant defense for a dispute (dp_...): a short explanation and public links to proof (invoice, delivery, chat). Sarah usually sends one by itself when the dispute arrives (auto_defense in list_disputes). Only accounts with dispute_evidence in list_providers take it by API; each has its own text size and link rules, checked before sending. Confirm the text with the user first.',
    inputSchema: obj({ id: { type: 'string' }, text: { type: 'string' }, urls: { type: 'array', items: { type: 'string' } } }, ['id', 'text']),
    run: (a, { id, ...rest }) => submitEvidence(a.orgId, id, evidenceSchema.parse(rest)),
  },
  {
    name: 'get_dispute_proofs',
    title: 'Proofs of a disputed sale',
    description: 'What Sarah can prove for a dispute (dp_...): each proof (paid, buyer identified, page visit, receipt viewed, delivery...) with ok/missing and a tip, the Central Bank rule that applies to the reason, and the public dossier URL sent with the defense. Use record_fulfillment to add a missing delivery.',
    inputSchema: obj({ id: { type: 'string' } }, ['id']),
    annotations: { readOnlyHint: true },
    run: (a, { id }) => disputeProofs(a.orgId, id),
  },
  {
    name: 'list_customers',
    title: 'List customers',
    description: 'Customers of the current mode, newest first, with how many payments each made and the total paid (cents). q searches name, e-mail, CPF/CNPJ or id.',
    inputSchema: obj({ q: { type: 'string' }, limit: { type: 'integer', minimum: 1, maximum: 100 }, page: { type: 'integer', minimum: 1, maximum: 1000, description: 'Page number, from 1. has_more says if there is a next one.' } }),
    annotations: { readOnlyHint: true },
    run: async (a, q) => {
      const pg = mcpPage(q, 20)
      const search = q.q ? `%${String(q.q).slice(0, 200)}%` : null
      const rows = await sql`
        with page as (
          select * from customers cu where cu.org_id = ${a.orgId} and cu.mode = ${a.mode}
            ${search ? sql`and (cu.name ilike ${search} or cu.email ilike ${search} or cu.document ilike ${search} or cu.id ilike ${search})` : sql``}
          order by cu.created_at desc, cu.id desc limit ${pg.limit + 1} offset ${pg.offset})
        select page.*, t.payments, t.total from page left join lateral (
          select count(*)::int as payments, coalesce(sum(p.amount) filter (where p.status = 'succeeded'), 0)::bigint as total from payments p where p.customer_id = page.id) t on true
        order by page.created_at desc, page.id desc`
      return listOf(rows, pg, (r) => ({ ...r, total: num(r.total), org_id: undefined, provider_refs: undefined }))
    },
  },
  {
    name: 'list_events',
    title: 'List events',
    description: 'The event log (the same objects webhooks deliver), newest first: payment.succeeded, payment.refunded, dispute.created, subscription.activated, payout.paid... Filter by type or payment_id.',
    inputSchema: obj({ type: { type: 'string' }, payment_id: { type: 'string' }, limit: { type: 'integer', minimum: 1, maximum: 100 }, page: { type: 'integer', minimum: 1, maximum: 1000, description: 'Page number, from 1. has_more says if there is a next one.' } }),
    annotations: { readOnlyHint: true },
    run: async (a, q) => {
      const pg = mcpPage(q, 20)
      const rows = await sql`
        select * from events where org_id = ${a.orgId} and (mode = ${a.mode} or mode is null)
          ${q.type ? sql`and type = ${q.type}` : sql``} ${q.payment_id ? sql`and payment_id = ${q.payment_id}` : sql``}
        order by created_at desc, id desc limit ${pg.limit + 1} offset ${pg.offset}`
      return listOf(rows, pg, (e) => ({ ...eventPayload(e), provider: e.provider, payment_id: e.payment_id, created_at: e.created_at }))
    },
  },
  {
    name: 'list_routing_rules',
    title: 'List routing rules',
    description: 'The routing rules in order: conditions (method, amount range, metadata), the accounts each sends to, and failover. Payments that match no rule go by the default strategy. Use simulate_routing to see the result for one sale.',
    inputSchema: obj({}),
    annotations: { readOnlyHint: true },
    run: async (a) => {
      const rows = await sql`select * from routing_rules where org_id = ${a.orgId} order by position, created_at`
      return { data: rows.map((r) => ({ object: 'routing_rule', ...r, org_id: undefined })) }
    },
  },
  {
    name: 'get_overview',
    title: 'Financial overview',
    description: 'Gross volume, fees, net, refunds and approval rate per gateway for the last N days.',
    inputSchema: obj({ days: { type: 'integer', minimum: 1, maximum: 365 } }),
    annotations: { readOnlyHint: true },
    run: async (a, { days = 30 }) => {
      const since = new Date(Date.now() - days * 86400_000)
      const rows = await sql`
        select provider, count(*)::int as count, count(*) filter (where status in ('succeeded','partially_refunded','refunded'))::int as paid,
          coalesce(sum(amount) filter (where status in ('succeeded','partially_refunded','refunded')),0)::bigint as gross,
          coalesce(sum(fee) filter (where status in ('succeeded','partially_refunded','refunded')),0)::bigint as fees,
          coalesce(sum(amount_refunded),0)::bigint as refunded
        from payments where org_id = ${a.orgId} and mode = ${a.mode} and created_at >= ${since} group by provider`
      return {
        days, mode: a.mode,
        providers: rows.map((r) => ({
          provider: r.provider ?? '(unrouted)', payments: r.count, approval_rate: r.count ? `${Math.round((r.paid / r.count) * 100)}%` : '-',
          gross: brl(num(r.gross)), fees: brl(num(r.fees)), refunded: brl(num(r.refunded)), net: brl(Number(r.gross) - Number(r.fees) - Number(r.refunded)),
        })),
      }
    },
  },
  {
    name: 'get_balances',
    title: 'Get account balances',
    description: 'Balance of every connected account in this mode (available, pending, blocked), in cents, and which ones can pay out by API.',
    inputSchema: obj({}),
    annotations: { readOnlyHint: true },
    run: async (a) => ({ data: await balances(a.orgId, a.mode) }),
  },
  {
    name: 'list_payouts',
    title: 'List payouts',
    description: 'Recent payouts (saques and Pix transfers) with status: pending, processing, paid, failed or canceled. "uncertain": true means the account did not confirm and the merchant should check its statement before trying again.',
    inputSchema: obj({ status: { type: 'string', enum: ['pending', 'processing', 'paid', 'failed', 'canceled'] }, limit: { type: 'integer', minimum: 1, maximum: 100 }, page: { type: 'integer', minimum: 1, maximum: 1000, description: 'Page number, from 1. has_more says if there is a next one.' } }),
    annotations: { readOnlyHint: true },
    run: async (a, q) => {
      const pg = mcpPage(q, 20)
      const rows = await sql`select * from payouts where org_id = ${a.orgId} and mode = ${a.mode} ${q.status ? sql`and status = ${q.status}` : sql``}
        order by created_at desc, id desc limit ${pg.limit + 1} offset ${pg.offset}`
      return listOf(rows, pg, serializePayout)
    },
  },
  {
    name: 'run_reconciliation',
    title: 'Run reconciliation',
    description: 'Compare Sarah records with each gateway for the last N days; fixes status drift from missed webhooks and reports fee divergences.',
    inputSchema: obj({ days: { type: 'integer', minimum: 1, maximum: 31 } }),
    billingFeature: 'reconciliation',
    run: async (a, { days = 7 }) => {
      const r = await runReconciliation(a.orgId, new Date(Date.now() - days * 86400_000), new Date())
      return { id: r.id, summary: r.summary, items: (r.items as unknown[]).slice(0, 50) }
    },
  },
]

const rpc = (id: unknown, result: unknown) => ({ jsonrpc: '2.0', id, result })
const rpcError = (id: unknown, code: number, message: string) => ({ jsonrpc: '2.0', id: id ?? null, error: { code, message } })

async function handle(msg: any, auth: AuthCtx) {
  const { id, method, params } = msg ?? {}
  switch (method) {
    case 'initialize': {
      const v = SUPPORTED.includes(params?.protocolVersion) ? params.protocolVersion : SUPPORTED[0]
      return rpc(id, {
        protocolVersion: v,
        capabilities: { tools: { listChanged: false } },
        serverInfo: { name: 'suypay', title: 'Sarah Payments', version: '1.2.0' },
        instructions: `Sarah orchestrates Brazilian payment accounts (${Object.values(providers).filter((p) => p.id !== 'sandbox').map((p) => p.name).join(', ')}). You are acting on organization ${auth.orgId} in ${auth.mode} mode. Amounts are integer cents in BRL; show them to people as R$ 1.234,56. To get paid, create a payment (or a payment link, where the customer picks the method) and share payment_url with the customer. For subscriptions (Pix Automático or card) use create_pix_automatic. Confirm with the user before refunds, cancellations and dispute answers in live mode. Payouts (saques) can be read here but are only sent from the dashboard or the REST API. Error messages are in Portuguese and say what to do.`,
      })
    }
    case 'ping':
      return rpc(id, {})
    case 'tools/list':
      return rpc(id, { tools: tools.filter((t) => allowedForScope(auth, t.name)).map(({ run, ...t }) => t) })
    case 'tools/call': {
      const tool = tools.find((t) => t.name === params?.name && allowedForScope(auth, t.name))
      if (!tool) return rpcError(id, -32602, `Unknown tool ${params?.name}`)
      try {
        if (tool.billingFeature) await requireBillingFeature(auth.orgId, tool.billingFeature)
        const out = await tool.run(auth, params.arguments ?? {})
        return rpc(id, { content: [{ type: 'text', text: JSON.stringify(out, null, 2) }], structuredContent: out, isError: false })
      } catch (e) {
        const message = e instanceof ApiError
          ? `${e.message}${e.extra.code ? ` [${e.extra.code}]` : ''}${e.extra.param ? ` (campo: ${e.extra.param})` : ''}`
          : e instanceof Error && 'issues' in e ? `Invalid arguments: ${(e as any).issues.map((i: any) => `${i.path.join('.')}: ${i.message}`).join('; ')}` : (e as Error).message
        return rpc(id, { content: [{ type: 'text', text: message }], isError: true })
      }
    }
    default:
      if (id === undefined) return null // notification (e.g. notifications/initialized)
      return rpcError(id, -32601, `Method not found: ${method}`)
  }
}

export const mcp = new Hono()

const paths = ['/mcp', '/api/mcp']
for (const p of paths) {
  mcp.post(p, async (c) => {
    const key = c.req.header('authorization')?.replace(/^Bearer\s+/i, '') ?? ''
    const auth = await resolveBearer(key, c.req.header('sarah-mode') ?? c.req.header('suypay-mode')).catch(() => null)
    if (!auth) {
      c.header('WWW-Authenticate', 'Bearer realm="suypay", error="invalid_token"')
      return c.json(rpcError(null, -32001, 'Unauthorized: pass a Sarah API key (suy_...) or an OAuth access token (suy_oat_...) as Authorization: Bearer'), 401)
    }
    let body: any
    try { body = await c.req.json() } catch { return c.json(rpcError(null, -32700, 'Parse error'), 400) }
    if (Array.isArray(body)) {
      const out = (await Promise.all(body.map((m) => handle(m, auth)))).filter(Boolean)
      return out.length ? c.json(out) : c.body(null, 202)
    }
    const out = await handle(body, auth)
    return out ? c.json(out) : c.body(null, 202)
  })
  // Stateless server: no server-initiated SSE stream, no sessions to delete
  mcp.get(p, (c) => c.json(rpcError(null, -32000, 'Method not allowed — use POST'), 405))
  mcp.delete(p, (c) => c.body(null, 405))
}

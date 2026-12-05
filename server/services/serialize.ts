import { createHmac } from 'node:crypto'
import { env } from '../env.js'
import { num } from '../lib/db.js'
import { tokenOf } from '../lib/secrets.js'
import { normalizeBoleto } from '../lib/boleto.js'
import { mtlsWebhookBase, webhookMode } from '../lib/webhook-ingress.js'
import { minimumAmount, neverAccepts } from './routing.js'
import { isWalletPayment } from './wallet-baas.js'

/** Unguessable token for the public payment page, derived from the payment id (nothing to store). */
export const payToken = (paymentId: string) => createHmac('sha256', env.ENCRYPTION_KEY).update(`pay:${paymentId}`).digest('base64url').slice(0, 22)
export const paymentUrl = (paymentId: string) => `${env.CHECKOUT_URL}/${paymentId}?t=${payToken(paymentId)}`
/** The Pix QR code as an image anyone with the link can open (Discord embeds, e-mails, chats) */
export const qrImageUrl = (paymentId: string) => `${env.API_URL}/public/payments/${paymentId}/qr?t=${payToken(paymentId)}`

/** next_action as stored, plus the image URL of an open Pix QR code; a boleto always with its line and its barcode */
export const nextAction = (p: any) => (p.next_action?.type === 'pix_qr' && p.status === 'pending' ? { ...p.next_action, qr_code_url: qrImageUrl(p.id) }
  : p.next_action?.type === 'boleto' ? normalizeBoleto(p.next_action) : p.next_action)

/** What the API shows of an app's fee: its status follows the payment's */
/** The app's fee (services/appfees.ts) */
export function serializeFee(p: any) {
  const f = p.application_fee as { app_id: string; app_name: string; amount: number; provider?: string | null; skipped?: string | null; via?: 'split' | 'pix' | null; transfer?: { payout_id: string | null; status: string } | null } | null
  if (!f) return null
  // by Pix, the fee is collected when its Pix is: until then the sale is paid and the fee on its way
  const sent = f.via !== 'pix' || f.transfer?.status === 'paid'
  const status = f.skipped ? 'skipped'
    : ['succeeded', 'partially_refunded'].includes(p.status) ? (sent ? 'collected' : 'pending')
      : f.via === 'pix' && f.transfer?.status === 'paid' ? 'collected'
      : p.status === 'refunded' ? 'refunded'
        : ['failed', 'canceled'].includes(p.status) ? 'canceled' : 'pending'
  return {
    app: f.app_id, app_name: f.app_name, amount: f.amount, status, provider: f.provider ?? null, skipped_reason: f.skipped ?? null,
    via: f.via ?? (f.provider ? 'split' : null), payout: f.transfer?.payout_id ?? null,
  }
}

export function serializePayment(p: any, customer?: any) {
  return {
    id: p.id,
    object: 'payment',
    mode: p.mode,
    method: p.method,
    status: p.status,
    amount: num(p.amount),
    amount_refunded: num(p.amount_refunded),
    currency: p.currency,
    fee: num(p.fee),
    net: num(p.net),
    description: p.description,
    customer: customer ? serializeCustomer(customer) : p.customer_id,
    provider: p.provider,
    ...(isWalletPayment(p) ? { wallet_baas: { provider: 'asaas' as const, seal_url: env.WALLET_ASAAS_SEAL_URL } } : {}),
    provider_account_id: p.provider_account_id,
    provider_payment_id: p.provider_payment_id,
    routing_rule_id: p.rule_id,
    next_action: nextAction(p),
    pix_due_date: p.pix_due_date ?? null,
    metadata: p.metadata,
    failure_reason: p.failure_reason,
    failure_code: p.failure_code ?? null,
    /** the last refused attempt on a payment link that reopened: { method, code, message (for the buyer), at } */
    last_error: p.last_error ?? null,
    /** a link that offers only these methods; null = every method an account takes */
    payment_methods: p.payment_methods ?? null,
    end_to_end_id: p.end_to_end_id ?? null,
    /** the delivery the merchant reported (tracking, delivered_at, access_log, invoice): proof for disputes */
    fulfillment: p.fulfillment ?? null,
    subscription_id: p.subscription_id ?? null,
    card: p.card_id ?? null,
    /** utm_*, src, sck and ad click ids the sale came with */
    tracking: p.tracking ?? null,
    /** Protection: level (normal, elevated, high) and the signals seen when it was charged; null before that */
    risk: p.risk ? { level: p.risk.level, flags: p.risk.flags ?? [] } : null,
    /** Parts of the amount sent to subaccounts; the main account keeps the rest and pays the fees */
    splits: p.splits ?? [],
    /** The fee of the OAuth app that created it (paid by split to the developer's account); null when there is none */
    application_fee: serializeFee(p),
    /** Page to send to the customer: provider-hosted Pix/boleto when chosen, otherwise Sarah's live payment status and next action. */
    payment_url: p.checkout_url ?? paymentUrl(p.id),
    paid_at: p.paid_at,
    expires_at: p.expires_at,
    created_at: p.created_at,
    updated_at: p.updated_at,
  }
}

export function serializeRefund(r: any) {
  return {
    id: r.id,
    object: 'refund',
    payment_id: r.payment_id,
    amount: num(r.amount),
    status: r.status,
    reason: r.reason,
    /** "suypay": asked through Sarah · "provider": made in the account's own dashboard */
    source: r.source ?? 'suypay',
    provider_refund_id: r.provider_refund_id,
    created_at: r.created_at,
    updated_at: r.updated_at ?? r.created_at,
  }
}

export function serializeCustomer(c: any) {
  return { id: c.id, object: 'customer', name: c.name, email: c.email, document: c.document, phone: c.phone, address: c.address }
}

export function serializeAccount(a: any, _appUrl?: string) {
  const efiPix = a.provider === 'efi' && a.methods?.includes('pix')
  const mode = a.provider === 'efi' && !efiPix ? 'push' : webhookMode(a.provider, a.environment)
  const relay = mtlsWebhookBase(a.provider, a.environment)
  const token = encodeURIComponent(tokenOf(a))
  const webhookUrl = a.provider === 'efi'
    ? efiPix ? mode === 'push' && relay ? `${relay}/webhooks/efi/${a.id}/pix?token=${token}&ignorar=` : null
      : `${env.API_URL}/webhooks/efi/${a.id}?token=${token}`
    : a.provider === 'inter' && a.environment === 'production' && mode === 'polling' ? null
      : `${relay ?? env.API_URL}/webhooks/${a.provider}/${a.id}?token=${token}`
  return {
    id: a.id,
    object: 'provider_account',
    provider: a.provider,
    label: a.label,
    environment: a.environment,
    methods: a.methods,
    fees: a.fees,
    /** Smallest charge per method this account takes now (provider rule, contract, or fee floor); null: the fee takes any amount */
    minimum_amounts: Object.fromEntries((a.methods ?? []).map((m: 'pix' | 'card' | 'boleto') => {
      const min = minimumAmount(a, m)
      return [m, neverAccepts(min) ? { amount: null, source: min.source } : min]
    })),
    priority: a.priority,
    enabled: a.enabled,
    /** Where payment_url sends the customer: "suypay" (Sarah's page) or "provider" (the account's own page) */
    checkout: a.checkout ?? 'suypay',
    pix_automatic_status: a.pix_automatic_status ?? 'unknown',
    webhook_url: webhookUrl,
    webhook_mode: mode,
    created_at: a.created_at,
  }
}

export function serializeSubscription(s: any, customer?: any) {
  return {
    id: s.id,
    object: 'subscription',
    mode: s.mode,
    status: s.status,
    description: s.description,
    amount: num(s.amount),
    first_amount: num(s.first_amount),
    frequency: s.frequency,
    start_date: s.start_date,
    end_date: s.end_date,
    next_charge_date: s.next_charge_date,
    retry: s.retry,
    /** pix_automatic: the customer's bank debits each cycle · card: Sarah charges the saved card on each cycle */
    method: s.method ?? 'pix_automatic',
    card: s.card_id ?? null,
    /** Card: cycles in a row that failed. At the limit the subscription turns past_due */
    failed_attempts: s.failed_attempts ?? 0,
    customer: customer ? serializeCustomer(customer) : s.customer_id,
    provider: s.provider,
    provider_account_id: s.provider_account_id,
    provider_authorization_id: s.provider_authorization_id,
    /** What the customer scans (or opens) to approve the Pix Automático */
    /** Card without a card yet: the payment link (card only) where the customer types the card and pays the first cycle */
    approval: s.status === 'pending' && (s.method !== 'card' || s.approval_url) ? { qr_code: s.qr_code ?? null, qr_code_base64: s.qr_code_base64 ?? null, url: s.approval_url } : null,
    metadata: s.metadata,
    canceled_at: s.canceled_at,
    created_at: s.created_at,
    updated_at: s.updated_at,
  }
}

/** A card from the vault: never the number, only what the buyer would recognize on a receipt */
export function serializeCard(c: any, customer?: any) {
  return {
    id: c.id,
    object: 'card',
    mode: c.mode,
    brand: c.brand,
    last4: c.last4,
    exp_month: c.exp_month,
    exp_year: c.exp_year,
    holder_name: c.holder_name,
    /** The same card number always gives the same fingerprint, across customers */
    fingerprint: c.fingerprint,
    customer: customer ? serializeCustomer(customer) : c.customer_id,
    /** Until when the CVC is still in the vault (1 hour after the buyer typed it): accounts that need it can be used until then */
    cvc_available_until: c.cvc_until && new Date(c.cvc_until).getTime() > Date.now() ? c.cvc_until : null,
    metadata: c.metadata,
    created_at: c.created_at,
  }
}

export function serializeDispute(d: any) {
  return {
    id: d.id,
    object: 'dispute',
    kind: d.kind,
    status: d.status,
    amount: num(d.amount),
    reason: d.reason,
    due_at: d.due_at,
    payment_id: d.payment_id,
    provider: d.provider,
    provider_dispute_id: d.provider_dispute_id,
    evidence: d.evidence,
    evidence_sent_at: d.evidence_sent_at,
    /** The defense the AI wrote for a MED: sent = it went to the account; otherwise a draft (and error, why) */
    /** The defense Sarah wrote (AI, or a template without it): sent = it went to the account; otherwise a draft (and error, why) */
    auto_defense: d.auto_defense && (!d.auto_defense.pending || d.auto_defense.contest) ? {
      text: d.auto_defense.text ?? null, urls: d.auto_defense.urls ?? [], sent: !!d.auto_defense.sent, error: d.auto_defense.error ?? null, note: d.auto_defense.reason ?? null,
      ground: d.auto_defense.ground ?? null, by: d.auto_defense.model === 'template' ? 'template' : d.auto_defense.model ? 'ai' : null, at: d.auto_defense.at,
      /** a lost MED: the contest to send to the account within 80 days of the return (IN BCB 766/2026) */
      contest: d.auto_defense.contest ?? null,
    } : null,
    created_at: d.created_at,
    updated_at: d.updated_at,
  }
}

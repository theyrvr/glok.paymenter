/**
 * Pure rules for the platform's own billing ledger. These values help the
 * operator reconcile what the processor reported; they are never an
 * assessment, tax calculation, or declaration.
 */
export const DEFAULT_ASAAS_FEE_BPS = 199

export type PlatformBillingPaymentStatus =
  | 'pending'
  | 'confirmed'
  | 'received'
  | 'overdue'
  | 'refused'
  | 'refunded'
  | 'chargeback'

export type FeeSource = 'reported' | 'configured'

/** Provider amounts are BRL decimals; our database and APIs keep integer cents. */
export function centsOf(value: unknown): number | null {
  if (typeof value === 'number') {
    if (!Number.isFinite(value) || value < 0 || value > 99_999_999) return null
    return Math.round(value * 100)
  }
  if (typeof value !== 'string' || !/^\d{1,8}(?:[.,]\d{1,2})?$/.test(value.trim())) return null
  const [whole, fraction = ''] = value.trim().replace(',', '.').split('.')
  const cents = Number(whole) * 100 + Number((fraction + '00').slice(0, 2))
  return Number.isSafeInteger(cents) ? cents : null
}

export function boundedBps(value: unknown, fallback = DEFAULT_ASAAS_FEE_BPS) {
  return Number.isInteger(value) && Number(value) >= 0 && Number(value) <= 10_000 ? Number(value) : fallback
}

export function estimatedFee(gross: number, feeBps = DEFAULT_ASAAS_FEE_BPS) {
  if (!Number.isSafeInteger(gross) || gross < 0) throw new Error('gross must be a non-negative integer in cents')
  return Math.round(gross * boundedBps(feeBps) / 10_000)
}

/**
 * Prefer the processor's net amount whenever it is present and sensible. The
 * 1.99% default is deliberately a configured planning estimate, never a claim
 * about a customer's contractual Asaas rate.
 */
export function platformBillingAmounts(input: { gross: number; reportedNet?: number | null; feeBps?: number }) {
  const reportedNet: number | null = typeof input.reportedNet === 'number' && Number.isSafeInteger(input.reportedNet)
    ? input.reportedNet
    : null
  if (reportedNet !== null && reportedNet >= 0 && reportedNet <= input.gross) {
    return { fee: input.gross - reportedNet, net: reportedNet, fee_source: 'reported' as const satisfies FeeSource }
  }
  const fee = estimatedFee(input.gross, input.feeBps)
  return { fee, net: input.gross - fee, fee_source: 'configured' as const satisfies FeeSource }
}

const PAYMENT_STATUS: Record<string, PlatformBillingPaymentStatus> = {
  PAYMENT_CREATED: 'pending',
  PAYMENT_AWAITING_RISK_ANALYSIS: 'pending',
  PAYMENT_AUTHORIZED: 'pending',
  PAYMENT_CONFIRMED: 'confirmed',
  PAYMENT_RECEIVED: 'received',
  PAYMENT_OVERDUE: 'overdue',
  PAYMENT_CREDIT_CARD_CAPTURE_REFUSED: 'refused',
  PAYMENT_REPROVED_BY_RISK_ANALYSIS: 'refused',
  PAYMENT_REFUNDED: 'refunded',
  PAYMENT_PARTIALLY_REFUNDED: 'refunded',
  PAYMENT_CHARGEBACK_REQUESTED: 'chargeback',
  PAYMENT_CHARGEBACK_DISPUTE: 'chargeback',
  PAYMENT_AWAITING_CHARGEBACK_REVERSAL: 'chargeback',
  PAYMENT_RESTORED: 'confirmed',
}

export function platformBillingPaymentStatus(event: unknown): PlatformBillingPaymentStatus | null {
  return typeof event === 'string' ? PAYMENT_STATUS[event] ?? null : null
}

const STATUS_WEIGHT: Record<PlatformBillingPaymentStatus, number> = {
  pending: 0,
  confirmed: 1,
  overdue: 1,
  refused: 2,
  received: 3,
  refunded: 4,
  chargeback: 5,
}

/**
 * A safe fallback when an older row has no provider event timestamp. Normal
 * webhook ingestion orders by `dateCreated`; a chargeback reversal is allowed
 * only by that newer timestamp, not by this fallback.
 */
export function mergePlatformBillingStatus(current: PlatformBillingPaymentStatus | null | undefined, incoming: PlatformBillingPaymentStatus) {
  if (!current) return incoming
  return STATUS_WEIGHT[incoming] >= STATUS_WEIGHT[current] ? incoming : current
}

export function canPrepareNfse(status: PlatformBillingPaymentStatus) {
  return status === 'confirmed' || status === 'received'
}

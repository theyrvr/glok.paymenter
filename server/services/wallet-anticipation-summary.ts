import { ApiError } from '../lib/errors.js'
import { ProviderError } from '../providers/types.js'

export type WalletAnticipationPayment = {
  id: string
  provider_payment_id: string
  amount: number | null
}

export type WalletAnticipationSimulation = {
  payment_id: string
  provider_payment_id: string
  total_amount: number | null
  net_amount: number | null
  value: number | null
  fee: number | null
  anticipation_days: number | null
  anticipation_date: string | null
  due_date: string | null
  documentation_required: boolean
  requested: false
}

type Parsed<T> = { valid: true; value: T | null } | { valid: false }

const MAX_REAIS = 99_999_999

const object = (value: unknown): Record<string, unknown> | null =>
  value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : null

function cents(value: unknown): number | null {
  if (typeof value === 'number') {
    if (!Number.isFinite(value) || value < 0 || value > MAX_REAIS) return null
    const result = Math.round(value * 100)
    return Number.isSafeInteger(result) ? result : null
  }
  if (typeof value !== 'string' || !/^\d{1,8}(?:[.,]\d{1,2})?$/.test(value.trim())) return null
  const [whole, fraction = ''] = value.trim().replace(',', '.').split('.')
  const result = Number(whole) * 100 + Number((fraction + '00').slice(0, 2))
  return Number.isSafeInteger(result) ? result : null
}

function optionalCents(value: unknown): Parsed<number> {
  if (value === undefined || value === null) return { valid: true, value: null }
  const amount = cents(value)
  return amount === null ? { valid: false } : { valid: true, value: amount }
}

function optionalDate(value: unknown): Parsed<string> {
  if (value === undefined || value === null) return { valid: true, value: null }
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return { valid: false }
  const parsed = new Date(`${value}T00:00:00.000Z`)
  return Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== value
    ? { valid: false }
    : { valid: true, value }
}

function optionalDays(value: unknown): Parsed<number> {
  if (value === undefined || value === null) return { valid: true, value: null }
  return typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= 36_600
    ? { valid: true, value }
    : { valid: false }
}

/**
 * An ineligible local receivable is a reviewable condition, while timeouts,
 * credentials and server errors remain provider failures. The provider's raw
 * error is deliberately not passed to the dashboard.
 */
export function walletAnticipationEligibilityError(error: unknown) {
  if (error instanceof ProviderError && [400, 404, 422].includes(error.status ?? 0)) {
    return new ApiError(409, 'conflict', 'O Asaas não disponibilizou uma simulação para este recebível. Confira a elegibilidade no painel da instituição antes de qualquer pedido.', { code: 'anticipation_simulation_unavailable' })
  }
  return null
}

/**
 * Convert Asaas's simulation answer into the API's integer-cent convention.
 * Invalid or mismatched answers are rejected instead of presenting another
 * payment's conditions as this receivable's simulation.
 */
export function summarizeWalletAnticipationSimulation(
  response: unknown,
  payment: WalletAnticipationPayment,
): WalletAnticipationSimulation | null {
  const remote = object(response)
  if (!remote || typeof remote.isDocumentationRequired !== 'boolean') return null
  if (remote.payment !== undefined && remote.payment !== payment.provider_payment_id) return null

  const total = optionalCents(remote.totalValue)
  const net = optionalCents(remote.netValue)
  const value = optionalCents(remote.value)
  const fee = optionalCents(remote.fee)
  const anticipationDate = optionalDate(remote.anticipationDate)
  const dueDate = optionalDate(remote.dueDate)
  const days = optionalDays(remote.anticipationDays)
  if (!total.valid || !net.valid || !value.valid || !fee.valid || !anticipationDate.valid || !dueDate.valid || !days.valid) return null

  const totalAmount = total.value ?? payment.amount
  // A successful simulation must say both what the business receives and the
  // fee. Otherwise the dashboard would make an incomplete answer look like a
  // usable proposal.
  if (totalAmount === null || (net.value === null && value.value === null) || fee.value === null) return null
  return {
    payment_id: payment.id,
    provider_payment_id: payment.provider_payment_id,
    total_amount: totalAmount,
    net_amount: net.value,
    value: value.value,
    fee: fee.value,
    anticipation_days: days.value,
    anticipation_date: anticipationDate.value,
    due_date: dueDate.value,
    documentation_required: remote.isDocumentationRequired,
    requested: false,
  }
}

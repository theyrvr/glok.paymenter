export type WalletWebhookSummary = {
  provider_event: string
  provider_account_id: string | null
  provider_payment_id: string | null
  provider_transfer_id: string | null
  amount: number | null
  reason: string | null
  occurred_at: string | null
}

const object = (value: unknown): Record<string, unknown> | null =>
  value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : null

const text = (value: unknown, max = 255) =>
  typeof value === 'string' && value.trim() && value.length <= max ? value.trim() : null

const cents = (value: unknown) => {
  if (typeof value === 'number') {
    if (!Number.isFinite(value) || value < 0 || value > 99_999_999) return null
    const amount = Math.round(value * 100)
    return Number.isSafeInteger(amount) ? amount : null
  }
  if (typeof value !== 'string' || !/^\d{1,8}(?:[.,]\d{1,2})?$/.test(value.trim())) return null
  const [whole, fraction = ''] = value.trim().replace(',', '.').split('.')
  const amount = Number(whole) * 100 + Number((fraction + '00').slice(0, 2))
  return Number.isSafeInteger(amount) ? amount : null
}

const timestamp = (value: unknown) => {
  if (typeof value !== 'string' || value.length > 80) return null
  const parsed = new Date(value)
  return Number.isNaN(parsed.getTime()) ? null : parsed
}

const safeReason = (value: unknown) => {
  const valueText = text(value, 120)
  return valueText && /^[A-Za-z0-9_ -]+$/.test(valueText) ? valueText.toUpperCase() : 'PROVIDER_BLOCK'
}

/**
 * Asaas calls this object `balanceData` for BALANCE_VALUE_* events. `balance`
 * remains as a backwards-compatible fallback for prior payload versions.
 */
export function summarizeWalletWebhook(input: Record<string, unknown>, event: string): WalletWebhookSummary {
  const account = object(input.account)
  const payment = object(input.payment)
  const transfer = object(input.transfer)
  const balance = object(input.balanceData) ?? object(input.balance)
  const providerAccountId = text(
    account?.id ?? input.accountId ?? payment?.accountId ?? transfer?.accountId,
    160,
  )
  const providerPaymentId = text(payment?.id ?? input.paymentId ?? balance?.paymentId, 160)
  const providerTransferId = text(transfer?.id ?? input.transferId ?? balance?.transferId, 160)
  const amount = cents(balance?.value ?? balance?.amount ?? input.value ?? input.amount)
  const when = timestamp(input.dateCreated ?? input.createdAt ?? input.eventDate ?? balance?.date)
  return {
    provider_event: event,
    provider_account_id: providerAccountId,
    provider_payment_id: providerPaymentId,
    provider_transfer_id: providerTransferId,
    amount,
    reason: safeReason(balance?.type ?? balance?.reason ?? input.reason ?? input.blockReason),
    occurred_at: when?.toISOString() ?? null,
  }
}

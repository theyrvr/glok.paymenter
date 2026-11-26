import { ApiError, notFound } from '../lib/errors.js'
import { num, sql } from '../lib/db.js'
import { id } from '../lib/ids.js'
import { keyset, listOf, pageOf } from '../lib/page.js'
import { FISCAL_CAPABILITIES, fiscalCapabilityFor } from './fiscal-capabilities.js'
import { auditPlatform } from './platform-audit.js'
import {
  canPrepareNfse,
  centsOf,
  estimatedFee,
  mergePlatformBillingStatus,
  platformBillingAmounts,
  platformBillingPaymentStatus,
  type PlatformBillingPaymentStatus,
} from './platform-finance-state.js'

type SettingsRow = {
  id: string
  asaas_fee_bps: number
  tax_reserve_bps: number | null
  fiscal_enabled: boolean
  tax_regime: 'simples_nacional'
  legal_name: string | null
  legal_document: string | null
  municipal_service_id: string | null
  municipal_service_code: string | null
  municipal_service_name: string | null
  fiscal_description: string | null
  updated_at: Date | string
}

type BillingSubscription = {
  id: string
  org_id: string
  plan: string
  asaas_subscription_id: string | null
  external_reference: string | null
}

type PlatformBillingPayment = {
  id: string
  provider_status: PlatformBillingPaymentStatus
  gross_amount: bigint | number
  fee_amount: bigint | number
  net_amount: bigint | number
  fee_source: 'reported' | 'configured'
  last_provider_event_id: string | null
  last_provider_event_at: Date | string | null
}

const text = (value: unknown, max = 500) => typeof value === 'string' && value.trim() ? value.trim().slice(0, max) : null
const calendarDate = (value: unknown) => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : null
const instant = (value: unknown) => {
  if (typeof value !== 'string' || value.length > 80) return null
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? null : date
}

function issuerReady(row: Pick<SettingsRow, 'fiscal_enabled' | 'legal_name' | 'legal_document' | 'municipal_service_id' | 'municipal_service_code' | 'municipal_service_name' | 'fiscal_description'>) {
  return row.fiscal_enabled
    && !!row.legal_name
    && !!row.legal_document
    && !!row.fiscal_description
    && (!!row.municipal_service_id || (!!row.municipal_service_code && !!row.municipal_service_name))
}

function serializeSettings(row: SettingsRow) {
  return {
    asaas_fee_bps: Number(row.asaas_fee_bps),
    tax_reserve_bps: row.tax_reserve_bps === null ? null : Number(row.tax_reserve_bps),
    fiscal_enabled: row.fiscal_enabled,
    tax_regime: row.tax_regime,
    legal_name: row.legal_name,
    legal_document: row.legal_document,
    municipal_service_id: row.municipal_service_id,
    municipal_service_code: row.municipal_service_code,
    municipal_service_name: row.municipal_service_name,
    fiscal_description: row.fiscal_description,
    issue_ready: issuerReady(row),
    updated_at: row.updated_at,
  }
}

async function ensureSettings() {
  await sql`insert into platform_finance_settings (id) values ('primary') on conflict (id) do nothing`
  const [row] = await sql<SettingsRow[]>`select * from platform_finance_settings where id = 'primary'`
  if (!row) throw new Error('platform finance settings missing')
  return row
}

export async function platformFinanceSettings() {
  return serializeSettings(await ensureSettings())
}

export type PlatformFinanceSettingsPatch = {
  asaas_fee_bps?: number
  tax_reserve_bps?: number | null
  fiscal_enabled?: boolean
  legal_name?: string | null
  legal_document?: string | null
  municipal_service_id?: string | null
  municipal_service_code?: string | null
  municipal_service_name?: string | null
  fiscal_description?: string | null
}

export async function updatePlatformFinanceSettings(patch: PlatformFinanceSettingsPatch, actorUserId: string) {
  await ensureSettings()
  const keys = Object.keys(patch) as (keyof PlatformFinanceSettingsPatch)[]
  if (!keys.length) return platformFinanceSettings()
  const result = await sql.begin(async (tx) => {
    const [before] = await tx<SettingsRow[]>`select * from platform_finance_settings where id = 'primary' for update`
    const [updated] = await tx<SettingsRow[]>`
      update platform_finance_settings
      set ${tx(patch)}, updated_by = ${actorUserId}, updated_at = now()
      where id = 'primary'
      returning *`
    await auditPlatform(tx, {
      action: 'platform_finance.settings_updated',
      actorUserId,
      targetType: 'platform_finance_settings',
      targetId: 'primary',
      detail: {
        fields: keys.join(','),
        fiscal_enabled: updated.fiscal_enabled,
        issue_ready: issuerReady(updated),
        previous_issue_ready: issuerReady(before),
      },
    })
    return updated
  })
  return serializeSettings(result)
}

/**
 * Webhook ingestion only accepts payments linked to a local billing
 * subscription. A broad webhook on the same Asaas account must never turn an
 * unrelated payer's data into an internal platform ledger record.
 */
export async function recordPlatformBillingWebhookEvent(event: unknown) {
  const input = event && typeof event === 'object' ? event as Record<string, unknown> : null
  const eventName = text(input?.event, 100)
  const eventId = text(input?.id, 255)
  const status = platformBillingPaymentStatus(eventName)
  const payment = input?.payment && typeof input.payment === 'object' ? input.payment as Record<string, unknown> : null
  const asaasPaymentId = text(payment?.id, 160)
  if (!status || !payment || !asaasPaymentId) return { recorded: false }

  const subscriptionId = text(payment.subscription, 160)
  const reference = text(payment.externalReference, 160)
  const [subscription] = await sql<BillingSubscription[]>`
    select id, org_id, plan, asaas_subscription_id, external_reference
    from billing_subscriptions
    where (${subscriptionId} is not null and asaas_subscription_id = ${subscriptionId})
       or (${reference} is not null and external_reference = ${reference})
    order by created_at desc
    limit 1`
  if (!subscription) return { recorded: false }

  const gross = centsOf(payment.value)
  if (gross === null || gross <= 0) return { recorded: false }
  const reportedNet = centsOf(payment.netValue)
  const settings = await ensureSettings()
  const amounts = platformBillingAmounts({ gross, reportedNet, feeBps: settings.asaas_fee_bps })
  const paidAt = instant(payment.paymentDate) ?? instant(payment.confirmedDate) ?? instant(payment.clientPaymentDate)
  const dueDate = calendarDate(payment.dueDate)
  const providerEventAt = instant(input?.dateCreated)

  const record = await sql.begin(async (tx) => {
    const [existing] = await tx<PlatformBillingPayment[]>`
      select * from platform_billing_payments where asaas_payment_id = ${asaasPaymentId} for update`
    const lastAt = existing?.last_provider_event_at ? new Date(existing.last_provider_event_at) : null
    // Equal timestamps do not establish a trustworthy order. In that case,
    // keep the monotonic fallback below instead of allowing a delayed event to
    // move a payment backwards (for example, received -> confirmed).
    const appliesEvent = !existing || (!!lastAt && !!providerEventAt && providerEventAt > lastAt)
    // The provider's event timestamp is authoritative. If an old row predates
    // timestamp storage, use the conservative ordering fallback instead.
    const providerStatus = appliesEvent
      ? status
      : mergePlatformBillingStatus(existing?.provider_status, status)
    // A reported net value improves an earlier planning estimate even when an
    // event is too old (or tied) to change the lifecycle state.
    const improvesEstimate = !!existing
      && existing.fee_source === 'configured'
      && amounts.fee_source === 'reported'
      && num(existing.gross_amount) === gross
    const keepExistingAmounts = (!!existing && !appliesEvent && !improvesEstimate)
      || existing?.fee_source === 'reported' && amounts.fee_source === 'configured'
    const paymentRow = existing
      ? (await tx<PlatformBillingPayment[]>`
          update platform_billing_payments
          set billing_subscription_id = ${subscription.id}, org_id = ${subscription.org_id},
              provider_status = ${providerStatus},
              gross_amount = ${keepExistingAmounts ? num(existing.gross_amount)! : gross},
              fee_amount = ${keepExistingAmounts ? num(existing.fee_amount)! : amounts.fee},
              net_amount = ${keepExistingAmounts ? num(existing.net_amount)! : amounts.net},
              fee_source = ${keepExistingAmounts ? existing.fee_source : amounts.fee_source},
              due_date = coalesce(${dueDate}, due_date),
              paid_at = coalesce(paid_at, ${paidAt}),
               last_provider_event_id = case when ${appliesEvent} or last_provider_event_at is null then coalesce(${eventId}, last_provider_event_id) else last_provider_event_id end,
               last_provider_event_at = case when ${appliesEvent} or last_provider_event_at is null then coalesce(${providerEventAt}, last_provider_event_at) else last_provider_event_at end,
              updated_at = now()
          where id = ${existing.id}
          returning *`)[0]
      : (await tx<PlatformBillingPayment[]>`
          insert into platform_billing_payments
            (id, billing_subscription_id, org_id, asaas_payment_id, provider_status, gross_amount, fee_amount, net_amount, fee_source, due_date, paid_at, last_provider_event_id, last_provider_event_at)
          values
            (${id('pbp')}, ${subscription.id}, ${subscription.org_id}, ${asaasPaymentId}, ${providerStatus}, ${gross}, ${amounts.fee}, ${amounts.net}, ${amounts.fee_source}, ${dueDate}, ${paidAt}, ${eventId}, ${providerEventAt})
          returning *`)[0]

    if (canPrepareNfse(providerStatus)) {
      const description = settings.fiscal_description ?? `Uso da plataforma Sarah — plano ${subscription.plan}`
      const invoiceStatus = issuerReady(settings) ? 'review' : 'draft'
      await tx`
        insert into platform_fiscal_invoices (id, billing_payment_id, provider, document_type, status, amount, description)
        values (${id('pfi')}, ${paymentRow.id}, 'asaas', 'nfse', ${invoiceStatus}, ${gross}, ${description})
        on conflict (billing_payment_id) do nothing`
    }
    if (providerStatus === 'refunded' || providerStatus === 'chargeback') {
      await tx`
        update platform_fiscal_invoices
        set refund_review_required = true, updated_at = now()
        where billing_payment_id = ${paymentRow.id}`
    }
    return paymentRow
  })
  return { recorded: true, id: record.id }
}

function financialRow(row: any) {
  return {
    id: row.id,
    billing_subscription_id: row.billing_subscription_id,
    asaas_payment_id: row.asaas_payment_id,
    plan: row.plan,
    organization: row.organization_name ? { id: row.org_id, name: row.organization_name } : null,
    status: row.provider_status,
    gross_amount: num(row.gross_amount),
    fee_amount: num(row.fee_amount),
    net_amount: num(row.net_amount),
    fee_source: row.fee_source,
    due_date: row.due_date,
    paid_at: row.paid_at,
    created_at: row.created_at,
  }
}

export async function listPlatformBillingPayments(query: Record<string, string | undefined>) {
  const pg = pageOf(query, { def: 30 })
  const rows = await sql`
    select p.*, s.plan, o.name as organization_name
    from platform_billing_payments p
    left join billing_subscriptions s on s.id = p.billing_subscription_id
    left join organizations o on o.id = p.org_id
    where true ${keyset(pg, 'platform_billing_payments', 'p')}
    order by p.created_at desc, p.id desc
    limit ${pg.limit + 1} offset ${pg.offset}`
  return listOf(rows, pg, financialRow)
}

function fiscalInvoiceRow(row: any) {
  return {
    id: row.id,
    billing_payment_id: row.billing_payment_id,
    status: row.status,
    amount: num(row.amount),
    description: row.description,
    provider: row.provider,
    provider_invoice_id: row.provider_invoice_id,
    provider_number: row.provider_number,
    document_url: row.document_url,
    last_error: row.last_error,
    requested_at: row.requested_at,
    submitted_at: row.submitted_at,
    authorized_at: row.authorized_at,
    refund_review_required: row.refund_review_required,
    created_at: row.created_at,
    payment: row.asaas_payment_id ? {
      id: row.asaas_payment_id,
      status: row.provider_status,
      gross_amount: num(row.gross_amount),
      net_amount: num(row.net_amount),
    } : null,
    organization: row.organization_name ? { id: row.org_id, name: row.organization_name } : null,
  }
}

export async function listPlatformFiscalInvoices(query: Record<string, string | undefined>) {
  const pg = pageOf(query, { def: 30 })
  const rows = await sql`
    select f.*, p.asaas_payment_id, p.provider_status, p.gross_amount, p.net_amount, p.org_id, o.name as organization_name
    from platform_fiscal_invoices f
    left join platform_billing_payments p on p.id = f.billing_payment_id
    left join organizations o on o.id = p.org_id
    where true ${keyset(pg, 'platform_fiscal_invoices', 'f')}
    order by f.created_at desc, f.id desc
    limit ${pg.limit + 1} offset ${pg.offset}`
  return listOf(rows, pg, fiscalInvoiceRow)
}

export async function platformFinanceOverview(days = 30) {
  const safeDays = Number.isInteger(days) && days >= 1 && days <= 366 ? days : 30
  const start = new Date(Date.now() - safeDays * 86400_000)
  const settings = await ensureSettings()
  const [billingTotals, invoiceTotals, funnel, providerRows] = await Promise.all([
    sql`
      select
        count(*) filter (where provider_status in ('confirmed','received'))::int as confirmed_count,
        count(*) filter (where provider_status = 'received')::int as received_count,
        count(*) filter (where fee_source = 'configured' and provider_status in ('confirmed','received'))::int as estimated_fee_count,
        coalesce(sum(gross_amount) filter (where provider_status in ('confirmed','received')), 0)::bigint as gross,
        coalesce(sum(fee_amount) filter (where provider_status in ('confirmed','received')), 0)::bigint as fees,
        coalesce(sum(net_amount) filter (where provider_status in ('confirmed','received')), 0)::bigint as net
      from platform_billing_payments where created_at >= ${start}`,
    sql`
      select status, count(*)::int as count
      from platform_fiscal_invoices where created_at >= ${start}
      group by status`,
    sql`
      select
        count(*)::int as created,
        count(*) filter (where status in ('checkout_created','scheduled','active','past_due','canceled'))::int as checkout_opened,
        count(*) filter (where status in ('scheduled','active','past_due','canceled'))::int as payment_confirmed
      from billing_subscriptions where created_at >= ${start}`,
    sql`
      select provider, count(*)::int as payments,
        coalesce(sum(amount) filter (where status in ('succeeded','partially_refunded','refunded')), 0)::bigint as gross,
        coalesce(sum(fee) filter (where status in ('succeeded','partially_refunded','refunded')), 0)::bigint as fees,
        coalesce(sum(net) filter (where status in ('succeeded','partially_refunded','refunded')), 0)::bigint as net,
        count(distinct org_id)::int as organizations
      from payments
      where mode = 'live' and created_at >= ${start} and provider is not null
      group by provider order by gross desc`,
  ])
  const billing = billingTotals[0]
  const gross = num(billing.gross) ?? 0
  const invoiceCounts = Object.fromEntries(invoiceTotals.map((row: any) => [row.status, row.count]))
  return {
    period_days: safeDays,
    as_of: new Date().toISOString(),
    settings: serializeSettings(settings),
    billing: {
      confirmed_count: billing.confirmed_count,
      received_count: billing.received_count,
      estimated_fee_count: billing.estimated_fee_count,
      gross_amount: gross,
      fee_amount: num(billing.fees) ?? 0,
      net_amount: num(billing.net) ?? 0,
      tax_reserve_amount: settings.tax_reserve_bps === null ? null : estimatedFee(gross, settings.tax_reserve_bps),
      tax_reserve_bps: settings.tax_reserve_bps,
    },
    billing_funnel: {
      created: funnel[0].created,
      checkout_opened: funnel[0].checkout_opened,
      payment_confirmed: funnel[0].payment_confirmed,
    },
    invoices: {
      draft: invoiceCounts.draft ?? 0,
      review: invoiceCounts.review ?? 0,
      issuing: invoiceCounts.issuing ?? 0,
      submitted: invoiceCounts.submitted ?? 0,
      authorized: invoiceCounts.authorized ?? 0,
      error: invoiceCounts.error ?? 0,
      refund_review: invoiceCounts.refund_review ?? 0,
    },
    gateways: providerRows.map((row: any) => ({
      provider: row.provider,
      payments: row.payments,
      organizations: row.organizations,
      gross_amount: num(row.gross) ?? 0,
      fee_amount: num(row.fees) ?? 0,
      net_amount: num(row.net) ?? 0,
      fiscal: fiscalCapabilityFor(row.provider),
    })),
  }
}

export function fiscalGatewayCapabilities() {
  return { reviewed_on: '2026-11-26', data: FISCAL_CAPABILITIES }
}

function csv(value: unknown) {
  const text = value === null || value === undefined ? '' : String(value)
  const safe = /^[=+\-@]/.test(text) ? `'${text}` : text
  return `"${safe.replace(/"/g, '""')}"`
}

export async function platformOperationalCsv(from: Date, to: Date) {
  const rows = await sql`
    select p.*, s.plan, f.status as fiscal_status, f.provider_number, f.provider_invoice_id
    from platform_billing_payments p
    left join billing_subscriptions s on s.id = p.billing_subscription_id
    left join platform_fiscal_invoices f on f.billing_payment_id = p.id
    where p.created_at >= ${from} and p.created_at < ${to}
    order by p.created_at asc, p.id asc
    limit 20001`
  if (rows.length > 20_000) {
    throw new ApiError(400, 'invalid_request', 'Esse período tem mais de 20.000 lançamentos. Escolha um intervalo menor para exportar tudo.')
  }
  const headers = [
    'schema_version', 'period_start', 'period_end', 'payment_id', 'asaas_payment_id', 'subscription_id', 'plan',
    'payment_status', 'gross_cents', 'fee_cents', 'net_cents', 'fee_source', 'due_date', 'paid_at',
    'fiscal_status', 'fiscal_number', 'fiscal_provider_id', 'created_at',
  ]
  const lines = [headers.map(csv).join(',')]
  for (const row of rows) {
    lines.push([
      '1', from.toISOString(), to.toISOString(), row.id, row.asaas_payment_id, row.billing_subscription_id, row.plan,
      row.provider_status, num(row.gross_amount), num(row.fee_amount), num(row.net_amount), row.fee_source,
      row.due_date, row.paid_at, row.fiscal_status, row.provider_number, row.provider_invoice_id, row.created_at,
    ].map(csv).join(','))
  }
  return lines.join('\r\n')
}

export async function fiscalInvoiceForIssue(invoiceId: string) {
  const [invoice] = await sql`
    select f.*, p.asaas_payment_id, p.provider_status, p.gross_amount
    from platform_fiscal_invoices f
    join platform_billing_payments p on p.id = f.billing_payment_id
    where f.id = ${invoiceId}`
  if (!invoice) throw notFound('Nota fiscal')
  return invoice
}

/** A later invoice event is the only path that upgrades `submitted` to `authorized`. */
export async function recordPlatformFiscalWebhookEvent(event: unknown) {
  const input = event && typeof event === 'object' ? event as Record<string, unknown> : null
  const eventName = text(input?.event, 100)
  if (![
    'INVOICE_CREATED', 'INVOICE_UPDATED', 'INVOICE_SYNCHRONIZED', 'INVOICE_AUTHORIZED',
    'INVOICE_PROCESSING_CANCELLATION', 'INVOICE_CANCELED', 'INVOICE_CANCELLATION_DENIED', 'INVOICE_ERROR',
  ].includes(eventName ?? '')) return { recorded: false }
  const source = input?.invoice && typeof input.invoice === 'object' ? input.invoice as Record<string, unknown> : null
  if (!source) return { recorded: false }
  const providerInvoiceId = text(source.id, 160)
  const paymentId = text(source.payment, 160)
  if (!providerInvoiceId && !paymentId) return { recorded: false }
  const status = eventName === 'INVOICE_AUTHORIZED' ? 'authorized'
    : eventName === 'INVOICE_ERROR' ? 'error'
      : eventName === 'INVOICE_PROCESSING_CANCELLATION' ? 'cancellation_pending'
        : eventName === 'INVOICE_CANCELED' ? 'canceled'
          : eventName === 'INVOICE_CANCELLATION_DENIED' ? 'cancellation_denied'
            : 'submitted'
  const number = text(source.invoiceNumber ?? source.number, 160)
  const url = text(source.invoiceUrl ?? source.url, 1000)
  const safeUrl = url && /^https:\/\//i.test(url) ? url : null
  const [updated] = await sql`
    update platform_fiscal_invoices f
    set provider_invoice_id = coalesce(f.provider_invoice_id, ${providerInvoiceId}),
        provider_number = coalesce(${number}, f.provider_number),
        document_url = coalesce(${safeUrl}, f.document_url),
        status = ${status},
        last_error = case when ${status} = 'error' then 'A emissora informou uma pendência. Revise a nota antes de tentar outra vez.' else null end,
        authorized_at = case when ${status} = 'authorized' then coalesce(f.authorized_at, now()) else f.authorized_at end,
        updated_at = now()
    from platform_billing_payments p
    where f.billing_payment_id = p.id
      and (f.provider_invoice_id = ${providerInvoiceId} or p.asaas_payment_id = ${paymentId})
    returning f.id`
  return { recorded: !!updated, id: updated?.id ?? null }
}

import { METHOD_LABEL, money, relative } from '../lib/format'
import { Button, PROVIDERS, hasLogo, ProviderLogo, providerName, Status } from '../ui'
import { I } from './icons'

export const Amount = ({ cents, currency }: { cents: number | null | undefined; currency?: boolean }) => (
  <span className="amount">{money(cents)}{currency && <small>BRL</small>}</span>
)

const METHOD_ICON = { pix: I.pix, card: I.card, boleto: I.barcode } as const
/** `only`: a link limited to some methods (payment_methods); with just one, it shows as that method */
export function Method({ method, only }: { method: string | null | undefined; only?: string[] | null }) {
  if (!method && only?.length === 1) method = only[0]
  if (!method) return <span className="method"><I.wallet />Cliente escolhe</span>
  const Ic = METHOD_ICON[method as keyof typeof METHOD_ICON] ?? I.card
  return <span className={`method method-${method}`}><Ic />{METHOD_LABEL[method] ?? method}</span>
}

/** The logo already says the name. Text only when there is no logo, or for a name the merchant gave the account. */
export function Via({ provider, label }: { provider: string | null; label?: string }) {
  if (!provider) return <span className="muted">—</span>
  const own = label && label !== providerName(provider) ? label : null
  if (!hasLogo(provider)) return <span className="ellipsis">{own ?? providerName(provider)}</span>
  return <span className="via"><ProviderLogo provider={provider} size="sm" />{own && <span className="ellipsis">{own}</span>}</span>
}

/**
 * One sale as people scan it: who paid and for what on the left, how much and where it stands on the right.
 * Used by "Últimas vendas" and by the payment cards on phones.
 */
export function PaymentRow({ p }: { p: any }) {
  const m = p.method ?? (p.payment_methods?.length === 1 ? p.payment_methods[0] : null)
  const Ic = METHOD_ICON[m as keyof typeof METHOD_ICON] ?? I.wallet
  const what = p.description ?? p.customer?.email
  return (
    <span className="prow">
      <span className={`prow-ic method-${m ?? 'choose'}`} title={METHOD_LABEL[m] ?? 'Cliente escolhe'}><Ic /></span>
      <span className="prow-main">
        <b className="ellipsis">{p.customer?.name ?? 'Sem nome'}</b>
        <small className="ellipsis">{[what, relative(p.created_at)].filter(Boolean).join(' · ')}</small>
      </span>
      <span className="prow-end">
        <Amount cents={p.amount} />
        <Status status={p.status} />
      </span>
    </span>
  )
}

/** "Mostrar mais" under a paged list (usePagedApi) */
export function MoreRows({ list }: { list: { hasMore: boolean; moreBusy: boolean; more: () => Promise<void> } }) {
  if (!list.hasMore) return null
  return <Button onClick={() => void list.more()} loading={list.moreBusy} style={{ alignSelf: 'center' }}>Mostrar mais</Button>
}

import { METHOD_LABEL, money } from '../lib/format'
import { ProviderLogo, providerName } from '../ui'
import { I } from './icons'

export const Amount = ({ cents, currency }: { cents: number | null | undefined; currency?: boolean }) => (
  <span className="amount">{money(cents)}{currency && <small>BRL</small>}</span>
)

const METHOD_ICON = { pix: I.pix, card: I.card, boleto: I.barcode } as const
export function Method({ method }: { method: string }) {
  const Ic = METHOD_ICON[method as keyof typeof METHOD_ICON] ?? I.card
  return <span className={`method method-${method}`}><Ic />{METHOD_LABEL[method] ?? method}</span>
}

export function Via({ provider, label }: { provider: string | null; label?: string }) {
  if (!provider) return <span className="muted">—</span>
  return <span className="row" style={{ gap: 10 }}><ProviderLogo provider={provider} size="sm" /><span className="ellipsis">{label ?? providerName(provider)}</span></span>
}

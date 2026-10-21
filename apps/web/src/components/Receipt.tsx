import { useEffect, useRef, useState } from 'react'
import { date, money } from '../lib/format'
import { Button } from '../ui'
import { I } from './icons'
import { Qr } from './Qr'

/*
 * The receipt of a paid sale, printed by a little thermal printer on the payment page: the slip comes out of the slot
 * top line first, line by line (the feed moves in steps, like a real printer head), the light blinks while it prints and settles
 * green, and the slip ends torn. When the page sees the payment happen it prints; opening a link already paid shows
 * the slip already out. The paper is the same in both themes (it is paper); the printer follows the theme.
 *
 * The receipt is real text (screen readers, copy, the PDF from "Baixar"), and the QR opens this same page, where
 * the code at the bottom can be checked.
 */

type ReceiptData = {
  code: string; amount: number; amount_refunded: number; method: string | null; paid_at: string | null
  end_to_end_id: string | null; card: { brand: string | null; last4: string } | null
  boleto: { digitable_line: string | null } | null; payer: { name: string; document: string | null } | null
}

const METHOD: Record<string, string> = { pix: 'Pix', card: 'Cartão de crédito', boleto: 'Boleto' }
const BRAND: Record<string, string> = { visa: 'Visa', mastercard: 'Mastercard', master: 'Mastercard', elo: 'Elo', amex: 'Amex', hipercard: 'Hipercard' }

export function Receipt({ r, merchant, logo, description, print, delay = 0, refunded }: {
  r: ReceiptData; merchant: string; logo?: string | null; description?: string | null; print: boolean; delay?: number; refunded?: boolean
}) {
  const [state, setState] = useState<'idle' | 'printing' | 'done'>(print ? 'idle' : 'done')
  const done = useRef(!print)
  useEffect(() => {
    if (done.current) return
    const start = setTimeout(() => setState('printing'), delay)
    const end = setTimeout(() => { setState('done'); done.current = true }, delay + 2600)
    return () => { clearTimeout(start); clearTimeout(end) }
  }, [delay])
  const url = typeof location !== 'undefined' ? location.href.replace(/([?&])embed=1&?/, '$1').replace(/[?&]$/, '') : ''
  const share = async () => {
    if (navigator.share) { try { await navigator.share({ title: `Comprovante · ${merchant}`, text: `Pagamento de ${money(r.amount)} para ${merchant}`, url }); return } catch { /* closed */ } }
    try { await navigator.clipboard.writeText(url) } catch { /* nothing to do */ }
  }
  const brand = r.card?.brand ? BRAND[r.card.brand.toLowerCase()] ?? r.card.brand : null
  const rows: [string, string][] = [
    ['Pago em', r.paid_at ? date(r.paid_at) : '—'],
    ['Forma', r.method ? METHOD[r.method] ?? r.method : '—'],
    ...(r.card ? [['Cartão', `${brand ?? 'Final'} •••• ${r.card.last4}`] as [string, string]] : []),
    ...(r.payer ? [['Pagador', r.payer.name] as [string, string]] : []),
    ...(r.payer?.document ? [['CPF/CNPJ', r.payer.document] as [string, string]] : []),
    ...(r.amount_refunded > 0 ? [['Devolvido', money(r.amount_refunded)] as [string, string]] : []),
  ]
  return (
    <div className={`rcpt is-${state}${print ? '' : ' was-static'}`} style={{ ['--rcpt-delay' as string]: `${delay}ms` }}>
      <div className="rcpt-machine" aria-hidden="true">
        <span className="rcpt-led" />
        <span className="rcpt-name">SuyPay</span>
        <span className="rcpt-slot" />
      </div>
      <div className="rcpt-feed">
        <article className="rcpt-paper" aria-label="Comprovante de pagamento">
          <header className="rcpt-head">
            {logo ? <img src={logo} alt="" width={30} height={30} /> : null}
            <span><b>{merchant}</b><small>Comprovante de pagamento</small></span>
          </header>
          <div className="rcpt-amount num">{money(r.amount)}</div>
          {description && <p className="rcpt-desc">{description}</p>}
          {refunded && <p className="rcpt-stamp">Devolvido</p>}
          <dl className="rcpt-rows">
            {rows.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}
          </dl>
          {r.end_to_end_id && <div className="rcpt-block"><span>ID da transação Pix</span><code>{r.end_to_end_id}</code></div>}
          {r.boleto?.digitable_line && <div className="rcpt-block"><span>Boleto</span><code>{r.boleto.digitable_line}</code></div>}
          <div className="rcpt-check">
            <Qr value={url} size={76} />
            <span><small>Autenticação</small><code>{r.code}</code><small>Aponte a câmera para conferir</small></span>
          </div>
          <footer className="rcpt-foot">Processado pela SuyPay</footer>
        </article>
      </div>
      <div className="rcpt-actions">
        <Button variant="secondary" icon={<I.download />} onClick={() => window.print()}>Baixar PDF</Button>
        <Button variant="ghost" icon={<I.share />} onClick={share}>Compartilhar</Button>
      </div>
    </div>
  )
}

import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { API } from '../lib/api'
import { date, money } from '../lib/format'
import { Button, RollNumber, Swap } from '../ui'
import { I } from './icons'
import { Qr } from './Qr'

/*
 * The receipt of a paid sale: it is the payment card itself once paid, written in the card's own lines and type,
 * and the same content as the PDF (server/lib/receipt-pdf.ts) and the printed page.
 *
 * It is generated line by line: a pink marker (the print head) steps down the slip and each line comes out of its
 * own edge as the marker reaches it, one per beat (design/MOTION.md, "Impressão"). It prints when the page saw the
 * payment happen and the first time this browser opens the receipt; after that it is simply there.
 *
 * Nothing here can be selected (it is a document, not a form); codes are copied with a tap.
 */

type ReceiptData = {
  code: string; amount: number; amount_refunded: number; method: string | null; paid_at: string | null
  end_to_end_id: string | null; card: { brand: string | null; last4: string } | null
  boleto: { digitable_line: string | null } | null; payer: { name: string; document: string | null } | null
}

const METHOD: Record<string, string> = { pix: 'Pix', card: 'Cartão de crédito', boleto: 'Boleto' }
const BRAND: Record<string, string> = { visa: 'Visa', mastercard: 'Mastercard', master: 'Mastercard', elo: 'Elo', amex: 'Amex', hipercard: 'Hipercard' }
const BEAT = 130

/** True only the first time this browser shows this receipt */
function firstView(code: string) {
  try {
    const k = `suypay:receipt:${code}`
    if (localStorage.getItem(k)) return false
    localStorage.setItem(k, '1')
    return true
  } catch { return false }
}

/** A code that copies itself with a tap: the copy icon swaps to a check for a moment */
function CopyCode({ value, label }: { value: string; label: string }) {
  const [done, setDone] = useState(false)
  const copy = async () => {
    try { await navigator.clipboard.writeText(value); setDone(true); setTimeout(() => setDone(false), 1600) } catch { /* nothing to do */ }
  }
  return <button type="button" className="rc-code" onClick={copy} aria-label={`Copiar ${label}`}>
    <span className="rc-code-text">{value}</span>
    <span className={`rc-code-hint ${done ? 'is-done' : ''}`} title={done ? 'Copiado' : 'Copiar'}><Swap k={done ? 'y' : 'n'}>{done ? <I.check width={15} /> : <I.copy width={15} />}</Swap></span>
    <span className="sr-only" aria-live="polite">{done ? 'Copiado' : ''}</span>
  </button>
}

export function Receipt({ r, paymentId, token, merchant, logo, description, mode, print, delay = 0, refunded }: {
  r: ReceiptData; paymentId: string; token: string; merchant: string; logo?: string | null; description?: string | null; mode?: string
  print: boolean; delay?: number; refunded?: boolean
}) {
  const [printing] = useState(() => print || firstView(r.code))
  const slip = useRef<HTMLDivElement>(null)
  const head = useRef<HTMLElement>(null)
  // -1: nothing out yet; n: lines 0..n are out; Infinity: all of it
  const [step, setStep] = useState(printing ? -1 : Infinity)
  useEffect(() => {
    if (!printing) return
    const n = slip.current?.querySelectorAll('[data-line]').length ?? 0
    let i = -1, t: ReturnType<typeof setInterval> | undefined
    const start = setTimeout(() => {
      t = setInterval(() => { i++; setStep(i); if (i >= n) { clearInterval(t); setTimeout(() => setStep(Infinity), 420) } }, BEAT)
    }, delay)
    return () => { clearTimeout(start); clearInterval(t) }
  }, [printing, delay])
  // the head sits under the last line out, gliding to the next one each beat
  useLayoutEffect(() => {
    const lines = slip.current?.querySelectorAll<HTMLElement>('[data-line]')
    if (!head.current || !lines) return
    const at = Math.min(Math.max(step, 0), lines.length - 1)
    const el = lines[at]
    head.current.style.transform = `translateY(${step < 0 ? 0 : el.offsetTop + el.offsetHeight}px)`
  }, [step])

  const pdf = `${API}/public/payments/${encodeURIComponent(paymentId)}/receipt.pdf?t=${encodeURIComponent(token)}`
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
  let n = 0
  const line = () => ({ 'data-line': '', style: { ['--n' as string]: n++ } })
  const done = step === Infinity
  return (
    <article className={`rc ${printing && !done ? 'is-printing' : ''}`} style={{ ['--step' as string]: Number.isFinite(step) ? step : 999 }} aria-label="Comprovante de pagamento">
      <div className="rc-slip" ref={slip}>
        {printing && !done && <i className="rc-head" ref={head} aria-hidden="true" />}
        <header className="rc-top" {...line()}>
          <span className="rc-kicker">{logo && <img className="pay-merchant-logo" src={logo} alt="" width={28} height={28} />}Pago para {merchant}</span>
          <span className={`rc-status ${refunded ? 'is-bad' : 'is-ok'}`}><i />{refunded ? 'Devolvido' : 'Pago'}</span>
          {mode === 'test' && <span className="pay-test">Ambiente de teste</span>}
        </header>
        <h1 className="rc-amount" {...line()}><RollNumber value={r.amount} format={money} /></h1>
        {description && <p className="rc-desc" {...line()}>{description}</p>}
        <dl className="rc-rows">
          {rows.map(([k, v]) => <div key={k} {...line()}><dt>{k}</dt><dd>{v}</dd></div>)}
        </dl>
        {r.end_to_end_id && <div className="rc-block" {...line()}><span className="rc-label">ID da transação Pix</span><CopyCode value={r.end_to_end_id} label="o ID da transação" /></div>}
        {r.boleto?.digitable_line && <div className="rc-block" {...line()}><span className="rc-label">Linha digitável</span><CopyCode value={r.boleto.digitable_line} label="a linha digitável" /></div>}
        <div className="rc-check" {...line()}>
          <Qr value={url} size={88} />
          <span>
            <span className="rc-label">Autenticação</span>
            <CopyCode value={r.code} label="o código de autenticação" />
            <small>Aponte a câmera para abrir este pagamento e conferir o código.</small>
          </span>
        </div>
      </div>
      <div className="rc-actions">
        <a className="btn btn-secondary btn-md" href={pdf} download><I.download />Baixar PDF</a>
        <Button variant="secondary" icon={<I.printer />} onClick={() => window.print()}>Imprimir</Button>
        <Button variant="ghost" icon={<I.share />} onClick={share}>Compartilhar</Button>
      </div>
    </article>
  )
}

import { useEffect, useState } from 'react'
import { useParams, useSearchParams } from 'react-router-dom'
import { I } from '../components/icons'
import { Qr } from '../components/Qr'
import { ThemeToggle } from '../components/ThemeToggle'
import { date, money } from '../lib/format'
import { Button, Logo, Spinner } from '../ui'
import '../styles/pay.css'

/**
 * The page a merchant sends to the customer: amount, Pix QR code or boleto, and the status updating by itself.
 * Public (no login); the link carries an unguessable token.
 */
export function Pay() {
  const { id } = useParams()
  const [params] = useSearchParams()
  const [p, setP] = useState<any>(null)
  const [error, setError] = useState<string | null>(null)
  const [copied, setCopied] = useState(false)

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>
    const load = async () => {
      try {
        const r = await fetch(`/api/public/payments/${id}?t=${encodeURIComponent(params.get('t') ?? '')}`)
        if (!r.ok) throw new Error(r.status === 404 ? 'Não encontramos essa cobrança. Confira o link com quem enviou.' : 'Não deu para carregar agora. Tente de novo.')
        const j = await r.json()
        setP(j)
        if (j.status === 'pending' || j.status === 'processing') timer = setTimeout(load, document.hidden ? 15000 : 5000)
      } catch (e) { setError((e as Error).message) }
    }
    load()
    return () => clearTimeout(timer)
  }, [id, params])

  const copy = async (text: string) => {
    await navigator.clipboard.writeText(text)
    setCopied(true); setTimeout(() => setCopied(false), 2000)
  }

  const na = p?.next_action
  const paid = p && ['succeeded', 'partially_refunded'].includes(p.status)
  const closed = p && ['failed', 'canceled', 'refunded'].includes(p.status)

  return (
    <div className="pay-page">
      <header className="pay-top"><span className="pay-merchant">{p?.merchant ?? ''}</span><ThemeToggle /></header>
      <main className="pay-card">
        {error ? <div className="pay-state"><span className="pay-ic is-bad"><I.x /></span><h1>Link inválido</h1><p>{error}</p></div>
          : !p ? <div className="pay-state"><Spinner /></div>
          : paid ? (
            <div className="pay-state">
              <span className="pay-ic is-ok"><I.check /></span>
              <h1>Pagamento recebido</h1>
              <p><b className="num">{money(p.amount)}</b>{p.paid_at ? ` em ${date(p.paid_at)}` : ''}. Pode fechar esta página.</p>
            </div>
          ) : closed ? (
            <div className="pay-state"><span className="pay-ic is-bad"><I.x /></span><h1>Esta cobrança não está mais aberta</h1><p>Peça um novo link para {p.merchant}.</p></div>
          ) : (
            <>
              <div className="pay-head">
                {p.mode === 'test' && <span className="pay-test">Teste: não pague de verdade</span>}
                <span className="pay-label">{p.description || `Pagamento para ${p.merchant}`}</span>
                <b className="pay-amount num">{money(p.amount)}</b>
              </div>
              {na?.type === 'pix_qr' && (
                <div className="pay-body">
                  <Qr value={na.qr_code} image={na.qr_code_base64} size={220} />
                  <ol className="pay-steps">
                    <li>Abra o app do seu banco e escolha <b>Pix</b>.</li>
                    <li>Escaneie o QR Code ou use o <b>Pix copia e cola</b>.</li>
                    <li>Confirme. Esta página atualiza sozinha.</li>
                  </ol>
                  <Button variant="primary" size="lg" block icon={copied ? <I.check /> : <I.copy />} onClick={() => copy(na.qr_code)}>{copied ? 'Código copiado' : 'Copiar código Pix'}</Button>
                  {na.expires_at && <small className="pay-note">Vale até {date(na.expires_at)}</small>}
                </div>
              )}
              {na?.type === 'boleto' && (
                <div className="pay-body">
                  <div className="pay-line mono">{na.digitable_line ?? na.barcode}</div>
                  <Button variant="primary" size="lg" block icon={copied ? <I.check /> : <I.copy />} onClick={() => copy(na.digitable_line ?? na.barcode ?? '')}>{copied ? 'Código copiado' : 'Copiar código do boleto'}</Button>
                  {(na.pdf || na.url) && <Button variant="secondary" size="lg" block iconRight={<I.external />} onClick={() => window.open(na.pdf ?? na.url, '_blank')}>Abrir boleto</Button>}
                  {na.due_date && <small className="pay-note">Vence em {date(na.due_date, false)}. A confirmação pode levar até 2 dias úteis.</small>}
                </div>
              )}
              <div className="pay-wait"><span className="pay-dot" aria-hidden />Esperando o pagamento</div>
            </>
          )}
      </main>
      <footer className="pay-foot"><I.shield width={14} />Pagamento processado com segurança pelo <Logo height={12} /></footer>
    </div>
  )
}

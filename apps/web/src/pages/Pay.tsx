import { useCallback, useEffect, useState } from 'react'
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
  const [simulating, setSimulating] = useState(false)
  const [actionError, setActionError] = useState<string | null>(null)
  const [selecting, setSelecting] = useState<string | null>(null)
  const [successScene, setSuccessScene] = useState(false)
  const token = params.get('t') ?? ''

  const load = useCallback(async (signal?: AbortSignal) => {
    const r = await fetch(`/api/public/payments/${encodeURIComponent(id ?? '')}?t=${encodeURIComponent(token)}`, { signal, cache: 'no-store' })
    if (!r.ok) throw new Error(r.status === 404 ? 'Não encontramos essa cobrança. Confira o link com quem enviou.' : 'Não deu para carregar agora. Tente de novo.')
    const result = await r.json()
    setP(result); setError(null)
    return result
  }, [id, token])

  useEffect(() => {
    const controller = new AbortController()
    let timer: ReturnType<typeof setTimeout>
    const poll = async () => {
      try {
        const j = await load(controller.signal)
        if (j.status === 'pending' || j.status === 'processing') timer = setTimeout(poll, document.hidden ? 15000 : 5000)
      } catch (e) {
        if (!controller.signal.aborted) {
          setError((e as Error).message)
          timer = setTimeout(poll, document.hidden ? 15000 : 5000)
        }
      }
    }
    void poll()
    return () => { controller.abort(); clearTimeout(timer) }
  }, [load])

  useEffect(() => {
    if (!p || !['succeeded', 'partially_refunded'].includes(p.status)) return
    const key = `glok-paid:${p.id}`
    try { if (sessionStorage.getItem(key)) return; sessionStorage.setItem(key, '1') } catch { /* animation still works without storage */ }
    setSuccessScene(true)
    const timer = setTimeout(() => setSuccessScene(false), 1800)
    return () => clearTimeout(timer)
  }, [p?.id, p?.status])

  const choose = async (method: string) => {
    if (selecting) return
    setSelecting(method); setActionError(null)
    try {
      const r = await fetch(`/api/public/payments/${encodeURIComponent(id ?? '')}/select-method`, {
        method: 'POST', headers: { 'Content-Type': 'application/json', 'x-payment-token': token },
        body: JSON.stringify({ method }), cache: 'no-store',
      })
      if (!r.ok) { const result = await r.json().catch(() => null); throw new Error(result?.error?.message ?? 'Não conseguimos preparar essa forma. Tente novamente.') }
      await load()
    } catch (e) { setActionError((e as Error).message); void load().catch(() => null) }
    finally { setSelecting(null) }
  }

  const copy = async (text: string) => {
    try { await navigator.clipboard.writeText(text); setCopied(true); setTimeout(() => setCopied(false), 2000) }
    catch { setActionError('Não foi possível copiar. Selecione o código e copie manualmente.') }
  }

  const simulate = async () => {
    if (!p?.can_simulate || simulating) return
    setSimulating(true); setActionError(null)
    try {
      const r = await fetch(`/api/public/payments/${encodeURIComponent(id ?? '')}/simulate`, { method: 'POST', headers: { 'x-payment-token': token }, cache: 'no-store' })
      if (!r.ok) { const result = await r.json().catch(() => null); throw new Error(result?.error?.message ?? 'Não foi possível confirmar o teste.') }
      await load()
    } catch (e) { setActionError((e as Error).message); void load().catch(() => null) }
    finally { setSimulating(false) }
  }

  const openBoleto = (value: string) => {
    try {
      const url = new URL(value)
      if (url.protocol !== 'https:') throw new Error('invalid url')
      window.open(url.href, '_blank', 'noopener,noreferrer')
    } catch { setActionError('O endereço do boleto é inválido. Use a linha digitável ou peça um novo link.') }
  }

  const openRedirect = (value: string) => {
    try {
      const url = new URL(value)
      if (url.protocol !== 'https:') throw new Error('invalid url')
      window.location.assign(url.href)
    } catch { setActionError('O endereço de confirmação é inválido. Peça um novo link a quem enviou a cobrança.') }
  }

  const na = p?.next_action
  const paid = p && ['succeeded', 'partially_refunded'].includes(p.status)
  const closed = p && ['failed', 'canceled', 'refunded'].includes(p.status)
  const summary = p && <div className="pay-head">
    <div className="pay-head-top"><span className="pay-kicker">Cobrança de {p.merchant}</span>{p.mode === 'test' && <span className="pay-test">Ambiente de teste</span>}</div>
    <h1 className="pay-amount num">{money(p.amount)}</h1>
    <span className="pay-label">{p.description || `Pagamento para ${p.merchant}`}</span>
  </div>

  return (
    <div className="pay-page">
      {successScene && <div className="pay-success-screen" role="status" aria-live="polite"><div className="pay-success-mark"><I.check /></div><strong>Pagamento confirmado</strong><span className="num">{p ? money(p.amount) : ''}</span></div>}
      <header className="pay-top"><div className="pay-brand"><Logo height={23} /><span className="pay-brand-divider" /><span>Pagamento</span></div><ThemeToggle /></header>
      <div className="pay-main"><main className="pay-card">
        {error && !p ? <div className="pay-state" role="alert"><span className="pay-ic is-bad"><I.x /></span><h1>Não conseguimos abrir o link</h1><p>{error}</p><Button variant="secondary" onClick={() => { setError(null); void load().catch((e) => setError(e.message)) }}>Tentar novamente</Button></div>
          : !p ? <div className="pay-state"><Spinner /></div>
          : paid ? (
            <>{summary}<div className="pay-state" role="status">
              <span className="pay-ic is-ok"><I.check /></span>
              <h2>Pagamento confirmado</h2>
              <p>{p.paid_at ? `Confirmado em ${date(p.paid_at)}.` : 'O pagamento foi confirmado.'} Guarde este link para consultar o status.</p>
              {p.status === 'partially_refunded' && <span className="pay-note">Parte do valor foi devolvida.</span>}
            </div></>
          ) : closed ? (
            <>{summary}<div className="pay-state" role="status"><span className="pay-ic is-bad"><I.x /></span><h2>{p.status === 'refunded' ? 'Pagamento devolvido' : p.status === 'canceled' ? 'Cobrança cancelada' : 'Pagamento não concluído'}</h2><p>{p.status === 'refunded' ? 'O valor foi devolvido pela conta que recebeu o pagamento.' : `Peça um novo link para ${p.merchant}.`}</p></div></>
          ) : (
            <>
              {summary}
              {error && <p className="pay-error" role="status">Não foi possível atualizar agora. Tentando novamente.</p>}
              {p.status === 'requires_method' && <div className="pay-body pay-choose">
                <h2>Escolha como pagar</h2>
                {(p.available_methods ?? []).length ? <div className="pay-methods">
                  {(['pix', 'card', 'boleto'] as const).filter((m) => p.available_methods.includes(m)).map((m) => <button key={m} type="button" className="pay-method" disabled={!!selecting} onClick={() => choose(m)}>
                    <span className="pay-method-icon">{m === 'pix' ? <I.pix /> : m === 'card' ? <I.card /> : <I.barcode />}</span>
                    <span><b>{m === 'pix' ? 'Pix' : m === 'card' ? 'Cartão' : 'Boleto'}</b>{m === 'card' && p.wallets && <small>Apple Pay ou Google Pay podem aparecer se disponíveis</small>}</span>
                    {selecting === m ? <Spinner /> : <I.arrow />}
                  </button>)}
                </div> : <p className="pay-instruction">Nenhuma forma está disponível agora. Peça outro link a quem enviou a cobrança.</p>}
              </div>}
              {p.mode === 'test' && <div className="pay-test-note"><span>{p.can_simulate
                ? 'Esta cobrança é de teste. Não faça um pagamento real com o QR Code ou boleto.'
                : `Esta cobrança é de teste. Conclua no ambiente de testes de ${({ woovi: 'Woovi', efi: 'Efí', mercadopago: 'Mercado Pago', stripe: 'Stripe', appmax: 'Appmax', inter: 'Inter' } as Record<string, string>)[p.test_provider] ?? 'sua conta'}. A situação aparece aqui quando a conta confirmar.`}</span><I.shield width={18} /></div>}
              {p.can_simulate && <div className="pay-simulate"><div><b>Concluir teste</b><p>Confirme esta cobrança fictícia e acompanhe os avisos de pagamento.</p></div><Button variant="primary" loading={simulating} onClick={simulate}>Simular pagamento</Button></div>}
              {actionError && <p className="pay-error" role="alert">{actionError}</p>}
              {p.status === 'processing' && <div className="pay-state"><Spinner /><h2>Confirmando pagamento</h2><p>A conta está processando. Esta página atualiza automaticamente.</p></div>}
              {p.status === 'pending' && na?.type === 'pix_qr' && p.test_provider !== 'sandbox' && (
                <div className="pay-body">
                  <h2>Como pagar com Pix</h2>
                  <Qr value={na.qr_code} image={na.qr_code_base64} size={220} />
                  <div className="pay-line pay-pix-code mono" aria-label="Código Pix copia e cola">{na.qr_code}</div>
                  <ol className="pay-steps">
                    <li>Abra o app do seu banco e escolha <b>Pix</b>.</li>
                    <li>Escaneie o QR Code ou use o <b>Pix copia e cola</b>.</li>
                    <li>Acompanhe a confirmação por aqui.</li>
                  </ol>
                  <Button variant="primary" size="lg" block icon={copied ? <I.check /> : <I.copy />} onClick={() => copy(na.qr_code)}>{copied ? 'Código copiado' : 'Copiar código Pix'}</Button>
                  {na.expires_at && <small className="pay-note">Vale até {date(na.expires_at)}</small>}
                </div>
              )}
              {p.status === 'pending' && na?.type === 'boleto' && p.test_provider !== 'sandbox' && (
                <div className="pay-body">
                  <h2>Como pagar o boleto</h2>
                  {(na.digitable_line || na.barcode) && <><div className="pay-line mono">{na.digitable_line ?? na.barcode}</div>
                  <Button variant="primary" size="lg" block icon={copied ? <I.check /> : <I.copy />} onClick={() => copy(na.digitable_line ?? na.barcode)}>{copied ? 'Código copiado' : 'Copiar código do boleto'}</Button></>}
                  {(na.pdf || na.url) && <Button variant="secondary" size="lg" block iconRight={<I.external />} onClick={() => openBoleto(na.pdf ?? na.url)}>Abrir boleto</Button>}
                  {na.due_date && <small className="pay-note">Vence em {date(na.due_date, false)}. A confirmação pode levar até 2 dias úteis.</small>}
                </div>
              )}
              {p.status === 'pending' && na?.type === 'redirect' && <div className="pay-body"><h2>{p.method === 'card' ? 'Pagar com cartão' : 'Confirme o pagamento'}</h2><p className="pay-instruction">{p.method === 'card' ? 'Os dados do cartão são preenchidos na página segura de pagamento.' : 'Seu banco pediu uma confirmação para concluir o pagamento.'}</p><Button variant="primary" size="lg" block iconRight={<I.external />} onClick={() => openRedirect(na.url)}>{p.method === 'card' ? 'Abrir pagamento seguro' : 'Confirmar no banco'}</Button></div>}
              {p.status === 'pending' && !p.can_simulate && !['pix_qr', 'boleto', 'redirect'].includes(na?.type) && <div className="pay-state"><Spinner /><h2>Aguardando a conta</h2><p>O status aparecerá aqui quando a conta confirmar o pagamento.</p></div>}
              {p.status !== 'requires_method' && <div className="pay-wait"><span className="pay-dot" aria-hidden />{p.status === 'processing' ? 'Processando' : 'Aguardando confirmação'} · atualização automática</div>}
            </>
          )}
      </main></div>
      <footer className="pay-foot">Página de pagamento da <Logo height={12} /></footer>
    </div>
  )
}

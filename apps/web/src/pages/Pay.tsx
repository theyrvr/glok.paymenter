import { API } from '../lib/api'
import { useCallback, useEffect, useRef, useState } from 'react'
import { useParams, useSearchParams } from 'react-router-dom'
import { I } from '../components/icons'
import { Qr } from '../components/Qr'
import { ThemeToggle } from '../components/ThemeToggle'
import { date, maskDocument, maskPhone, maskZip, money } from '../lib/format'
import { Button, Field, Input, Logo, RollNumber, Spinner, Swap } from '../ui'
import { setMeta } from '../lib/seo'
import '../styles/pay.css'

declare global { interface Window { SuyPay?: { card(opts: { publishableKey: string; style?: Record<string, string> }): SuyCard } } }
type SuyCard = { mount(el: HTMLElement): SuyCard; on(e: 'change', fn: (s: { complete: boolean; brand: string | null; empty: boolean }) => void): SuyCard; tokenize(): Promise<{ id: string; card: { brand: string; last4: string } }>; destroy(): void }

/** fetch that never shows the browser's "Failed to fetch": a dropped connection reads as plain Portuguese */
async function call(url: string, init?: RequestInit) {
  try { return await fetch(url, init) }
  catch (e) {
    if ((e as Error).name === 'AbortError') throw e
    throw new Error('Sem conexão com a SuyPay agora. Confira a internet e tente de novo.')
  }
}

/** suy.js, once per page: it places SuyPay's card frame (vault domain), where the number and CVV are typed */
const loadScript = (() => {
  const loaded = new Map<string, Promise<void>>()
  return (src: string) => {
    if (!loaded.has(src)) loaded.set(src, new Promise((resolve, reject) => {
      const el = document.createElement('script')
      el.src = src; el.async = true; el.onload = () => resolve(); el.onerror = () => { loaded.delete(src); reject(new Error('Não foi possível carregar os campos de cartão.')) }
      document.head.appendChild(el)
    }))
    return loaded.get(src)!
  }
})()

/** Card fields from SuyPay's vault. This page only ever holds the token; the card data stays in the frame. */
function CardFields({ config, busy, onBack, onPay }: { config: { script: string; publishable_key: string }; busy: boolean; onBack: () => void; onPay: (card: { vault_token: string; holder_name: string }) => Promise<void> }) {
  const box = useRef<HTMLDivElement>(null)
  const card = useRef<SuyCard | null>(null)
  const [holder, setHolder] = useState('')
  const [complete, setComplete] = useState(false)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [tokenizing, setTokenizing] = useState(false)
  useEffect(() => {
    let alive = true
    loadScript(config.script).then(() => {
      if (!alive || !box.current || !window.SuyPay) return
      const css = getComputedStyle(document.body)
      card.current = window.SuyPay.card({ publishableKey: config.publishable_key, style: { text: css.color, size: '16px', radius: '10px' } })
        .mount(box.current).on('change', (st) => setComplete(st.complete))
    }).catch((e) => alive && setLoadError(e.message))
    return () => { alive = false; card.current?.destroy(); card.current = null }
  }, [config.script, config.publishable_key])
  const pay = async () => {
    if (!card.current || tokenizing) return
    setTokenizing(true)
    try {
      const t = await card.current.tokenize()
      await onPay({ vault_token: t.id, holder_name: holder.trim() })
    } catch { /* the frame shows what is wrong with the card */ }
    finally { setTokenizing(false) }
  }
  return <div className="pay-payer-fields">
    <p className="pay-instruction">Os dados do cartão vão direto para o cofre da SuyPay. A loja não vê o número.</p>
    <Field label="Nome impresso no cartão"><Input value={holder} onChange={(e) => setHolder(e.target.value.toUpperCase())} autoComplete="cc-name" /></Field>
    {loadError ? <p className="pay-error" role="alert">{loadError}</p> : <div ref={box} className="pay-card-frame" />}
    <div className="pay-payer-actions"><Button variant="ghost" onClick={onBack}>Voltar</Button><Button variant="primary" loading={busy || tokenizing} disabled={!complete || holder.trim().length < 2} onClick={pay}>Pagar</Button></div>
  </div>
}

/**
 * UTMs and ad click ids the buyer arrived with: on the link in the ad, or added by utm.js on the merchant's site,
 * which also brings the pixel cookies (fbp, fbc, ttp) of that site
 */
const TRACKING_KEYS = ['utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_term', 'src', 'sck', 'fbclid', 'gclid', 'ttclid', 'fbp', 'fbc', 'ttp']
const trackingFrom = (params: URLSearchParams) => {
  const out: Record<string, string> = {}
  for (const k of TRACKING_KEYS) { const v = params.get(k)?.trim(); if (v) out[k] = v.slice(0, 500) }
  // the pixels' own cookies (Meta, TikTok), when the page shares the merchant's domain
  for (const [k, cookie] of [['fbp', '_fbp'], ['fbc', '_fbc'], ['ttp', '_ttp']]) {
    if (out[k]) continue
    const m = document.cookie.match(new RegExp(`(?:^|; )${cookie}=([^;]+)`))
    if (m) out[k] = decodeURIComponent(m[1]).slice(0, 500)
  }
  return Object.keys(out).length ? out : undefined
}

const TEST_PROVIDER: Record<string, string> = {
  woovi: 'Woovi', efi: 'Efí', mercadopago: 'Mercado Pago', stripe: 'Stripe', appmax: 'Appmax', inter: 'Inter', wyvipay: 'Wyvi Pay', rivoopay: 'RivooPay', asaas: 'Asaas',
}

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
  const [collecting, setCollecting] = useState<string | null>(null)
  const [cardStep, setCardStep] = useState(false)
  const [payer, setPayer] = useState({ document: '', email: '', phone: '', zip: '', street: '', number: '', city: '', state: '' })
  const [successScene, setSuccessScene] = useState(false)
  const token = params.get('t') ?? ''

  const load = useCallback(async (signal?: AbortSignal) => {
    const r = await call(`${API}/public/payments/${encodeURIComponent(id ?? '')}?t=${encodeURIComponent(token)}`, { signal, cache: 'no-store' })
    if (!r.ok) throw new Error(r.status === 404 ? 'Não encontramos essa cobrança. Confira o link com quem enviou.' : 'Não deu para carregar agora. Tente de novo.')
    const result = await r.json()
    setP(result); setError(null)
    return result
  }, [id, token])

  // Live: the payment's own stream says when it changed, and the page reads it again. Polling stays as a safety net,
  // slower while the stream is open.
  const streaming = useRef(false)
  const open = !!p && ['requires_method', 'pending', 'processing'].includes(p.status)
  useEffect(() => {
    if (!open || !id || typeof EventSource === 'undefined') return
    const es = new EventSource(`${API}/public/payments/${encodeURIComponent(id)}/stream?t=${encodeURIComponent(token)}`)
    es.addEventListener('ready', () => { streaming.current = true })
    es.addEventListener('changed', () => { void load().catch(() => null) })
    es.onerror = () => { streaming.current = false }
    return () => { es.close(); streaming.current = false }
  }, [open, id, token, load])

  useEffect(() => {
    const controller = new AbortController()
    let timer: ReturnType<typeof setTimeout>
    const every = () => (document.hidden ? 15000 : streaming.current ? 20000 : 5000)
    const poll = async () => {
      try {
        const j = await load(controller.signal)
        if (['pending', 'processing'].includes(j.status)) timer = setTimeout(poll, every())
      } catch (e) {
        if (!controller.signal.aborted) {
          setError((e as Error).message)
          timer = setTimeout(poll, every())
        }
      }
    }
    void poll()
    return () => { controller.abort(); clearTimeout(timer) }
  }, [load])

  // The tab and a shared link say who is charging and how much, never anything about the buyer
  useEffect(() => {
    if (p) setMeta({ title: `${money(p.amount)} para ${p.merchant} · Pagamento`, description: `Pague ${money(p.amount)} para ${p.merchant} por Pix, boleto ou cartão.`, noindex: true })
  }, [p?.amount, p?.merchant]) // eslint-disable-line

  // The celebration is for the moment it happens: only when this page saw the payment go from open to paid.
  // Opening (or coming back to) a link that was already paid shows the receipt, without the animation.
  const lastStatus = useRef<string | null>(null)
  useEffect(() => {
    if (!p) return
    const before = lastStatus.current
    lastStatus.current = p.status
    if (!before || !['requires_method', 'pending', 'processing'].includes(before) || !['succeeded', 'partially_refunded'].includes(p.status)) return
    setSuccessScene(true)
    const timer = setTimeout(() => setSuccessScene(false), 1800)
    return () => clearTimeout(timer)
  }, [p?.id, p?.status]) // eslint-disable-line react-hooks/exhaustive-deps

  const choose = async (method: string, withDetails = false, card?: { vault_token: string; holder_name: string }) => {
    if (selecting) return
    if (!withDetails && p?.method_requirements?.[method]?.length) { setCollecting(method); setActionError(null); return }
    // card with SuyPay's fields: the buyer types the card before anything is reserved
    if (method === 'card' && p?.card_fields && !card) { setCardStep(true); setActionError(null); return }
    setSelecting(method); setActionError(null)
    try {
      const customer = withDetails ? {
        document: payer.document.trim() || undefined, email: payer.email.trim() || undefined, phone: payer.phone.trim() || undefined,
        address: p?.method_requirements?.[method]?.includes('address') ? {
          zip: payer.zip.trim(), street: payer.street.trim(), number: payer.number.trim(), city: payer.city.trim(), state: payer.state.trim().toUpperCase(),
        } : undefined,
      } : undefined
      const r = await call(`${API}/public/payments/${encodeURIComponent(id ?? '')}/select-method`, {
        method: 'POST', headers: { 'Content-Type': 'application/json', 'x-payment-token': token },
        body: JSON.stringify({ method, customer, card, tracking: trackingFrom(params) }), cache: 'no-store',
      })
      if (!r.ok) { const result = await r.json().catch(() => null); throw new Error(result?.error?.message ?? 'Não conseguimos preparar essa forma. Tente novamente.') }
      await load(); setCollecting(null); setCardStep(false)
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
      const r = await call(`${API}/public/payments/${encodeURIComponent(id ?? '')}/simulate`, { method: 'POST', headers: { 'x-payment-token': token }, cache: 'no-store' })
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
  const needed: string[] = collecting ? p?.method_requirements?.[collecting] ?? [] : []
  const payerReady = needed.every((field) => field === 'address'
    ? payer.zip.replace(/\D/g, '').length === 8 && !!payer.street.trim() && !!payer.number.trim() && !!payer.city.trim() && payer.state.trim().length === 2
    : field === 'document' ? payer.document.replace(/\D/g, '').length >= 11
      : field === 'email' ? /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(payer.email.trim())
        : field === 'phone' ? payer.phone.replace(/\D/g, '').length >= 10 : true)
  const paid = p && ['succeeded', 'partially_refunded'].includes(p.status)
  const closed = p && ['failed', 'canceled', 'refunded'].includes(p.status)
  const summary = p && <div className="pay-head">
    <div className="pay-head-top"><span className="pay-kicker">{p.merchant_logo && <img className="pay-merchant-logo" src={p.merchant_logo} alt="" width={28} height={28} />}Cobrança de {p.merchant}</span>{p.mode === 'test' && <span className="pay-test">Ambiente de teste</span>}</div>
    <h1 className="pay-amount"><RollNumber value={p.amount} format={money} /></h1>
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
              {p.mode === 'test' && <section className="pay-sandbox" aria-label="Pagamento de teste">
                <div className="pay-sandbox-text">
                  <b>Pagamento de teste</b>
                  <p>{p.status === 'requires_method'
                    ? 'Escolha uma forma para testar. Não use dinheiro real.'
                    : p.can_simulate ? 'Não pague com dinheiro real. Confirme esta cobrança fictícia pela simulação.'
                      : `Conclua no ambiente de teste ${p.test_provider ? `de ${TEST_PROVIDER[p.test_provider] ?? 'sua conta'}` : 'da conta'}. A situação aparece aqui após a confirmação.`}</p>
                </div>
                {p.can_simulate && <Button variant="primary" loading={simulating} onClick={simulate}>Simular pagamento</Button>}
              </section>}
              {error && <p className="pay-error" role="status">Não foi possível atualizar agora. Tentando novamente.</p>}
              {p.status === 'requires_method' && <div className="pay-body pay-choose">
                <h2>Escolha como pagar</h2>
                {cardStep && p.card_fields ? <CardFields config={p.card_fields} busy={selecting === 'card'} onBack={() => { setCardStep(false); setActionError(null) }}
                  onPay={(card) => choose('card', !!collecting, card)} />
                : collecting ? <div className="pay-payer-fields">
                  <p className="pay-instruction">Para pagar com {collecting === 'pix' ? 'Pix' : collecting === 'card' ? 'cartão' : 'boleto'}, complete os dados que a conta precisa.</p>
                  {needed.includes('document') && <Field label="CPF ou CNPJ"><Input value={payer.document} onChange={(e) => setPayer({ ...payer, document: maskDocument(e.target.value) })} inputMode="numeric" autoComplete="off" /></Field>}
                  {needed.includes('email') && <Field label="E-mail"><Input type="email" value={payer.email} onChange={(e) => setPayer({ ...payer, email: e.target.value })} autoComplete="email" /></Field>}
                  {needed.includes('phone') && <Field label="Celular"><Input value={payer.phone} onChange={(e) => setPayer({ ...payer, phone: maskPhone(e.target.value) })} inputMode="tel" autoComplete="tel" /></Field>}
                  {needed.includes('address') && <>
                    <Field label="CEP"><Input value={payer.zip} onChange={(e) => setPayer({ ...payer, zip: maskZip(e.target.value) })} inputMode="numeric" autoComplete="postal-code" /></Field>
                    <Field label="Rua"><Input value={payer.street} onChange={(e) => setPayer({ ...payer, street: e.target.value })} autoComplete="address-line1" /></Field>
                    <div className="pay-payer-row"><Field label="Número"><Input value={payer.number} onChange={(e) => setPayer({ ...payer, number: e.target.value })} autoComplete="address-line2" /></Field><Field label="Cidade"><Input value={payer.city} onChange={(e) => setPayer({ ...payer, city: e.target.value })} autoComplete="address-level2" /></Field></div>
                    <Field label="UF"><Input value={payer.state} onChange={(e) => setPayer({ ...payer, state: e.target.value.toUpperCase().slice(0, 2) })} autoComplete="address-level1" maxLength={2} /></Field>
                  </>}
                  <div className="pay-payer-actions"><Button variant="ghost" onClick={() => { setCollecting(null); setActionError(null) }}>Voltar</Button><Button variant="primary" loading={!!selecting} disabled={!payerReady} onClick={() => (collecting === 'card' && p.card_fields ? setCardStep(true) : choose(collecting, true))}>Continuar</Button></div>
                </div> : (p.available_methods ?? []).length ? <div className="pay-methods">
                  {(['pix', 'card', 'boleto'] as const).filter((m) => p.available_methods.includes(m)).map((m) => <button key={m} type="button" className="pay-method" disabled={!!selecting} onClick={() => choose(m)}>
                    <span className="pay-method-icon">{m === 'pix' ? <I.pix /> : m === 'card' ? <I.card /> : <I.barcode />}</span>
                    <span><b>{m === 'pix' ? 'Pix' : m === 'card' ? 'Cartão' : 'Boleto'}</b>{m === 'card' && p.wallets && <small>Apple Pay ou Google Pay podem aparecer se disponíveis</small>}</span>
                    {selecting === m ? <Spinner /> : <I.arrow />}
                  </button>)}
                </div> : <p className="pay-instruction">Não foi possível carregar as formas de pagamento deste link. Peça à loja para verificar as contas conectadas.</p>}
              </div>}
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
              {p.status !== 'requires_method' && <div className="pay-wait"><span className="pay-dot" aria-hidden /><Swap k={p.status}>{p.status === 'processing' ? 'Processando' : 'Aguardando confirmação'}</Swap> · atualização automática</div>}
            </>
          )}
      </main></div>
      <footer className="pay-foot"><span>Página de pagamento da <Logo height={12} symbol={false} /></span><span className="pay-legal"><a href="/privacidade" target="_blank" rel="noreferrer">Privacidade</a><a href="/termos" target="_blank" rel="noreferrer">Termos</a></span></footer>
    </div>
  )
}

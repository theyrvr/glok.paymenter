import { API } from '../lib/api'
import { useCallback, useEffect, useRef, useState } from 'react'
import { useParams, useSearchParams } from 'react-router-dom'
import { I } from '../components/icons'
import { Qr } from '../components/Qr'
import { Receipt } from '../components/Receipt'
import { Barcode } from '../components/Barcode'
import { AddressFields } from '../components/AddressFields'
import { AsaasDisclosure } from '../components/AsaasDisclosure'
import { ThemeToggle } from '../components/ThemeToggle'
import { SmallFooter } from '../components/SmallFooter'
import { date, isPastCalendarDate, isValidDocument, maskDocument, maskPhone, money } from '../lib/format'
import { Button, Field, Input, Logo, Roll, RollNumber, Skeleton, Spinner } from '../ui'
import { setMeta } from '../lib/seo'
import '../styles/pay.css'

declare global {
  interface Window {
    MP_DEVICE_SESSION_ID?: string
    Sarah?: { card(opts: { publishableKey: string; style?: Record<string, string> }): SuyCard }
    /** Public SDK alias kept for checkout pages that still serve an older vault script from cache. */
    SuyPay?: { card(opts: { publishableKey: string; style?: Record<string, string> }): SuyCard }
  }
}
type SuyCard = { mount(el: HTMLElement): SuyCard; on(e: 'change', fn: (s: { complete: boolean; brand: string | null; empty: boolean }) => void): SuyCard; on(e: 'ready', fn: () => void): SuyCard; tokenize(): Promise<{ id: string; card: { brand: string; last4: string } }>; destroy(): void }

/** fetch that never shows the browser's "Failed to fetch": a dropped connection reads as plain Portuguese */
async function call(url: string, init?: RequestInit) {
  try { return await fetch(url, init) }
  catch (e) {
    if ((e as Error).name === 'AbortError') throw e
    throw new Error('Sem conexão com a Sarah agora. Confira a internet e tente de novo.')
  }
}

/** suy.js, once per page: it places Sarah's card frame (vault domain), where the number and CVV are typed */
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

/**
 * The accounts' own anti-fraud scripts, only on a card payment that may go to them: Mercado Pago's security.js
 * makes a device id (MP_DEVICE_SESSION_ID) its anti-fraud reads with the charge. Failing to load never blocks paying.
 */
function useFingerprints(list: string[] | undefined) {
  useEffect(() => {
    if (!list?.includes('mercadopago') || document.querySelector('script[data-fp="mercadopago"]')) return
    const el = document.createElement('script')
    el.src = 'https://www.mercadopago.com/v2/security.js'
    el.setAttribute('view', 'checkout')
    el.dataset.fp = 'mercadopago'
    el.async = true
    document.head.appendChild(el)
  }, [list?.join()]) // eslint-disable-line react-hooks/exhaustive-deps
}

/** One id per visit to this checkout, so the accounts' anti-fraud can tie a buyer's attempts together */
const visitId = (() => {
  let v: string | null = null
  return () => {
    if (v) return v
    try { v = sessionStorage.getItem('suypay:visit') } catch { /* private mode */ }
    if (!v) { v = crypto.randomUUID?.() ?? `${Date.now().toString(36)}${Math.random().toString(36).slice(2)}`; try { sessionStorage.setItem('suypay:visit', v) } catch { /* ignore */ } }
    return v
  }
})()

const deviceInfo = () => ({ session_id: visitId(), fingerprints: window.MP_DEVICE_SESSION_ID ? { mercadopago: window.MP_DEVICE_SESSION_ID } : undefined })

/** Card fields from Sarah's vault. This page only ever holds the token; the card data stays in the frame. */
function CardFields({ config, busy, onBack, onPay }: { config: { script: string; publishable_key: string; fingerprints?: string[] }; busy: boolean; onBack: () => void; onPay: (card: { vault_token: string; holder_name: string }) => Promise<void> }) {
  const box = useRef<HTMLDivElement>(null)
  const card = useRef<SuyCard | null>(null)
  const [holder, setHolder] = useState('')
  const [complete, setComplete] = useState(false)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [tokenizing, setTokenizing] = useState(false)
  const [ready, setReady] = useState(false)
  useFingerprints(config.fingerprints)
  useEffect(() => {
    let alive = true
    loadScript(config.script).then(() => {
      const vault = window.Sarah?.card ? window.Sarah : window.SuyPay
      if (!alive || !box.current || !vault?.card) return
      const css = getComputedStyle(document.body)
      card.current = vault.card({ publishableKey: config.publishable_key, style: { text: css.color, size: '16px', radius: '10px' } })
        .on('ready', () => alive && setReady(true)).mount(box.current).on('change', (st) => setComplete(st.complete))
    }).catch((e) => alive && setLoadError(e.message))
    // a frame that never answers (blocked by an extension, the vault out) must not leave a skeleton forever
    const slow = setTimeout(() => { if (alive) setLoadError((e) => e ?? 'Os campos de cartão não carregaram.') }, 15000)
    return () => { alive = false; clearTimeout(slow); card.current?.destroy(); card.current = null }
  }, [config.script, config.publishable_key])
  useEffect(() => { if (ready) setLoadError(null) }, [ready])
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
    <p className="pay-instruction">Os dados do cartão vão direto para o cofre da Sarah. A loja não vê o número.</p>
    <Field label="Nome impresso no cartão"><Input value={holder} onChange={(e) => setHolder(e.target.value.toUpperCase())} autoComplete="cc-name" /></Field>
    {loadError ? <p className="pay-error pay-error-inline" role="alert">{loadError} Escolha outra forma ou recarregue a página.</p> : <div ref={box} className={`pay-card-frame ${ready ? '' : 'is-loading'}`}>{!ready && <div className="pay-card-skel" aria-label="Carregando os campos do cartão"><Skeleton h={44} r={10} /><div className="pay-payer-row"><Skeleton h={44} r={10} /><Skeleton h={44} r={10} /></div></div>}</div>}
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
  woovi: 'Woovi', efi: 'Efí', mercadopago: 'Mercado Pago', stripe: 'Stripe', appmax: 'Appmax', inter: 'Inter', asaas: 'Asaas',
  pagarme: 'Pagar.me', pagbank: 'PagBank', abacatepay: 'AbacatePay',
}

const METHOD_NAME: Record<string, string> = { pix: 'Pix', card: 'cartão', boleto: 'boleto' }

type CheckoutWalletBaas = { confirmed: boolean; eligible_methods: string[]; seal_url: string | null }

/** While the link loads: the card's own shape (who, how much, the choices), so nothing jumps when it arrives */
function PaySkeleton() {
  return <div aria-busy="true" aria-label="Carregando a cobrança">
    <div className="pay-head"><Skeleton h={16} w={180} /><Skeleton h={52} w={210} r={10} /><Skeleton h={16} w={150} /></div>
    <div className="pay-body pay-choose"><Skeleton h={22} w={160} /><div className="pay-methods">{[1, 2, 3].map((i) => <Skeleton key={i} h={62} r={12} />)}</div></div>
  </div>
}

/**
 * How long the Pix code still works, counting down in place (the digits roll). Far deadlines read as a date.
 * When it runs out the page asks for the payment again, which then shows the link as expired.
 */
function ExpiresIn({ at, onEnd }: { at: string; onEnd: () => void }) {
  const end = new Date(at).getTime()
  const [now, setNow] = useState(() => Date.now())
  const left = Math.max(0, end - now)
  useEffect(() => {
    if (!Number.isFinite(end) || left > 86400_000) return
    if (left <= 0) { onEnd(); return }
    const t = setTimeout(() => setNow(Date.now()), 1000 - (Date.now() % 1000))
    return () => clearTimeout(t)
  }, [now, end]) // eslint-disable-line react-hooks/exhaustive-deps
  if (!Number.isFinite(end)) return null
  if (left > 86400_000) return <small className="pay-note">Vale até {date(at)}</small>
  const s = Math.floor(left / 1000), h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = s % 60
  const text = h ? `${h}:${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}` : `${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}`
  return <small className={`pay-note pay-expires ${left < 120_000 ? 'is-ending' : ''}`}>
    <span className="sr-only">O código vale por mais {h ? `${h} h ` : ''}{m} min</span>
    <span aria-hidden>Vale por <Roll value={text} /></span>
  </small>
}

function PixDetails({ action, merchant, copied, onCopy, onRefresh }: { action: { qr_code: string; qr_code_base64?: string | null; expires_at?: string | null; due_date?: string | null }; merchant: string; copied: boolean; onCopy: () => void; onRefresh: () => void }) {
  const [expired, setExpired] = useState(() => !!action.expires_at && new Date(action.expires_at).getTime() <= Date.now())
  const expire = () => { setExpired(true); onRefresh() }
  if (expired) return <div className="pay-body pay-state"><h2>Este código Pix venceu</h2><p>Peça uma nova cobrança para {merchant}.</p></div>
  return <div className="pay-body">
    <h2>Pague com Pix</h2>
    <Qr value={action.qr_code} image={action.qr_code_base64} size={220} />
    <div className="pay-line pay-pix-code mono" aria-label="Código Pix copia e cola">{action.qr_code}</div>
    <ol className="pay-steps">
      <li>Abra o app do seu banco e escolha <b>Pix</b>.</li>
      <li>Escaneie o QR Code ou use o <b>Pix copia e cola</b>.</li>
      <li>Confirme no app.</li>
    </ol>
    <Button variant="primary" size="lg" block icon={copied ? <I.check /> : <I.copy />} onClick={onCopy}>{copied ? 'Código copiado' : 'Copiar código Pix'}</Button>
    {action.due_date && <small className="pay-note">Vencimento em {date(action.due_date, false)}</small>}
    {action.expires_at && <ExpiresIn at={action.expires_at} onEnd={expire} />}
  </div>
}

/** Tells the page that opened this one in a frame (checkout.js) how the payment is going. Status only, nothing about the buyer. */
function notifyParent(id: string, status: string) {
  if (window.parent === window) return
  window.parent.postMessage({ source: 'suypay-checkout', type: 'status', id, status }, '*')
}

/**
 * The page a merchant sends to the customer: amount, the ways to pay, then the Pix QR code or boleto, and the result
 * arriving by itself. Public (no login); the link carries an unguessable token. With `embed=1` it is drawn for
 * checkout.js, inside the merchant's own site.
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
  const [payer, setPayer] = useState({ document: '', email: '', phone: '', zip: '', street: '', number: '', neighborhood: '', city: '', state: '' })
  const [touched, setTouched] = useState<Record<string, boolean>>({})
  const [scene, setScene] = useState<'in' | 'out' | null>(null)
  // the receipt prints when this page saw the payment happen; a link opened already paid shows it printed. The
  // receipt is keyed by it: it mounts with the payment, a moment before this page knows the payment just happened
  const [printed, setPrinted] = useState(false)
  const token = params.get('t') ?? ''
  const embed = params.get('embed') === '1'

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
  // It leaves the way it came (fading, the mark shrinking), uncovering the receipt underneath.
  const lastStatus = useRef<string | null>(null)
  useEffect(() => {
    if (!p) return
    const before = lastStatus.current
    lastStatus.current = p.status
    if (before !== p.status && id) notifyParent(id, p.status)
    if (!before || !['requires_method', 'pending', 'processing'].includes(before) || !['succeeded', 'partially_refunded'].includes(p.status)) return
    // On a phone the buyer pays in the bank's app, with this page in the background: the celebration waits until
    // they come back to it, instead of playing (and ending) where nobody sees it.
    let out: ReturnType<typeof setTimeout>, gone: ReturnType<typeof setTimeout>
    const play = () => {
      if (document.visibilityState === 'hidden') return
      document.removeEventListener('visibilitychange', play)
      setScene('in'); setPrinted(true)
      out = setTimeout(() => setScene('out'), 1900)
      gone = setTimeout(() => setScene(null), 1900 + 460)
    }
    document.addEventListener('visibilitychange', play)
    play()
    return () => { document.removeEventListener('visibilitychange', play); clearTimeout(out); clearTimeout(gone) }
  }, [p?.id, p?.status]) // eslint-disable-line react-hooks/exhaustive-deps

  // a declined card or a failed attempt comes back as a link to pay again, with what went wrong
  useEffect(() => { if (p?.last_error && p.status === 'requires_method') { setCollecting(null); setCardStep(false) } }, [p?.last_error?.at]) // eslint-disable-line

  const choose = async (method: string, withDetails = false, card?: { vault_token: string; holder_name: string }) => {
    if (selecting) return
    if (!withDetails && p?.method_requirements?.[method]?.length) { setCollecting(method); setTouched({}); setActionError(null); return }
    // card with Sarah's fields: the buyer types the card before anything is reserved
    if (method === 'card' && p?.card_fields && !card) { setCardStep(true); setActionError(null); return }
    setSelecting(method); setActionError(null)
    try {
      const customer = withDetails ? {
        document: payer.document.trim() || undefined, email: payer.email.trim() || undefined, phone: payer.phone.trim() || undefined,
        address: p?.method_requirements?.[method]?.includes('address') ? {
          zip: payer.zip.trim(), street: payer.street.trim(), number: payer.number.trim(), neighborhood: payer.neighborhood.trim() || undefined, city: payer.city.trim(), state: payer.state.trim().toUpperCase(),
        } : undefined,
      } : undefined
      const r = await call(`${API}/public/payments/${encodeURIComponent(id ?? '')}/select-method`, {
        method: 'POST', headers: { 'Content-Type': 'application/json', 'x-payment-token': token },
        body: JSON.stringify({ method, customer, card, tracking: trackingFrom(params), device: deviceInfo() }), cache: 'no-store',
      })
      if (!r.ok) {
        const result = await r.json().catch(() => null)
        throw new Error(result?.error?.message ?? (r.status === 429 ? 'Muitas tentativas seguidas. Espere um minuto e tente de novo.' : 'Não conseguimos preparar essa forma. Tente novamente.'))
      }
      const result = await r.json().catch(() => null)
      if (result?.status === 'requires_method' && result.last_error) {
        // A recoverable gateway rejection is already in this response; render it without waiting for a second GET.
        setP((current: any) => current ? { ...current, status: 'requires_method', method: null, last_error: result.last_error } : current)
        setCollecting(null); setCardStep(false)
        void load().catch(() => null) // refresh available methods in the background; the failure is already visible
      } else {
        await load(); setCollecting(null); setCardStep(false)
      }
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
      // inside checkout.js the confirmation opens on top, where the bank's page can run
      if (embed) window.open(url.href, '_blank', 'noopener'); else window.location.assign(url.href)
    } catch { setActionError('O endereço de confirmação é inválido. Peça um novo link a quem enviou a cobrança.') }
  }

  const na = p?.next_action
  const needed: string[] = collecting ? p?.method_requirements?.[collecting] ?? [] : []
  // each field says what is wrong with it once the buyer left it (or tried to continue), never while typing the first digits
  const fieldError: Record<string, string | null> = {
    document: !payer.document.trim() ? 'Escreva o CPF ou CNPJ.' : !isValidDocument(payer.document) ? 'Esse CPF ou CNPJ não é válido. Confira os números.' : null,
    email: !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(payer.email.trim()) ? 'Escreva um e-mail válido, como nome@email.com.' : null,
    phone: payer.phone.replace(/\D/g, '').length < 10 ? 'Escreva o celular com DDD.' : null,
    zip: payer.zip.replace(/\D/g, '').length !== 8 ? 'O CEP tem 8 números.' : null,
    street: !payer.street.trim() ? 'Escreva a rua.' : null,
    number: !payer.number.trim() ? 'Escreva o número (ou S/N).' : null,
    city: !payer.city.trim() ? 'Escreva a cidade.' : null,
    state: payer.state.trim().length !== 2 ? 'Use a sigla, como SP.' : null,
  }
  const fieldsOf = (f: string) => (f === 'address' ? ['zip', 'street', 'number', 'city', 'state'] : [f])
  const payerReady = needed.flatMap(fieldsOf).every((f) => !fieldError[f])
  const err = (f: string) => (touched[f] ? fieldError[f] : null)
  const blur = (f: string) => () => setTouched((t) => ({ ...t, [f]: true }))
  const submitPayer = () => {
    if (!payerReady) { setTouched(Object.fromEntries(needed.flatMap(fieldsOf).map((f) => [f, true]))); return }
    if (collecting === 'card' && p.card_fields) setCardStep(true); else void choose(collecting!, true)
  }
  const paid = p && ['succeeded', 'partially_refunded'].includes(p.status)
  const closed = p && ['failed', 'canceled', 'refunded'].includes(p.status)
  const unavailableMessage = Object.values(p?.unavailable_methods ?? {})[0] as string | undefined
  const walletBaas: CheckoutWalletBaas | null | undefined = p?.wallet_baas
  const confirmedWallet = walletBaas?.confirmed ? walletBaas : null
  const chosenMethod = collecting ?? (cardStep ? 'card' : selecting)
  const showWalletDisclosure = walletBaas && (walletBaas.confirmed || walletBaas.eligible_methods.some((method) => !chosenMethod || method === chosenMethod))
  const summary = p && <div className="pay-head">
    <div className="pay-head-top"><span className="pay-kicker sweep">{p.merchant_logo && <img className="pay-merchant-logo" src={p.merchant_logo} alt="" width={28} height={28} />}Cobrança de {p.merchant}</span>{p.mode === 'test' && <span className="pay-test">Ambiente de teste</span>}</div>
    <h1 className="pay-amount"><RollNumber value={p.amount} format={money} /></h1>
    <span className="pay-label">{p.description || `Pagamento para ${p.merchant}`}</span>
    {showWalletDisclosure && <AsaasDisclosure sealUrl={walletBaas.seal_url}>
      {walletBaas.confirmed ? 'O Asaas é responsável pelo processamento deste pagamento.' : 'O Asaas poderá processar este pagamento se a cobrança passar pela Carteira.'}
    </AsaasDisclosure>}
  </div>

  return (
    <div className={`pay-page ${embed ? 'is-embed' : ''}`}>
      {scene && <div className={`pay-success-screen ${scene === 'out' ? 'is-leaving' : ''}`} role="status" aria-live="polite"><div className="pay-success-mark"><I.check /></div><strong>Pagamento confirmado</strong><span className="num">{p ? money(p.amount) : ''}</span></div>}
      {!embed && <header className="pay-top"><div className="pay-brand"><Logo height={23} /><span className="pay-brand-divider" /><span>Pagamento</span></div><ThemeToggle /></header>}
      <div className="pay-main"><main className="pay-card">
        {error && !p ? <div className="pay-state" role="alert"><span className="pay-ic is-bad"><I.x /></span><h1>Não conseguimos abrir o link</h1><p>{error}</p><Button variant="secondary" onClick={() => { setError(null); void load().catch((e) => setError(e.message)) }}>Tentar novamente</Button></div>
          : !p ? <PaySkeleton />
          : paid ? (
            p.receipt ? <Receipt key={printed ? 'print' : 'still'} r={p.receipt} paymentId={p.id} token={token} merchant={p.merchant} logo={p.merchant_logo} description={p.description} mode={p.mode}
              walletBaas={confirmedWallet} print={printed} delay={printed ? 2250 : 0} refunded={p.status === 'refunded'} />
              : <>{confirmedWallet && summary}<div className="pay-state" role="status"><span className="pay-ic is-ok"><I.check /></span><h2>Pagamento confirmado</h2></div></>
          ) : p.status === 'refunded' && p.receipt ? (
            <Receipt r={p.receipt} paymentId={p.id} token={token} merchant={p.merchant} logo={p.merchant_logo} description={p.description} mode={p.mode} walletBaas={confirmedWallet} print={false} refunded />
          ) : closed ? (
            <>{summary}<div className="pay-state" role="status"><span className="pay-ic is-bad"><I.x /></span><h2>{p.status === 'refunded' ? 'Pagamento devolvido' : p.status === 'canceled' ? 'Cobrança cancelada' : 'Pagamento não concluído'}</h2><p>{p.status === 'refunded' ? `Peça detalhes a ${p.merchant}.` : p.failure_message ? `${p.failure_message} Peça um novo link para ${p.merchant}.` : `Peça um novo link para ${p.merchant}.`}</p></div></>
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
              {error && <p className="pay-error" role="status">Sem conexão agora. Tentando de novo.</p>}
              {p.status === 'requires_method' && p.last_error && !collecting && !cardStep && <p key={p.last_error.at} className="pay-error pay-attempt" role="alert"><b>{p.last_error.method === 'card' ? 'Cartão não aprovado.' : `Não deu para gerar o ${METHOD_NAME[p.last_error.method] ?? 'pagamento'}.`}</b> {p.last_error.message}</p>}
              {p.status === 'requires_method' && <div className="pay-body pay-choose">
                <h2>{cardStep ? 'Dados do cartão' : collecting ? 'Seus dados' : 'Escolha como pagar'}</h2>
                {cardStep && p.card_fields ? <CardFields config={p.card_fields} busy={selecting === 'card'} onBack={() => { setCardStep(false); setActionError(null) }}
                  onPay={(card) => choose('card', !!collecting, card)} />
                : collecting ? <div className="pay-payer-fields">
                  <p className="pay-instruction">Para pagar com {METHOD_NAME[collecting]}, {p.merchant} precisa destes dados.</p>
                  {needed.includes('document') && <Field label="CPF ou CNPJ" error={err('document')}><Input value={payer.document} onChange={(e) => setPayer({ ...payer, document: maskDocument(e.target.value) })} onBlur={blur('document')} inputMode="numeric" autoComplete="off" aria-invalid={!!err('document')} /></Field>}
                  {needed.includes('email') && <Field label="E-mail" error={err('email')}><Input type="email" value={payer.email} onChange={(e) => setPayer({ ...payer, email: e.target.value })} onBlur={blur('email')} autoComplete="email" aria-invalid={!!err('email')} /></Field>}
                  {needed.includes('phone') && <Field label="Celular" error={err('phone')}><Input value={payer.phone} onChange={(e) => setPayer({ ...payer, phone: maskPhone(e.target.value) })} onBlur={blur('phone')} inputMode="tel" autoComplete="tel" aria-invalid={!!err('phone')} /></Field>}
                  {needed.includes('address') && <AddressFields value={payer} onChange={(a) => setPayer((cur) => ({ ...cur, ...a }))} onBlur={blur}
                    errors={{ zip: err('zip'), street: err('street'), number: err('number'), city: err('city'), state: err('state') }} />}
                  <div className="pay-payer-actions"><Button variant="ghost" onClick={() => { setCollecting(null); setActionError(null) }}>Voltar</Button><Button variant="primary" loading={!!selecting} onClick={submitPayer}>Continuar</Button></div>
                </div> : (p.available_methods ?? []).length ? <div className="pay-methods">
                  {(['pix', 'card', 'boleto'] as const).filter((m) => p.available_methods.includes(m)).map((m) => <button key={m} type="button" className="pay-method" disabled={!!selecting} onClick={() => choose(m)}>
                    <span className="pay-method-icon">{m === 'pix' ? <I.pix /> : m === 'card' ? <I.card /> : <I.barcode />}</span>
                    <span><b>{m === 'pix' ? 'Pix' : m === 'card' ? 'Cartão' : 'Boleto'}</b><small>{m === 'pix' ? 'Aprovação na hora' : m === 'card' ? (p.wallets ? 'Crédito, Apple Pay ou Google Pay' : 'Crédito') : 'Compensa em até 2 dias úteis'}</small></span>
                    {selecting === m ? <Spinner /> : <I.arrow />}
                  </button>)}
                </div> : <p className="pay-instruction">{unavailableMessage
                  ? p.last_error ? `Nenhuma forma está disponível para este valor. Peça a ${p.merchant} um novo link.` : `${unavailableMessage} Peça a ${p.merchant} um novo link com um valor aceito.`
                  : `Este link não tem formas de pagamento disponíveis agora. Avise ${p.merchant}.`}</p>}
              </div>}
              {actionError && <p className="pay-error" role="alert">{actionError}</p>}
              {p.status === 'processing' && <div className="pay-state"><Spinner /><h2>Confirmando o pagamento</h2><p>{p.method === 'card' ? 'O banco está analisando o cartão. Leva poucos segundos.' : 'Leva poucos segundos.'}</p></div>}
              {p.status === 'pending' && na?.type === 'pix_qr' && p.test_provider !== 'sandbox' && (
                <PixDetails key={`${na.qr_code}:${na.expires_at ?? ''}`} action={{ ...na, due_date: na.due_date ?? p.pix_due_date }} merchant={p.merchant} copied={copied} onCopy={() => void copy(na.qr_code)} onRefresh={() => void load().catch(() => null)} />
              )}
              {p.status === 'pending' && na?.type === 'boleto' && p.test_provider !== 'sandbox' && (
                <div className="pay-body">
                  <h2>Pague o boleto</h2>
                  {na.barcode && <div className="pay-barcode"><Barcode digits={na.barcode} /></div>}
                  {(na.digitable_line || na.barcode) && <><div className="pay-line mono" aria-label="Linha digitável">{na.digitable_line ?? na.barcode}</div>
                  <Button variant="primary" size="lg" block icon={copied ? <I.check /> : <I.copy />} onClick={() => copy((na.digitable_line ?? na.barcode).replace(/\D/g, ''))}>{copied ? 'Código copiado' : 'Copiar linha digitável'}</Button></>}
                  {(na.pdf || na.url) && <Button variant="secondary" size="lg" block iconRight={<I.external />} onClick={() => openBoleto(na.pdf ?? na.url)}>{na.pdf ? 'Baixar boleto em PDF' : 'Abrir boleto'}</Button>}
                  <ol className="pay-steps">
                    <li>No app do banco, escolha <b>Pagar boleto</b>.</li>
                    <li>Aponte a câmera para o código de barras ou cole a <b>linha digitável</b>.</li>
                    <li>Pague até o vencimento.</li>
                  </ol>
                  {na.due_date && <small className="pay-note">{isPastCalendarDate(na.due_date) ? `Venceu em ${date(na.due_date, false)}. Peça um novo boleto para ${p.merchant}.` : `Vence em ${date(na.due_date, false)}. O banco confirma em até 2 dias úteis depois do pagamento.`}</small>}
                </div>
              )}
              {p.status === 'pending' && na?.type === 'redirect' && <div className="pay-body"><h2>{p.method === 'card' ? 'Pagar com cartão' : 'Confirme o pagamento'}</h2><p className="pay-instruction">{p.method === 'card' ? 'Os dados do cartão são preenchidos na página segura de pagamento.' : 'Seu banco pediu uma confirmação para concluir o pagamento.'}</p><Button variant="primary" size="lg" block iconRight={<I.external />} onClick={() => openRedirect(na.url)}>{p.method === 'card' ? 'Abrir pagamento seguro' : 'Confirmar no banco'}</Button></div>}
              {p.status === 'pending' && !p.can_simulate && !['pix_qr', 'boleto', 'redirect'].includes(na?.type) && <div className="pay-state"><Spinner /><h2>Confirmando o pagamento</h2><p>A conta de {p.merchant} ainda está processando.</p></div>}
            </>
          )}
      </main></div>
      {!embed && <SmallFooter newTab />}
    </div>
  )
}

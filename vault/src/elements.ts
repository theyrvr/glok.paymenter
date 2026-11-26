// The card fields: a page of the vault itself, shown in an iframe on the merchant's checkout. The number, expiry and
// CVC are typed here and posted straight to the vault, so the merchant's page (and Sarah's app) never see them and
// stay in PCI SAQ A. suy.js is the small script the merchant loads to place the iframe and ask for a token.

const COLOR = /^#[0-9a-f]{3,8}$|^rgba?\([\d\s.,%]+\)$/i
const FONTS = ['system-ui', 'Inter', 'Roboto', 'Arial', 'Helvetica', 'Georgia']

export function frameHtml(nonce: string) {
  return `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Cartão</title><style nonce="${nonce}">
:root{--text:#111;--muted:#6b7280;--border:#d1d5db;--focus:#2563eb;--error:#dc2626;--bg:#fff;--radius:8px;--font:system-ui;--size:16px}
*{box-sizing:border-box}html,body{margin:0;background:transparent;font-family:var(--font),system-ui,sans-serif;font-size:var(--size);color:var(--text)}
.row{display:flex;gap:8px}.f{display:flex;flex-direction:column;gap:4px;flex:1;margin-bottom:8px}
label{font-size:.8em;color:var(--muted)}
input{width:100%;padding:10px 12px;border:1px solid var(--border);border-radius:var(--radius);background:var(--bg);color:var(--text);font:inherit;outline:none}
input:focus{border-color:var(--focus);box-shadow:0 0 0 3px color-mix(in srgb,var(--focus) 20%,transparent)}
input[aria-invalid=true]{border-color:var(--error)}
.err{min-height:1.1em;font-size:.8em;color:var(--error)}
</style></head><body>
<div class="f"><label for="n">Número do cartão</label><input id="n" inputmode="numeric" autocomplete="cc-number" placeholder="0000 0000 0000 0000" maxlength="23"></div>
<div class="row"><div class="f"><label for="e">Validade</label><input id="e" inputmode="numeric" autocomplete="cc-exp" placeholder="MM/AA" maxlength="5"></div>
<div class="f"><label for="c">CVV</label><input id="c" inputmode="numeric" autocomplete="cc-csc" placeholder="123" maxlength="4"></div></div>
<div class="err" id="err" role="alert"></div>
<script nonce="${nonce}">
(() => {
  const q = new URLSearchParams(location.search), pk = q.get('pk') || '', parentOrigin = q.get('origin') || ''
  const n = document.getElementById('n'), e = document.getElementById('e'), c = document.getElementById('c'), err = document.getElementById('err')
  const dig = (s) => s.replace(/\\D/g, '')
  // Elo and Hipercard first: their ranges sit inside Visa's and Mastercard's (the vault checks the full table again)
  const brand = (d) => /^(401178|401179|431274|438935|451416|457393|45763[12]|504175|506699|5067|509|627780|636297|636368|6500|6504|6505|6507|6509|6516|6550)/.test(d) ? 'elo' : /^(606282|3841[046]0)/.test(d) ? 'hipercard' : /^3[47]/.test(d) ? 'american-express' : /^4/.test(d) ? 'visa' : /^(5[1-5]|2(2[2-9]|[3-6]|7[01]|720))/.test(d) ? 'mastercard' : null
  const luhn = (d) => { let s = 0; for (let i = 0; i < d.length; i++) { let x = +d[d.length - 1 - i]; if (i % 2) { x *= 2; if (x > 9) x -= 9 } s += x } return d.length >= 13 && s % 10 === 0 }
  const send = (msg) => { if (parentOrigin) parent.postMessage({ source: 'suypay-card', ...msg }, parentOrigin) }
  const state = () => {
    const d = dig(n.value), ex = dig(e.value), cv = dig(c.value), b = brand(d)
    return { brand: b, empty: !d && !ex && !cv, complete: luhn(d) && ex.length === 4 && cv.length === (b === 'american-express' ? 4 : 3) }
  }
  n.addEventListener('input', () => { const d = dig(n.value).slice(0, 19); n.value = brand(d) === 'american-express' ? d.replace(/^(\\d{4})(\\d{0,6})(\\d{0,5}).*/, (m, a, b, c) => [a, b, c].filter(Boolean).join(' ')) : d.replace(/(\\d{4})(?=\\d)/g, '$1 '); n.removeAttribute('aria-invalid'); send({ type: 'change', state: state() }) })
  e.addEventListener('input', () => { const d = dig(e.value).slice(0, 4); e.value = d.length > 2 ? d.slice(0, 2) + '/' + d.slice(2) : d; e.removeAttribute('aria-invalid'); send({ type: 'change', state: state() }) })
  c.addEventListener('input', () => { c.value = dig(c.value).slice(0, 4); c.removeAttribute('aria-invalid'); send({ type: 'change', state: state() }) })
  const field = { number: n, expiry: e, cvc: c }
  const style = (s) => {
    const root = document.documentElement.style
    for (const [k, v] of Object.entries(s || {})) {
      if (['text', 'muted', 'border', 'focus', 'error', 'bg'].includes(k) && ${COLOR}.test(String(v))) root.setProperty('--' + k, v)
      if (k === 'radius' && /^\\d{1,2}px$/.test(String(v))) root.setProperty('--radius', v)
      if (k === 'size' && /^\\d{2}px$/.test(String(v))) root.setProperty('--size', v)
      if (k === 'font' && ${JSON.stringify(FONTS)}.includes(v)) root.setProperty('--font', v)
    }
  }
  addEventListener('message', async (ev) => {
    if (ev.source !== parent || ev.origin !== parentOrigin || !ev.data || ev.data.target !== 'suypay-card') return
    if (ev.data.type === 'style') return style(ev.data.style)
    if (ev.data.type === 'focus') return n.focus()
    if (ev.data.type !== 'tokenize') return
    const ex = dig(e.value)
    try {
      const r = await fetch('/v1/tokens', { method: 'POST', headers: { 'content-type': 'application/json' }, credentials: 'omit',
        body: JSON.stringify({ publishable_key: pk, origin: parentOrigin, number: dig(n.value), exp_month: ex.slice(0, 2), exp_year: ex.slice(2), cvc: dig(c.value) }) })
      const j = await r.json()
      if (!r.ok) { err.textContent = j.error?.message || 'Não deu para salvar o cartão.'; if (field[j.error?.field]) field[j.error.field].setAttribute('aria-invalid', 'true'); return send({ type: 'result', id: ev.data.id, error: j.error || { message: err.textContent } }) }
      err.textContent = ''
      send({ type: 'result', id: ev.data.id, token: j })
    } catch { err.textContent = 'Sem conexão. Tente de novo.'; send({ type: 'result', id: ev.data.id, error: { message: err.textContent } }) }
  })
  send({ type: 'ready' })
})()
</script></body></html>`
}

/** Loaded by the merchant: Sarah.card({ publishableKey }).mount('#card'); const { id } = await card.tokenize(). */
export const SUY_JS = `(() => {
  const script = document.currentScript, vault = new URL(script.src).origin
  const card = (opts) => {
    if (!opts || !opts.publishableKey) throw new Error('Sarah.card: publishableKey é obrigatório')
    let frame, ready, pending = new Map(), listeners = {}, seq = 0
    const post = (m) => frame && frame.contentWindow.postMessage({ target: 'suypay-card', ...m }, vault)
    const onMsg = (ev) => {
      if (ev.origin !== vault || !frame || ev.source !== frame.contentWindow || !ev.data || ev.data.source !== 'suypay-card') return
      const d = ev.data
      if (d.type === 'ready') { ready(); if (opts.style) post({ type: 'style', style: opts.style }); (listeners.ready || []).forEach((f) => f()) }
      if (d.type === 'change') (listeners.change || []).forEach((f) => f(d.state))
      if (d.type === 'result' && pending.has(d.id)) { const p = pending.get(d.id); pending.delete(d.id); d.error ? p.reject(Object.assign(new Error(d.error.message), d.error)) : p.resolve(d.token) }
    }
    const isReady = new Promise((r) => (ready = r))
    return {
      mount(target) {
        const el = typeof target === 'string' ? document.querySelector(target) : target
        frame = document.createElement('iframe')
        frame.src = vault + '/elements/v1/frame?pk=' + encodeURIComponent(opts.publishableKey) + '&origin=' + encodeURIComponent(location.origin)
        frame.title = 'Dados do cartão'
        frame.setAttribute('allow', 'payment')
        frame.style.cssText = 'border:0;width:100%;height:' + (opts.height || 150) + 'px;display:block'
        addEventListener('message', onMsg)
        el.appendChild(frame)
        return this
      },
      on(event, fn) { (listeners[event] = listeners[event] || []).push(fn); return this },
      focus() { post({ type: 'focus' }) },
      async tokenize() {
        await isReady
        const id = ++seq
        return new Promise((resolve, reject) => { pending.set(id, { resolve, reject }); post({ type: 'tokenize', id }) })
      },
      destroy() { removeEventListener('message', onMsg); frame && frame.remove(); frame = null },
    }
  }
  // Sarah is the current API; SuyPay remains the same object for pages that have not changed their integration yet.
  const api = window.Sarah || window.SuyPay || {}
  if (window.Sarah && window.SuyPay && window.Sarah !== window.SuyPay) Object.assign(api, window.SuyPay, window.Sarah)
  window.Sarah = api
  window.SuyPay = api
  Object.assign(api, { card })
})()
`

/*! Sarah Checkout — https://docs.sarah.rest/checkout-embed
 * The payment page on top of the merchant's own site, without leaving it.
 *   <script src="https://www.sarah.rest/checkout.js" defer></script>
 *   Sarah.checkout({ url: payment.payment_url, onSuccess: function (r) { ... }, onClose: function (r) { ... } })
 * Or with no code: <button data-sarah-checkout="<payment_url>">Pagar</button>
 * `SuyPay.checkout` and `data-suypay-checkout` remain supported for existing sites.
 * The page inside says only how the payment is going (status); the confirmation that counts is the webhook.
 */
(function () {
  // Sarah is the public name. Keep the original object too: storefronts may load an older utm.js or checkout.js
  // from cache, and their integration must keep working while the brand changes.
  var api = window.Sarah || window.SuyPay || {}
  if (window.Sarah && window.SuyPay && window.Sarah !== window.SuyPay) Object.assign(api, window.SuyPay, window.Sarah)
  window.Sarah = api
  window.SuyPay = api
  if (api.checkout) return
  var STYLE = 'suypay-checkout-style'
  var css = [
    '.suy-co{position:fixed;inset:0;z-index:2147483000;display:grid;place-items:center;padding:16px;background:rgba(8,5,8,.62);backdrop-filter:blur(6px);-webkit-backdrop-filter:blur(6px);animation:suy-co-in .22s cubic-bezier(.25,1,.5,1)}',
    '.suy-co.is-closing{animation:suy-co-out .22s cubic-bezier(.25,1,.5,1) forwards}',
    '.suy-co-box{position:relative;width:100%;max-width:520px;height:min(760px,calc(100dvh - 32px));border-radius:24px;overflow:hidden;background:#161417;box-shadow:0 30px 80px -20px rgba(0,0,0,.55);animation:suy-co-box .42s cubic-bezier(.05,.7,.1,1)}',
    '.suy-co.is-closing .suy-co-box{animation:suy-co-box-out .22s cubic-bezier(.25,1,.5,1) forwards}',
    '.suy-co iframe{display:block;width:100%;height:100%;border:0;background:transparent}',
    '.suy-co-x{position:absolute;top:12px;right:12px;z-index:1;width:36px;height:36px;border:0;border-radius:50%;display:grid;place-items:center;background:rgba(0,0,0,.35);color:#fff;cursor:pointer;font:400 22px/1 system-ui}',
    '.suy-co-x:focus-visible{outline:2px solid #fff;outline-offset:2px}',
    '@media (max-width:639px){.suy-co{padding:0;place-items:end stretch}.suy-co-box{max-width:none;height:94dvh;border-radius:24px 24px 0 0;animation-name:suy-co-sheet}.suy-co.is-closing .suy-co-box{animation-name:suy-co-sheet-out}}',
    '@keyframes suy-co-in{from{opacity:0}}@keyframes suy-co-out{to{opacity:0}}',
    '@keyframes suy-co-box{from{opacity:0;transform:translateY(16px) scale(.97)}}@keyframes suy-co-box-out{to{opacity:0;transform:translateY(8px) scale(.98)}}',
    '@keyframes suy-co-sheet{from{transform:translateY(100%)}}@keyframes suy-co-sheet-out{to{transform:translateY(100%)}}',
  ].join('')

  var current = null

  function checkout(opts) {
    if (!opts || !opts.url) throw new Error('Sarah.checkout: url (o payment_url da cobrança) é obrigatório')
    var url
    try { url = new URL(opts.url, location.href) } catch (e) { throw new Error('Sarah.checkout: url inválida') }
    if (url.protocol !== 'https:' && url.hostname !== 'localhost' && !/\.localhost$/.test(url.hostname)) throw new Error('Sarah.checkout: use o payment_url (https)')
    if (current) current.close()
    // UTMs saved by utm.js travel along, as on a normal link
    if (api.withUtm) url = new URL(api.withUtm(url.href))
    url.searchParams.set('embed', '1')
    if (!document.getElementById(STYLE)) { var st = document.createElement('style'); st.id = STYLE; st.textContent = css; document.head.appendChild(st) }

    var layer = document.createElement('div')
    layer.className = 'suy-co'
    layer.setAttribute('role', 'dialog')
    layer.setAttribute('aria-modal', 'true')
    layer.setAttribute('aria-label', 'Pagamento')
    var box = document.createElement('div')
    box.className = 'suy-co-box'
    var frame = document.createElement('iframe')
    frame.src = url.href
    frame.title = 'Pagamento'
    frame.setAttribute('allow', 'payment; clipboard-write')
    var x = document.createElement('button')
    x.type = 'button'
    x.className = 'suy-co-x'
    x.setAttribute('aria-label', 'Fechar')
    x.textContent = '×'
    box.appendChild(x); box.appendChild(frame); layer.appendChild(box)
    var before = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    document.body.appendChild(layer)
    var focusBack = document.activeElement
    x.focus()

    var status = null, timer = null, closed = false
    function onMsg(ev) {
      // `suypay-checkout` is the legacy postMessage protocol identifier, deliberately kept for embeds already sent.
      if (ev.source !== frame.contentWindow || ev.origin !== url.origin || !ev.data || ev.data.source !== 'suypay-checkout') return
      if (ev.data.type !== 'status') return
      status = ev.data.status
      var r = { id: ev.data.id, status: status }
      if (opts.onStatus) opts.onStatus(r)
      if (status === 'succeeded' || status === 'partially_refunded') {
        if (opts.onSuccess) opts.onSuccess(r)
        // the page plays its "Pagamento confirmado" first
        if (opts.closeOnSuccess !== false) timer = setTimeout(close, 2600)
      }
    }
    function onKey(e) { if (e.key === 'Escape') close() }
    function close() {
      if (closed) return
      closed = true
      clearTimeout(timer)
      removeEventListener('message', onMsg)
      removeEventListener('keydown', onKey)
      layer.classList.add('is-closing')
      setTimeout(function () { layer.remove(); document.body.style.overflow = before; if (focusBack && focusBack.focus) focusBack.focus() }, 220)
      current = null
      if (opts.onClose) opts.onClose({ status: status })
    }
    addEventListener('message', onMsg)
    addEventListener('keydown', onKey)
    x.addEventListener('click', close)
    layer.addEventListener('click', function (e) { if (e.target === layer) close() })
    current = { close: close }
    return current
  }

  // <button data-sarah-checkout="https://checkout.sarah.rest/pay_...?t=...">
  // The old data-suypay-checkout spelling remains an alias.
  document.addEventListener('click', function (e) {
    var el = e.target && e.target.closest && e.target.closest('[data-sarah-checkout],[data-suypay-checkout]')
    if (!el) return
    e.preventDefault()
    checkout({ url: el.getAttribute('data-sarah-checkout') || el.getAttribute('data-suypay-checkout') || el.getAttribute('href') })
  })

  Object.assign(api, { checkout: checkout })
})()

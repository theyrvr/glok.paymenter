/*! Sarah UTMs — https://docs.sarah.rest/integrations
 * For the merchant's own site: <script src="https://www.sarah.rest/utm.js" defer></script>
 * Keeps the UTMs and ad click ids of the visit (last click, 30 days, in this site's localStorage) and adds them,
 * with the Meta and TikTok pixel cookies, to every link to a Sarah payment page. It sends nothing anywhere and sets
 * no cookie. Options on the tag: data-hosts="checkout.minhaloja.com,pay.sarah.rest" (extra payment hosts),
 * data-days="30". In code: Sarah.utm() → the saved values; Sarah.withUtm(url) → the url with them.
 * The SuyPay object stays as an alias for existing storefronts.
 */
(function () {
  var api = window.Sarah || window.SuyPay || {}
  if (window.Sarah && window.SuyPay && window.Sarah !== window.SuyPay) Object.assign(api, window.SuyPay, window.Sarah)
  window.Sarah = api
  window.SuyPay = api
  var KEYS = ['utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_term', 'src', 'sck', 'fbclid', 'gclid', 'ttclid']
  var COOKIES = { fbp: '_fbp', fbc: '_fbc', ttp: '_ttp' }
  var STORE = 'suypay_utm'
  var script = document.currentScript
  var base = script && script.src ? new URL(script.src).hostname.replace(/^www\./, '') : location.hostname
  var hosts = ['checkout.' + base, 'pay.' + base].concat(((script && script.getAttribute('data-hosts')) || '').split(',').map(function (h) { return h.trim().toLowerCase() }).filter(Boolean))
  var days = Number((script && script.getAttribute('data-days')) || 30) || 30

  function read() {
    try {
      var s = JSON.parse(localStorage.getItem(STORE) || 'null')
      return s && s.at > Date.now() - days * 864e5 ? s.v : {}
    } catch (e) { return {} }
  }

  // a visit with any UTM or click id replaces what was saved (last click wins, as in the ad platforms)
  var now = new URLSearchParams(location.search), arrived = {}, any = false
  KEYS.forEach(function (k) { var v = (now.get(k) || '').trim(); if (v) { arrived[k] = v.slice(0, 500); any = true } })
  if (any) { try { localStorage.setItem(STORE, JSON.stringify({ at: Date.now(), v: arrived })) } catch (e) { /* private mode */ } }

  function utm() {
    var out = any ? arrived : read()
    var copy = {}
    for (var k in out) copy[k] = out[k]
    for (var key in COOKIES) {
      var m = document.cookie.match(new RegExp('(?:^|; )' + COOKIES[key] + '=([^;]+)'))
      if (m) { try { copy[key] = decodeURIComponent(m[1]).slice(0, 500) } catch (e) { /* bad cookie */ } }
    }
    return copy
  }

  function isPayment(u) { return hosts.indexOf(u.hostname.toLowerCase()) >= 0 }

  // what the link already carries wins: the merchant may have set its own UTMs on it
  function withUtm(href) {
    try {
      var u = new URL(href, location.href)
      var v = utm()
      for (var k in v) if (!u.searchParams.has(k)) u.searchParams.set(k, v[k])
      return u.toString()
    } catch (e) { return href }
  }

  function decorate(a) {
    if (!a || !a.href) return
    try { if (isPayment(new URL(a.href, location.href))) a.href = withUtm(a.href) } catch (e) { /* not a url */ }
  }

  function all() { var links = document.querySelectorAll('a[href]'); for (var i = 0; i < links.length; i++) decorate(links[i]) }

  // links added later (buttons rendered by a page builder) are caught on the click itself
  ['mousedown', 'touchstart', 'keydown', 'click'].forEach(function (type) {
    document.addEventListener(type, function (e) { decorate(e.target && e.target.closest ? e.target.closest('a[href]') : null) }, true)
  })
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', all)
  else all()

  api.utm = utm
  api.withUtm = withUtm
})()

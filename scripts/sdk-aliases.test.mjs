import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import vm from 'node:vm'

function browser(seed = {}) {
  const window = { Sarah: { current: 'sarah' }, SuyPay: { legacy: 'suypay' }, ...seed }
  const document = {
    currentScript: null,
    readyState: 'complete',
    cookie: '',
    addEventListener() {},
    querySelectorAll() { return [] },
  }
  return {
    window,
    document,
    location: {
      href: 'https://loja.example/produto?utm_source=anuncio',
      origin: 'https://loja.example',
      hostname: 'loja.example',
      search: '?utm_source=anuncio',
    },
    localStorage: { getItem() { return null }, setItem() {} },
    URL,
    URLSearchParams,
  }
}

function sameApi(context, feature) {
  assert.equal(context.window.Sarah, context.window.SuyPay)
  assert.equal(context.window.Sarah.current, 'sarah')
  assert.equal(context.window.Sarah.legacy, 'suypay')
  assert.equal(typeof context.window.Sarah[feature], 'function')
}

test('public browser SDKs keep Sarah and SuyPay as one API object', async () => {
  for (const [file, feature] of [
    ['../apps/web/public/checkout.js', 'checkout'],
    ['../apps/web/public/utm.js', 'utm'],
  ]) {
    const source = await readFile(new URL(file, import.meta.url), 'utf8')
    const context = browser()
    vm.runInNewContext(source, context, { filename: file })
    sameApi(context, feature)
  }
})

test('the card SDK keeps its Sarah and SuyPay aliases together', async () => {
  const { SUY_JS } = await import('../dist/vault/elements.js')
  const context = browser()
  context.document.currentScript = { src: 'https://vault.sarah.rest/elements/v1/suy.js' }
  vm.runInNewContext(SUY_JS, context, { filename: 'suy.js' })
  sameApi(context, 'card')
})

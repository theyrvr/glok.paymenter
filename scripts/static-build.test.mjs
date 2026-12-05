import assert from 'node:assert/strict'
import { readdir, readFile } from 'node:fs/promises'
import { extname, join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

async function files(dir) {
  const entries = await readdir(dir, { withFileTypes: true })
  return (await Promise.all(entries.map(async (entry) => {
    const path = join(dir, entry.name)
    return entry.isDirectory() ? files(path) : [path]
  }))).flat()
}

test('static documentation resolves every public-domain placeholder to Sarah', async () => {
  const dist = fileURLToPath(new URL('../apps/docs/dist/', import.meta.url))
  for (const path of (await files(dist)).filter((path) => ['.html', '.md', '.txt'].includes(extname(path)))) {
    const text = await readFile(path, 'utf8')
    assert.ok(!text.includes('SEU-DOMINIO'), `${path} still contains SEU-DOMINIO`)
  }
  const paymentLinks = await readFile(new URL('../apps/docs/dist/payment-links.md', import.meta.url), 'utf8')
  assert.match(paymentLinks, /https:\/\/checkout\.sarah\.rest\//)
  const oauth = await readFile(new URL('../apps/docs/dist/oauth.md', import.meta.url), 'utf8')
  assert.match(oauth, /https:\/\/oauth\.sarah\.rest\//)
})

test('the static brand page references generated Sarah assets', async () => {
  const dist = new URL('../apps/web/dist/', import.meta.url)
  const brand = await readFile(new URL('marca/index.html', dist), 'utf8')
  assert.match(brand, /sarah-lockup-light\.svg/)
  assert.match(brand, /sarah-symbol\.svg/)
  assert.ok(!brand.includes('suypay-lockup'))
  assert.match(brand, /viewBox="0 -5 294 50"/)
  const download = await readFile(new URL('brand/sarah-lockup-light.svg', dist), 'utf8')
  assert.match(download, /viewBox="0 -5 294 50"/)
  const legacyDownload = await readFile(new URL('brand/suypay-lockup-light.svg', dist), 'utf8')
  assert.equal(legacyDownload, download)
})

import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'

test('Vercel keeps separate private surfaces and preserves legacy API routes', async () => {
  const config = JSON.parse(await readFile(new URL('../vercel.json', import.meta.url), 'utf8'))
  assert.equal(config.services.checkout.root, 'apps/checkout')
  assert.equal(config.services.admin.root, 'apps/admin')
  for (const host of ['checkout.', 'pay.']) {
    const route = config.rewrites.find((item) => item.has?.some((condition) => condition.type === 'host' && condition.value?.pre === host))
    assert.equal(route?.destination?.service, 'checkout')
  }
  const adminRoute = config.rewrites.find((item) => item.has?.some((condition) => condition.type === 'host' && condition.value?.pre === 'admin.'))
  assert.equal(adminRoute?.destination?.service, 'admin')
  assert.ok(config.rewrites.findIndex((item) => item.source === '/api/(.*)') < config.rewrites.indexOf(adminRoute), 'admin API must reach the API service before the SPA rewrite')
  assert.equal(config.rewrites.find((item) => item.source === '/api/(.*)')?.destination?.service, 'api')
  assert.deepEqual(config.crons.map((cron) => cron.path).sort(), ['/api/cron/reconcile', '/api/cron/webhooks'])
  const vault = JSON.parse(await readFile(new URL('../vault/vercel.json', import.meta.url), 'utf8'))
  assert.ok(vault.crons.some((cron) => cron.path === '/cron/purge'))
  assert.equal(config.rewrites.at(-1)?.destination?.service, 'web')
  const headers = config.services.checkout.headers.flatMap((item) => item.headers)
  assert.ok(headers.some((header) => header.key === 'X-Robots-Tag' && header.value.includes('noindex')))
  assert.ok(headers.some((header) => header.key === 'Referrer-Policy' && header.value === 'no-referrer'))
  const adminHeaders = config.services.admin.headers.flatMap((item) => item.headers)
  assert.ok(adminHeaders.some((header) => header.key === 'X-Frame-Options' && header.value === 'DENY'))
  assert.ok(adminHeaders.some((header) => header.key === 'Content-Security-Policy' && header.value.includes("frame-ancestors 'none'")))
})

test('standalone timers invoke jobs directly, with separate frequent CVC and webhook schedules', async () => {
  for (const [unit, job] of [
    ['suypay-webhooks', 'webhooks'], ['suypay-reconcile', 'reconcile'],
    ['suypay-vault-purge', 'vault-purge'], ['suypay-vault-test-purge', 'vault-purge'],
    ['suypay-vault-cvc-purge', 'vault-cvc-purge'], ['suypay-vault-test-cvc-purge', 'vault-cvc-purge'],
  ]) {
    const service = await readFile(new URL(`../deploy/systemd/${unit}.service`, import.meta.url), 'utf8')
    const timer = await readFile(new URL(`../deploy/systemd/${unit}.timer`, import.meta.url), 'utf8')
    assert.ok(service.includes(`scripts/run-cron.mjs ${job}`))
    assert.ok(timer.includes('Persistent=true'))
    assert.ok(!service.includes('http://'))
  }
  const webhooks = await readFile(new URL('../deploy/systemd/suypay-webhooks.timer', import.meta.url), 'utf8')
  assert.ok(webhooks.includes('OnCalendar=*:0/5'))
  const cvc = await readFile(new URL('../deploy/systemd/suypay-vault-cvc-purge.timer', import.meta.url), 'utf8')
  assert.ok(cvc.includes('OnCalendar=*-*-* *:*:00'))
})

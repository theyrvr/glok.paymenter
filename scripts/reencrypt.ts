// Moves every stored secret to the newest ENCRYPTION_KEY_V<n>, bound to its row (AAD), and encrypts the webhook
// tokens/secrets that older rows still hold in the clear. Safe to run again: rows already on the newest key are skipped.
//   npm run db:reencrypt            → rewrites
//   npm run db:reencrypt -- --dry   → only counts
import { decrypt, isEncrypted, needsReencrypt } from '../server/lib/crypto.js'
import { sql } from '../server/lib/db.js'
import { accountCredentials, accountToken, appSecretOf, appWebhookSecret, cardSaved, endpointSecret, integrationCredentials, savedOf, secretOf, subaccountCredentials, tokenOf } from '../server/lib/secrets.js'

const dry = process.argv.includes('--dry')
const count = { accounts: 0, endpoints: 0, subaccounts: 0, cards: 0, integrations: 0, apps: 0, skipped: 0 }

for (const a of await sql`select id, org_id, credentials, webhook_secret from provider_accounts`) {
  if (!needsReencrypt(a.credentials) && isEncrypted(a.webhook_secret) && !needsReencrypt(a.webhook_secret)) { count.skipped++; continue }
  // decrypt first, with the row's own AAD: a blob copied from another row fails here instead of being re-sealed
  const credentials = accountCredentials.seal(a as any, decrypt(a.credentials, accountCredentials.aad(a as any)))
  const webhook_secret = accountToken.seal(a as any, tokenOf(a as any))
  if (!dry) await sql`update provider_accounts set credentials = ${credentials}, webhook_secret = ${webhook_secret} where id = ${a.id} and credentials = ${a.credentials}`
  count.accounts++
}

for (const e of await sql`select id, org_id, secret from webhook_endpoints`) {
  if (isEncrypted(e.secret) && !needsReencrypt(e.secret)) { count.skipped++; continue }
  const secret = endpointSecret.seal(e as any, secretOf(e as any))
  if (!dry) await sql`update webhook_endpoints set secret = ${secret} where id = ${e.id} and secret = ${e.secret}`
  count.endpoints++
}

for (const s of await sql`select id, org_id, credentials from subaccounts where credentials is not null`) {
  if (!needsReencrypt(s.credentials)) { count.skipped++; continue }
  const credentials = subaccountCredentials.seal(s as any, decrypt(s.credentials, subaccountCredentials.aad(s as any)))
  if (!dry) await sql`update subaccounts set credentials = ${credentials} where id = ${s.id} and credentials = ${s.credentials}`
  count.subaccounts++
}

for (const c of await sql`select id, org_id, saved from card_accounts`) {
  if (!needsReencrypt(c.saved)) { count.skipped++; continue }
  const saved = cardSaved.seal(c as any, savedOf(c as any))
  if (!dry) await sql`update card_accounts set saved = ${saved} where id = ${c.id} and saved = ${c.saved}`
  count.cards++
}

for (const i of await sql`select id, org_id, credentials from integrations`) {
  if (!needsReencrypt(i.credentials)) { count.skipped++; continue }
  const credentials = integrationCredentials.seal(i as any, decrypt(i.credentials, integrationCredentials.aad(i as any)))
  if (!dry) await sql`update integrations set credentials = ${credentials} where id = ${i.id} and credentials = ${i.credentials}`
  count.integrations++
}

for (const a of await sql`select id, org_id, webhook_secret from oauth_apps where webhook_secret is not null`) {
  if (isEncrypted(a.webhook_secret) && !needsReencrypt(a.webhook_secret)) { count.skipped++; continue }
  const webhook_secret = appWebhookSecret.seal(a as any, appSecretOf(a as any))
  if (!dry) await sql`update oauth_apps set webhook_secret = ${webhook_secret} where id = ${a.id} and webhook_secret = ${a.webhook_secret}`
  count.apps++
}

console.log(`${dry ? '(dry run) would rewrite' : '✓ rewrote'} ${count.accounts} accounts and ${count.endpoints} webhook endpoints and ${count.subaccounts} subaccounts and ${count.cards} saved cards and ${count.integrations} integrations and ${count.apps} OAuth app webhook secrets; ${count.skipped} already up to date`)
await sql.end()

// Moves every stored secret to the newest ENCRYPTION_KEY_V<n>, bound to its row (AAD), and encrypts the webhook
// tokens/secrets that older rows still hold in the clear. Safe to run again: rows already on the newest key are skipped.
//   npm run db:reencrypt            → rewrites
//   npm run db:reencrypt -- --dry   → only counts
import { decrypt, isEncrypted, needsReencrypt } from '../server/lib/crypto.js'
import { sql } from '../server/lib/db.js'
import { accountCredentials, accountToken, endpointSecret, secretOf, tokenOf } from '../server/lib/secrets.js'

const dry = process.argv.includes('--dry')
const count = { accounts: 0, endpoints: 0, skipped: 0 }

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

console.log(`${dry ? '(dry run) would rewrite' : '✓ rewrote'} ${count.accounts} accounts and ${count.endpoints} webhook endpoints; ${count.skipped} already up to date`)
await sql.end()

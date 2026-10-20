// After a master key rotation: wraps every merchant DEK and keyring entry still on VAULT_PREVIOUS_MASTER_KEY_ENC
// with the new VAULT_MASTER_KEY_ENC. Safe to run again. When it reports 0, remove VAULT_PREVIOUS_MASTER_KEY_ENC.
import { audit } from '../src/audit.js'
import { sql } from '../src/db.js'
import { rewrapAll } from '../src/keys.js'

const n = await rewrapAll()
await audit('key.rewrap', 'cron', true, { detail: `${n} keys rewrapped` })
console.log(n ? `✓ ${n} chaves embrulhadas de novo com a chave mestra nova` : '✓ nada na chave antiga: pode apagar VAULT_PREVIOUS_MASTER_KEY_ENC')
await sql.end()

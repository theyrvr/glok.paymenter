// Key rotation, run on a trusted machine with the vault's current variables (nothing is written to disk):
//
//   npm run rotate -w vault -- custodians   new custodian halves for the same master key (someone left custody)
//   npm run rotate -w vault -- master       a new master key, opened by the current custodians
//
// After "master": set VAULT_PREVIOUS_MASTER_KEY_ENC to the old value, VAULT_MASTER_KEY_ENC to the new one, deploy,
// run `npm run rewrap -w vault`, and remove VAULT_PREVIOUS_MASTER_KEY_ENC once it reports nothing left.
// Card data is never re-encrypted: only the keys that protect it are wrapped again.
import { randomBytes } from 'node:crypto'
import { open, seal, wipe } from '../src/crypto.js'

const need = (name: string) => { const v = process.env[name]; if (!v) { console.error(`Falta ${name}`); process.exit(1) } return v }
const xor = (a: Buffer, b: Buffer) => { const out = Buffer.alloc(32); for (let i = 0; i < 32; i++) out[i] = a[i] ^ b[i]; return out }

const k1 = Buffer.from(need('VAULT_CUSTODIAN_KEY_1'), 'base64'), k2 = Buffer.from(need('VAULT_CUSTODIAN_KEY_2'), 'base64')
const custodian = xor(k1, k2)
const currentEnc = need('VAULT_MASTER_KEY_ENC')
const master = open(custodian, currentEnc, 'suypay-vault:master')

const mode = process.argv[2]
if (mode === 'custodians') {
  const n1 = randomBytes(32), n2 = randomBytes(32), next = xor(n1, n2)
  console.log(`# Mesma chave mestra, custódia nova. Troque as três de uma vez (Sensitive):
VAULT_MASTER_KEY_ENC=${seal(next, master, 'suypay-vault:master')}
# custódia 1 e custódia 2 com duas pessoas diferentes
VAULT_CUSTODIAN_KEY_1=${n1.toString('base64')}
VAULT_CUSTODIAN_KEY_2=${n2.toString('base64')}`)
  wipe(n1, n2, next)
} else if (mode === 'master') {
  const fresh = randomBytes(32)
  console.log(`# Chave mestra nova (mesma custódia). Depois do deploy: npm run rewrap -w vault
VAULT_PREVIOUS_MASTER_KEY_ENC=${currentEnc}
VAULT_MASTER_KEY_ENC=${seal(custodian, fresh, 'suypay-vault:master')}`)
  wipe(fresh)
} else {
  console.error('Use: npm run rotate -w vault -- custodians | master')
  process.exitCode = 1
}
wipe(k1, k2, custodian, master)

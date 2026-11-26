// Generates everything a new vault needs. Run once per vault (test and live apart), on a trusted machine:
//   npm run keys -w vault
// and hand each value to its owner. Nothing is written to disk.
import { generateKeyPairSync, randomBytes } from 'node:crypto'
import { seal } from '../src/crypto.js'

const master = randomBytes(32)
const k1 = randomBytes(32), k2 = randomBytes(32)
const custodian = Buffer.alloc(32)
for (let i = 0; i < 32; i++) custodian[i] = k1[i] ^ k2[i]
const pair = () => {
  const { publicKey, privateKey } = generateKeyPairSync('ed25519')
  return { pub: publicKey.export({ format: 'der', type: 'spki' }).toString('base64'), priv: privateKey.export({ format: 'der', type: 'pkcs8' }).toString('base64') }
}
const app = pair(), vault = pair()

console.log(`# ── Vault service (restricted environment) ──
VAULT_MASTER_KEY_ENC=${seal(custodian, master, 'suypay-vault:master')}
# custodian 1 and custodian 2 are set by two different people; neither alone opens the master key
VAULT_CUSTODIAN_KEY_1=${k1.toString('base64')}
VAULT_CUSTODIAN_KEY_2=${k2.toString('base64')}
VAULT_APP_PUBLIC_KEY=${app.pub}
VAULT_SIGNING_PRIVATE_KEY=${vault.priv}

# ── Sarah API (restricted environment). Use the _TEST names for the test vault ──
VAULT_APP_PRIVATE_KEY=${app.priv}
VAULT_SIGNING_PUBLIC_KEY=${vault.pub}`)
master.fill(0); custodian.fill(0); k1.fill(0); k2.fill(0)

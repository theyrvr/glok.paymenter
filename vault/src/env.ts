function required(name: string): string {
  const v = process.env[name]
  if (!v) throw new Error(`Missing env var ${name}`)
  return v
}

// The vault runs as its own service, with its own database and secrets: nothing here is shared with the Sarah app.
// Keep these values outside Git and let different people own the two custodian keys.
export const env = {
  get DATABASE_URL() { return required('VAULT_DATABASE_URL') },
  /** Postgres schema of this vault: lets the test and live vaults share one database server without sharing tables */
  get SCHEMA() {
    const s = process.env.VAULT_SCHEMA || 'vault'
    if (!/^[a-z_][a-z0-9_]{0,40}$/.test(s)) throw new Error('VAULT_SCHEMA must be a plain lowercase name')
    return s
  },
  /** The master key, encrypted with the custodian key (custodian 1 XOR custodian 2). See scripts/keys.ts */
  get MASTER_KEY_ENC() { return required('VAULT_MASTER_KEY_ENC') },
  /** During a rotation only: the old master key, opened by the same custodians, until `npm run rewrap -w vault` ran */
  get PREVIOUS_MASTER_KEY_ENC() { return process.env.VAULT_PREVIOUS_MASTER_KEY_ENC ?? '' },
  get CUSTODIAN_KEY_1() { return required('VAULT_CUSTODIAN_KEY_1') },
  get CUSTODIAN_KEY_2() { return required('VAULT_CUSTODIAN_KEY_2') },
  /** Ed25519 public key of the Sarah app (SPKI, base64): only requests it signed reach the private routes */
  get APP_PUBLIC_KEY() { return required('VAULT_APP_PUBLIC_KEY') },
  /** Ed25519 private key of the vault (PKCS8, base64): signs every answer to the app */
  get SIGNING_PRIVATE_KEY() { return required('VAULT_SIGNING_PRIVATE_KEY') },
  /** test | live: publishable keys say which vault they belong to (pk_test_ / pk_live_) */
  get MODE() { return process.env.VAULT_MODE === 'live' ? 'live' : 'test' },
  get CRON_SECRET() { return process.env.CRON_SECRET ?? '' },
  /** Exact HTTPS origin seen by card-field browsers after the Tunnel terminated TLS. */
  get PUBLIC_ORIGIN() { return process.env.VAULT_PUBLIC_ORIGIN ?? '' },
  /**
   * Hosts the proxy may send card data to: the payment accounts' APIs, exact names, https only. Extra hosts are
   * added with VAULT_PROXY_HOSTS (comma separated), never by a request.
   */
  get PROXY_HOSTS() {
    const extra = (process.env.VAULT_PROXY_HOSTS ?? '').split(',').map((h) => h.trim().toLowerCase()).filter(Boolean)
    return new Set([...DEFAULT_PROXY_HOSTS, ...extra])
  },
}

const DEFAULT_PROXY_HOSTS = [
  'api.asaas.com', 'api-sandbox.asaas.com', 'sandbox.asaas.com',
  'api.pagar.me',
  'api.mercadopago.com',
  'api.appmax.com.br', 'api.sandboxappmax.com.br',
  'api.pagseguro.com', 'sandbox.api.pagseguro.com',
]

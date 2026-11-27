import { bound, decrypt, encrypt, openSecret } from './crypto.js'

// Every secret Sarah stores, encrypted and bound to its own row: provider keys, the token in each account's
// notification URL and the signing secret of each webhook endpoint. Reading the database alone gives none of them.
type Row = { id: string; org_id: string }

const at = (table: string, column: string) => ({
  seal: (r: Row, value: unknown) => encrypt(value, bound(table, r.org_id, r.id, column)),
  aad: (r: Row) => bound(table, r.org_id, r.id, column),
})

export const accountCredentials = at('provider_accounts', 'credentials')
export const accountToken = at('provider_accounts', 'webhook_secret')
export const endpointSecret = at('webhook_endpoints', 'secret')
export const subaccountCredentials = at('subaccounts', 'credentials')
/** BaaS API key returned once when an isolated Carteira account is created. */
export const walletCredentials = at('wallets', 'credentials')
/** Raw KYC snapshot, encrypted independently from the wallet's API key. */
export const walletKycSnapshot = at('wallet_kyc_snapshots', 'payload')
export const appWebhookSecret = at('oauth_apps', 'webhook_secret')
/** What an account handed back to charge a vault card again (Asaas creditCardToken...): enough to charge the card */
export const cardSaved = at('card_accounts', 'saved')
/** Keys of the marketing tools a company connected (Utmify, Meta, TikTok) */
export const integrationCredentials = at('integrations', 'credentials')

export const credentialsOf = (a: Row & { credentials: string }) => decrypt<Record<string, string>>(a.credentials, accountCredentials.aad(a))
export const subaccountCredentialsOf = (s: Row & { credentials: string | null }) => (s.credentials ? decrypt<Record<string, string>>(s.credentials, subaccountCredentials.aad(s)) : {})
export const walletCredentialsOf = (w: Row & { credentials: string | null }) => (w.credentials ? decrypt<Record<string, string>>(w.credentials, walletCredentials.aad(w)) : {})
/** The token in the account's notification URL (?token=) */
export const tokenOf = (a: Row & { webhook_secret: string }) => openSecret(a.webhook_secret, accountToken.aad(a))
/** The whsec_ that signs what Sarah sends to this endpoint */
export const secretOf = (e: Row & { secret: string }) => openSecret(e.secret, endpointSecret.aad(e))
/** The whsec_ that signs what Sarah sends to an OAuth app's webhook */
export const appSecretOf = (a: Row & { webhook_secret: string }) => openSecret(a.webhook_secret, appWebhookSecret.aad(a))

export const savedOf = (r: Row & { saved: string }) => decrypt<string>(r.saved, cardSaved.aad(r))

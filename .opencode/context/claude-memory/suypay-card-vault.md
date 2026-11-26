---
name: suypay-card-vault
description: "SuyPay's own card vault (vault/ workspace, separate Vercel project) replaced Basis Theory; saved cards, card subscriptions, UTMs + integrations built 2026-10-19"
metadata:
  node_type: memory
  type: project
  originSessionId: 77b52b5d-d7ba-48ad-be0a-16de21e7b0ac
  modified: 2026-10-19T23:34:32.165Z
---

On 2026-10-19 the owner chose an in-house card vault, modeled on Hyperswitch card vault, over paying Basis Theory. It runs on Vercel as its own project with its own DB and keys. The owner accepts the PCI SAQ D (service provider) self-assessment while volume stays under the Level 1 threshold.

- `vault/`: npm workspace, own Vercel project (root `vault`). Hono app. Custodian XOR unlocks the master key, which wraps a per-merchant DEK (AES-256-GCM). Requests are Ed25519-signed both ways, with a nonce table. Proxy sends card data only to allowlisted provider hosts. CVC erased after first approval or 1 h. Audit table. Iframe card fields + `suy.js`. `npm run keys -w vault` generates the keys.
- App side: `server/lib/vault.ts` (client). Merchant id is `${mode}_${orgId}`. `ProviderContext.vaultMerchant` and `http(..., { vault: ctx })` route through the proxy.
- Saved cards: `/v1/cards`, `card.id` in payments (full key only). Card subscriptions: `method: 'card'`, cron cycles, 3 retries 2 days apart, then `past_due`.
- Vault cards work on Asaas, Pagar.me, PagBank (added 2026-10-20, stores card.id), Mercado Pago, Appmax, TriboPay and the sandbox. Not on Stripe, Efí, Wyvi Pay or Pagmaster. InvictusPay has no public card spec.
- Tracking (UTMs) is on payments and subscriptions. Integrations (`server/integrations/`): Utmify, Meta CAPI and TikTok Events API (2026-10-20), with deliveries and retry like webhooks. `apps/web/public/utm.js` carries UTMs + _fbp/_fbc/_ttp from the merchant's site to checkout links.
- 2026-10-20 hardening: master-key rotation (`npm run rotate|rewrap -w vault`, VAULT_PREVIOUS_MASTER_KEY_ENC, fingerprint key in `keyring` table), allowed origins per merchant (`PATCH /v1/cards/config`, panel Chaves e MCP), body limits, DEK cache 10 min, disabled merchants blocked. Legal pages /privacidade and /termos (`pages/Legal.tsx`, LEGAL constants: legalName/CNPJ/e-mails still to confirm), docs `security.md`.
- E2E scripts used: scratchpad `e2e/{cards,vault,integrations,new}.mts` + `rotation.mts` (3 phases). Each run makes a new master key, so tests must `delete from keyring` first; subscription tests must use the São Paulo date, not current_date. The vault test runs in-process, with the vault in schema `vault` of the .env DB. Production must use a separate DB.

**Why:** the owner wants no recurring third-party cost and an own-stack product.
**How to apply:** never import `server/` from `vault/`, and keep PAN out of the app. Operational PCI to-dos (AOC, ASV scans, pentest, key custody) are listed in vault/README.md. Related: [[suypay-inhouse-over-paid]], [[suypay-hosts]]

**Config done 2026-10-20:** vault DB is its own server (port 20012, not the app's 20004); test and live share it by schema (`VAULT_SCHEMA` = `vault_test` / `vault`), both migrated. Files (git-ignored): `vault/.env` (test; also what the Vercel test project gets), `vault/.env.production` (live), root `.env.production` (app's VAULT_* for Vercel); root `.env` has the _TEST vars pointing at `http://localhost:8788`, which `npm run dev` serves in-process when vault/.env exists. CVCs are purged per request (≤1 min) so the vault cron is daily (Hobby-safe). Not done yet: creating the two Vercel projects/domains (no Vercel CLI login here).

---
name: suypay-flow-app-attempts
description: "2026-10-20: global appear/leave animation (ui/flow.ts), link reopens after refused attempt, provider anti-fraud signals, approval routing, checkout.js, AbacatePay, phone app (Capacitor+FCM) with GitHub Actions"
metadata:
  node_type: memory
  type: project
  originSessionId: a9d94538-f464-4792-98a1-46409a4ae4cf
  modified: 2026-10-20T08:09:04.475Z
---

Built 2026-10-20 after the owner asked that every piece of info appearing/leaving animate, a smoother checkout, card errors handled ("CreditCardToken não encontrado"), provider anti-fraud, Hyperswitch-inspired features and a phone app.

- **Motion**: `apps/web/src/ui/flow.ts` (started in main.tsx) animates add/remove/replace inside flow containers (.stack, .card-body, .field, .content, checkout card, [data-flow]) and items (.notice, .field-msg...). `data-flow="off"` opts out. Rules in design/MOTION.md. Lists start with `SkeletonRows`, never the empty state. Checkout: no "atualização automática"/"aguardando" copy (owner found it obvious); Pix countdown with Roll.
- **Docs overflow**: inline `code` wraps now. Global `html, body { overflow-x: clip }` + themed scrollbars in design/tokens.css. Note: an overflow audit must ignore html/body clip or every element looks fine.
- **Attempts**: public select-method passes `reopen: true`; a refused attempt returns the link to `requires_method` with `last_error` (buyer text from `CUSTOMER_MESSAGE`) and emits `payment.attempt_failed` (not payment.failed). Saved card copy unknown to the account (`invalid_card`/`not_found`) → `forgetSaved` + retry with vault card.
- **Anti-fraud**: `device` on payments (user_agent, session_id, fingerprints). Checkout loads Mercado Pago security.js only when an MP account may get the card; MP gets `X-meli-session-id` + additional_info; Pagar.me gets `session_id`.
- **Routing**: strategy `approval` (smoothed 30-day card approval per account, `approvalRates` in health.ts).
- **checkout.js** (apps/web/public): overlay iframe of payment_url with `embed=1`; page posts `suypay-checkout` status messages.
- **AbacatePay** adapter (Pix, v2 transparents); logo added 2026-10-20 (see [[suypay-modes-app-address]]).
- **Phone app**: owner suggested Tauri; chose **Capacitor** (`mobile/`, outside workspaces) because Tauri has no ready remote push. Loads dash.suypay.com remotely; `@capacitor-firebase/messaging` gives FCM tokens on iOS too. Server: `devices` table, `/v1/me/devices*`, `server/lib/push.ts` (FCM v1 without SDK), `services/notify.ts` hooked in `emit`. Env FCM_PROJECT_ID/CLIENT_EMAIL/PRIVATE_KEY: Firebase project `suypay`, written to local .env/.env.production and validated 2026-10-20; still to be added on Vercel by the owner (Vercel CLI hangs in this Termux env). android/ios generated in CI by `mobile/scripts/native.mjs`; workflow `.github/workflows/mobile.yml` (secrets listed at its top). Not yet run on GitHub.

- **Card-only links** (2026-10-20): `payment_methods` on links (column payments.payment_methods); dashboard "Cartão" without token creates a card-only link (the old `tok_teste` fallback hit real Asaas → "CreditCardToken não encontrado"). Checkout hides card silently when the vault call fails — now logged `[vault]`. Found vault-test on Vercel rejecting the app signature (its VAULT_APP_PUBLIC_KEY ≠ pair of VAULT_APP_PRIVATE_KEY_TEST); fix = copy vault/.env to that project. Android CI: setup-java `cache: gradle` failed (android/ generated later) → gradle/actions/setup-gradle.

**Why:** owner wants everything polished, animated and handled in plain Portuguese, and an own-stack app.
**How to apply:** new screens get animation for free via flow containers; new payment paths keep `reopen` semantics for links; E2E scripts in scratchpad `e2e/{reopen,push,abacate}.mts`. Related: [[glok-design-taste]], [[suypay-card-vault]], [[suypay-protection-logos-brand]]

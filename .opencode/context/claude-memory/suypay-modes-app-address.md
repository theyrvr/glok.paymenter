---
name: suypay-modes-app-address
description: "2026-10-20: customers/events split by mode, app shell (no landing flash, links + GitHub login in Chrome via PKCE hand-off), notification kinds/channels shared with SSE, HERE address autocomplete"
metadata:
  node_type: memory
  type: project
  originSessionId: 8d5e1858-104d-436d-8ed5-bcce5ff6d287
  modified: 2026-10-20T15:18:13.593Z
---

Built 2026-10-20 after the owner asked for HERE autocomplete "tipo Stripe", a better app (landing flash, links/docs/login in Chrome), notifications that respect SSE plus more kinds, animated menus in modals, and test/live separation.

- **Mode split**: `customers.mode` (unique `org_id, mode, document`; migration copied the one customer used in both modes into test) and `events.mode` (emit resolves it, a dispute takes its payment's; null = both modes). `upsertCustomer(orgId, mode, c)`; /customers, /events and listDisputes filter by mode. Still shared across modes on purpose or not yet reviewed: webhook_endpoints, risk_blocks, payout_destinations, routing_rules.
- **App shell**: index.html decides in `<head>` (UA `SuyPayApp` via `appendUserAgent`, or checkout/pay/dash/oauth host, or path ≠ /) and hides the prerendered landing before first paint. `allowNavigation` = dash+api only; `startAppShell` (lib/native.ts) opens external links/window.open with @capacitor/browser (Custom Tabs), hides the splash when the first non-boot screen draws, and syncs the status bar to the theme. GitHub sign-in in the app: `/auth/github?app=<sha256 challenge>` → callback 302 `com.suypay.app://auth?code=` → app POSTs `/auth/app/exchange {code, verifier}` (Redis `apphand:`, 120 s, single use). Scheme registered in native.mjs (Android intent-filter, iOS CFBundleURLTypes).
- **Plugin proxy gotcha** (fixed 2026-10-20): never `await` or return from an async fn a `registerPlugin()` proxy — it treats `then` as a native method and hangs forever (login button and push token silently dead). Use `plugin<T>(name)` in lib/native.ts, which returns `{ it }`.
- **Notifications**: `services/notify.ts` `notice()` builds the same text for FCM and the SSE `notice` field; kinds = PUSH_EVENTS (adds payment.refunded, risk.blocked, dispute.closed, subscription.activated/canceled); Android channels sales/alerts/activity. A foreground push is skipped when the live stream is open for the same org+mode (`live.scope`).
- **`<details>`** open/close by height in ui/flow.ts (summary click taken over).
- **Address**: `server/routes/address.ts` (/public/address/suggest|zip/:cep|refine), own-origin only, per-IP limits, HERE_DAILY_LIMIT (default 5000), Redis cache; CEP via ViaCEP (50-row cap per street) with HERE geocode fallback. `components/AddressFields.tsx` is used in Pay.tsx, CustomerFields and Subaccounts (lookupZip). HERE_API_KEY is in .env/.env.production; still needs adding on Vercel.
- **AbacatePay logo**: avocado symbol as a `mark` (their lockup reads only "Pay").

**Why:** owner wants app-like polish and safe, Stripe-level forms. **How to apply:** new customer-like tables get a mode column; new notification kinds go through `notice()`; anything external in the app goes through `openExternal`. Sandbox note: Node can't reach some HERE IPs here (IPv6/some IPv4); e2e `scratchpad/e2e/all.mts` routes HERE through `curl -4`. Related: [[suypay-flow-app-attempts]], [[glok-e2e-tests]], [[suypay-hosts]]

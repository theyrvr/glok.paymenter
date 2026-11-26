---
name: suypay-kavro-sublink-motion
description: "2026-10-21: KavroPay adapter (docs.kavropay.online), card subscriptions by link, MCP 27 tools, backdrop clicks, optimistic switches, keyboard gap fix, receipt/paid-screen rework, skeletons + CLS harness"
metadata:
  node_type: memory
  type: project
  originSessionId: 490db3c8-26db-471c-b201-88f9b3d7f0c5
  modified: 2026-10-21T10:40:27.543Z
---

Done 2026-10-21 after a long owner list (broken switch/button animations, app "SuyPay" bar, modal clicks falling through, keyboard gap in the app, Asaas-only notice in Contestações, subscriptions Pix-only, receipt print "quebrada e horrível", paid screen gone, text moving on page change, chart/table without motion, nonsense skeletons, KavroPay).

- **KavroPay**: the right domain is docs.kav**ro**pay.online (kravopay was a typo). `server/providers/kavropay.ts`: Pix + Pix withdrawals + balance; kvk_test_/kvk_live_ keys on one base URL (key/env mismatch refused); amountCents in, reais out; `notification_url` per charge; webhook `X-Kavro-Signature: t=,v1=` over `t.body` (optional whsec_), every notice read back by API; no refund/cancel API; sandbox `POST /v1/sandbox/charges/{id}/pay`. Logo `public/logos/kavropay.png` (official wordmark from their Mintlify).
- **Card subscription by link**: `method: card` without `card_id` → pending sub + card-only payment link (`approval.url`, payments.subscription_id); paying it saves the card on the sub (routes/public.ts) and `settleCardCycle` activates it; cancel cancels the open link; without card the start must be today. Panel "Nova assinatura" with Pix Automático | Cartão.
- **MCP**: added create_payment_link, list_customers, list_events, get_dispute_proofs, list_routing_rules (TOOL_PERMS in auth.ts); provider list in `instructions` comes from the registry.
- **Overlays**: backdrop closes on its own click (`useBackdrop`), a popover's outside press eats the following click — before, the click fell through and reopened/pressed things. Switch/Checkbox flip at once (`useFlip`), revert on rejection.
- **App keyboard gap**: SystemBars pads the decor view by the IME and newer WebViews shrank again → MainActivity strips IME insets from the WebView's parent (native.mjs) + hides any ActionBar. Needs a new APK.
- **Checkout**: paid screen waits for `visibilitychange` (buyer pays in the bank app with the page hidden, so it played unseen). Receipt print = CSS stagger per line (70 ms beat), no print head.
- **Layout shift**: header actions that appeared after data (Novo saque, Nova subconta) pushed the page → render disabled while loading. Skeletons now mirror content (SkeletonRows/SkeletonCard/SkeletonDetail, ChartSkeleton). flow.ts containers extended (grids, balances, kv, tbody...).
- **Harness**: scratchpad `mock.mjs` + `cls.mjs` (PerformanceObserver layout-shift per route, mocked /api with latency) and `ui.mjs`; E2E `e2e/{kavro,sub2,mcp}.mts`. Vault in-process tests must `delete from keyring` first.
- **"SuyPay navbar" in the app**: a NATIVE Android title bar (system font, "SuyPay") drawn over the panel top bar, so Teste/Real and search vanished; owner screenshot `/sdcard/DCIM/Screenshots/*com.suypay.app.jpg` shows it. 1.0.10 `getSupportActionBar().hide()` did NOT fix it (on 1.0.10 the bar was still there). Fix in native.mjs (APK after 2026-10-21 11:40 UTC): FEATURE_NO_TITLE before super.onCreate, EdgeToEdge after it, android:windowNoTitle/windowActionBar in all themes, hide platform + AppCompat bars on create/resume/focus. Unconfirmed on device. Lesson: look at the owner's real screenshots in /sdcard/DCIM/Screenshots before guessing; app issues need an APK update. Panel mobile top bar (owner-approved 2026-10-21): logo left, Teste/Real + search right (no badge below 640px). Sheets close by pulling down from anywhere (content only when scrolled to top), flick or >110px.

Related: [[suypay-card-vault]], [[suypay-flow-app-attempts]], [[suypay-consistency-rules]], [[glok-screenshots]]

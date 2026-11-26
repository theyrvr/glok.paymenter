---
name: suypay-automed-receipt-line
description: "2026-10-21: Auto MED rebuilt on BCB MED rules (evidence.ts, dossier, fulfillment API, 80-day contest), AI was returning empty (finish: length), printed receipt + boleto barcode, llms.txt + 'Use com IA' docs, motion round 'Linha', app GitHub login hand-off page"
metadata:
  node_type: memory
  type: project
  originSessionId: 8a9a7faf-3110-47fb-8ea6-f09a008a232d
  modified: 2026-10-21T04:47:48.610Z
---

Built 2026-10-21 after the owner asked Auto MED to "win every MED", receipts/boleto, AI-friendly docs with tool logos, motion from a video + "atlasmontion.com" (doesn't exist; it's atlasmotion.com), and app fixes.

- **Auto MED**: `server/services/evidence.ts` gathers proofs (paid, buyer, checkout session ip/ua/chosen_at, receipt_viewed_at, fulfillment, history) + `groundOf(reason)` → `MED_RULE` from the BCB Guia do MED v4.3 (MED only for fraud BY THE RECEIVER; desacordo comercial, payer error, third party in good faith are out; IN BCB 766/2026: 80 days to contest a lost MED). `autoDefend` covers MED and chargeback, falls back to `templateDefense` without AI; `writeContest` on lost MED (`auto_defense.contest`). Public dossier `/public/disputes/:id/dossier?t=` is the first proof URL. `POST /v1/payments/:id/fulfillment` + MCP `record_fulfillment`; `GET /v1/disputes/:id/proofs`. Stripe gets structured evidence fields (`DisputeDetails`).
- **AI bug found**: Hack Club proxy model thinks first; with max_tokens 1200 long prompts came back empty (`finish: length`) → every AI defense had failed. Now 4000 tokens, 90 s timeout, error shows finish/refusal.
- **Checkout**: `components/Receipt.tsx` thermal printer (prints only when the page saw the payment; keyed by `printed`), `receipt` in public GET; `server/lib/boleto.ts` normalizes line ↔ 44-digit barcode (FEBRABAN), `components/Barcode.tsx` draws ITF.
- **Docs**: build writes llms.txt, llms-full.txt, `/<slug>.md`; page `ai` + `AiTools.tsx` (logos from Simple Icons CC0 + lovable.dev/icon.svg, monochrome), "Copiar página" menu opens ChatGPT/Claude. Site emits /llms.txt pointing to docs. Logos only in docs, never on the landing ([[glok-design-taste]]).
- **Motion "Linha"** (design/MOTION.md): `:where(h1)` line-rise, `<Rise>` word rise, `.sweep` label bar, `block-rise` reveals, landing `ChapterRail` (≥1360px), `.read-line`.
- **App login**: app flows have state prefix `a.` and don't need the browser cookie (PKCE protects); callback returns an HTML hand-off page (Android `intent://…package=com.suypay.app`) because Chrome drops a 302 to a custom scheme without a user gesture. The "SuyPay navbar" was assumed to be the Android ActionBar → native.mjs forces AppTheme NoActionBar; not confirmed by the owner.

**How to apply:** E2E in scratchpad `e2e/med.mts` (`NO_AI=1` for the template path). Related: [[suypay-med-ai-r2-403]], [[suypay-modes-app-address]], [[glok-design-taste]]

---
name: suypay-protection-logos-brand
description: "2026-10-20: Proteção (anti-fraud/AML risk engine + org suspension), company logos on Cloudflare R2, public /marca brand page"
metadata:
  node_type: memory
  type: project
  originSessionId: 7ebdbcc6-343c-4a53-b03b-4fe4551743f7
  modified: 2026-10-20T06:19:37.103Z
---

Built 2026-10-20 after the owner worried about the platform being used for money laundering/fraud and asked for workspace logos and a brand page.

- **Proteção** (`server/services/risk.ts`, routes `/v1/risk*`, panel Recebimento › Proteção, docs `protection.md`): screen() runs at the start of processPayment. Always-on live card-testing cutoffs (5 declines/IP/hour across all orgs, 5/payer/day, 3/link), signals stored in `payments.risk` (payer_velocity, shared_ip, many_cards, unusual_amount), company limits in `organizations.risk_settings`, blocklist `risk_blocks` stored as HMAC + hint only. Blocked → failed with `failure_code: risk_blocked`. Suspension: `organizations.suspended_at/_reason`, `npm run org:suspend -- <slug> "<motivo>" | --lift`; blocks money-moving routes (MOVES_MONEY in auth.ts) and link payment, keeps reads/refunds/disputes. Privacy page was updated to admit the cross-org IP decline counter.
- **Logos**: `PUT/DELETE /v1/orgs/current/logo` (org.manage), raw image body ≤2 MB, `server/lib/image.ts` checks magic bytes (PNG/JPEG/WebP only, no SVG/animated) and strips metadata, `server/lib/storage.ts` is a SDK-free SigV4 R2 client, keys `logos/<random>.ext` (no org id). Panel redraws to ≤512px WebP before upload. Shown in org switcher (square Avatar) and checkout header (`merchant_logo`). R2_* vars are in `.env` and `.env.production` (git-ignored); they must also be added on Vercel.
- **/marca** (`pages/Brand.tsx`, site route only): logo pieces + downloads from `public/brand/` (written by `design/logo/build.mjs`), grid, clear space, colors, type, motion demos, voice, drawn wrong uses. `LEGAL.brandEmail = marca@suypay.com` is a guess the owner must confirm.

**Why:** owner asked for safer platform, logo upload "seguro e bem feito", and a brand page "certinho bonitinho".
**How to apply:** new money-moving routes must be added to MOVES_MONEY; new payment paths must go through processPayment so screen() runs. E2E scripts: scratchpad `e2e/{logo,risk}.mts`. Related: [[suypay-card-vault]], [[suypay-brand]], [[glok-e2e-tests]]

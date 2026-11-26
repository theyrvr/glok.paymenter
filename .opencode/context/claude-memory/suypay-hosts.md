---
name: suypay-hosts
description: SuyPay host split since 2026-10-19 — panel on dash.<domain>, browser calls api.<domain>, shared session cookie, GitHub callback moved
metadata:
  type: project
---

Since 2026-10-19 the owner wants no `/app/` and no `/api/` in the browser: panel lives at `dash.<domain>/<slug>/...`, site/panel/pay page call `api.<domain>` (frontend `API` in lib/api.ts; server `env.API_URL`, `env.DASH_URL`, `env.panelUrl`). Session cookie has Domain=.<domain> (`env.COOKIE_DOMAIN`); CORS credentials only for own origins. localhost and *.vercel.app keep `/app` and `/api` (no subdomains). `/api/*` still answers on every host for old provider webhooks. OAuth consent host (oauth.) keeps its own same-origin `/api` on purpose.

Payment pages moved from `pay.` to `checkout.<domain>` on 2026-10-19 (`env.CHECKOUT_URL`, legacy `PAY_URL` still read; `onCheckoutHost()` accepts both; vercel.json has both). `pay.` stays only for links already sent.

**Pending at deploy:** add checkout.suypay.com on Vercel (keep pay.suypay.com); if PAY_URL is set on Vercel, replace it with CHECKOUT_URL. add dash.suypay.com domain on Vercel and change the GitHub OAuth App callback to `https://api.suypay.com/auth/github/callback` (or set GITHUB_CALLBACK_URL to the old www one).

**How to apply:** new links to the panel use `panelUrl()`/`withOrg`, never hardcoded `/app`; new fetches use `API`. Related: [[suypay-brand]], [[glok-design-taste]]

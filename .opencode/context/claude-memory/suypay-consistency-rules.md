---
name: suypay-consistency-rules
description: "2026-10-21 owner feedback: no obvious copy, danger buttons everywhere, one line between sections, never name one provider as the only one, shared small footer, receipt redesign, paging"
metadata:
  type: feedback
---

Owner listed many "fora do padrão" issues on 2026-10-21; rules now in design/DESIGN.md + MOTION.md:

- **No obvious copy** ("Só pedimos seu nome, foto e e-mail" on login, "Esta tela muda assim que o banco aprovar"). If removing a sentence loses nothing, remove it.
- **Destructive actions = `variant="danger"`** everywhere (Devolver was danger while Remover logo was ghost → owner flagged). Includes table-row Revogar/Remover/Tirar.
- **One hairline between things**: section top line + block bottom line = double (brand, landing). Audit script idea in MOTION.md "Testar".
- **Never name one provider as if it were the only one**: lists come from `capabilities` (`useProvidersWith` in lib/accounts.ts) or link the docs table; `npm run docs:check` compares connections.md table with code.
- **Shared `SmallFooter`** on privacy, terms, brand, checkout (landing keeps column footer).
- **Receipt**: owner called the thermal-printer receipt "horrível", PDF (window.print) broken, text selectable. Now the paid card itself, line-by-line generation with pink head, real PDF via pdf-lib (`server/lib/receipt-pdf.ts`), print CSS, not selectable, prints on first view per browser too.
- **Checkout card top-aligned** (centered card jumped on every step change).
- **White flash** between pages = full reloads of plain `<a href>` + no inline bg; fixed with `useInPageLinks` + inline theme bg in index.html.
- **Lists page** with `?page=` + `?limit=` (server/lib/page.ts, invalid → 400); panel `usePagedApi` + `MoreRows`.
- **Speed**: DB/Redis are ~fast inside, cost is round trips from Vercel iad1; owner thought we use Drizzle — we use postgres.js (already plain objects, no "lean" needed). Membership cached 15 s (lib/memo.ts), key lookup + rate limit in parallel, touches off-path.

**Why:** owner judges consistency visually and dislikes drift between screens and docs.
**How to apply:** check these before calling any UI/docs work done. Related: [[glok-design-taste]], [[suypay-automed-receipt-line]]

---
name: glok-screenshots
description: How to screenshot the Glok UI on this Termux/Android box without the phantom process killer (signal 9)
metadata:
  node_type: memory
  type: project
  originSessionId: 8fb5d685-da24-4bff-a452-ee2b848896ac
  modified: 2026-10-18T04:55:37.596Z
---

Android kills sessions (signal 9) when too many processes run. Running vite dev + chromium together killed the whole session on 2026-10-18.

**How to apply:** build with `node ../../node_modules/vite/bin/vite.js build` (not npm), serve `apps/web/dist` with a tiny single-process node static server (SPA fallback to index.html), and run playwright-core Chromium (`/root/.cache/ms-playwright/chromium-1243/chrome-linux-arm64/chrome`) with `--single-process --no-zygote --renderer-process-limit=1`. Mock `/api/**` with `page.route` instead of hitting the real DB (the `.env` points at real Postgres/Redis). Take several shots in ONE browser launch AND ONE page (loop with setViewportSize + goto): with --single-process, closing a page kills the browser. playwright-core is not in the repo: `npm i playwright-core@1.56` in the scratchpad. Check every screen at 390px and 1280px.

To debug the live docs/site, load the URL in the same headless Chromium and log `pageerror` — that's how the blank docs (TDZ in `nav.ts`) was found. Related: [[glok-design-taste]]

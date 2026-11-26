---
name: glok-e2e-tests
description: How to test Glok backend end to end without a running server (Hono app.fetch + fake session in Redis)
metadata:
  type: project
---

Backend E2E works without starting a server: import `server/index.js` default and call `root.fetch(new Request('http://localhost/api/...'))`, run with `npx tsx --env-file=.env file.mts` (must be .mts: top-level await). Sessions: insert a throwaway user and `redis.set('sess:'+sha256(token), userId)`, send `cookie: suypay_session=<token>`; OAuth host session is `osess:` + cookie `suypay_oauth_session` (both were glok_* before the 2026-10-19 rename). Delete the throwaway orgs/users at the end.

**Why:** a dev server + browser trips Android's process killer; app.fetch covers routes, auth table and SSE streams in one process.
**How to apply:** for provider adapters, mock `globalThis.fetch` instead of calling real gateways. Related: [[glok-use-env-services]], [[glok-screenshots]]

---
name: glok-use-env-services
description: Never run Postgres (or Redis) locally for Glok; always test against the DATABASE_URL/REDIS_URL in .env
metadata:
  node_type: memory
  type: feedback
  originSessionId: e7259da9-3bf9-4957-9b33-7d9a9aed2e3b
  modified: 2026-10-18T23:51:16.844Z
---

Never start a local Postgres cluster (initdb/pg_ctl) or a local Redis stand-in for Glok. Always use the services in `.env` (DATABASE_URL, REDIS_URL), including for migrations (`npm run db:migrate`) and end-to-end tests.

**Why:** owner said so on 2026-10-18 ("não rode nunca postgres localmente, use sempre as do .env"); also initdb under proot hangs in "tracing stop" and leaves unkillable processes.
**How to apply:** for DB-backed tests, run against .env; keep test data in a throwaway org and clean it up afterwards. Related: [[glok-screenshots]]

---
name: suypay-med-ai-r2-403
description: Every MED gets an AI defense (auto-sent where API allows); s3.suypay.com returns 403 to datacenter IPs so read R2 via signed API (2026-10-21)
metadata:
  node_type: memory
  type: project
  originSessionId: 082e6590-05a7-4331-a588-a3647fe5cf19
  modified: 2026-10-21T02:05:37.329Z
---

- Owner wants AI on **every MED, no exception** (2026-10-21; rebuilt same day, see [[suypay-automed-receipt-line]]). `autoDefend` in server/services/disputes.ts runs on dispute creation + daily cron (`defendOpenMeds`); sends via `submitEvidence` when the adapter accepts evidence, else keeps a draft in `disputes.auto_defense`. AI = OpenAI-compatible env AI_BASE_URL/AI_API_KEY/AI_MODEL (Hack Club proxy, anthropic/claude-haiku-5.5), server/lib/ai.ts. Prompt forbids inventing facts.
- Cloudflare in front of s3.suypay.com answers **403 to GitHub runners and Vercel** (works from a phone). So the API reads app/*/latest.json with `getFile` (signed R2 S3 API) and mobile.yml verifies via `aws s3 cp ... -`, public curl is only a warning.

**Why:** the android release step failed on that 403 and /public/app/android returned "não encontrado".
**How to apply:** never rely on the public R2 URL from servers/CI. AI_* must also be set on Vercel. Related: [[suypay-app-signing-updates]], [[suypay-sound-splash-appfee-pix]]

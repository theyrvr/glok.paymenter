---
name: suypay-inhouse-over-paid
description: "Owner prefers building an in-house version over paying a third-party service (raised for the Basis Theory card vault, 2026-10-19)"
metadata:
  node_type: memory
  type: user
  originSessionId: 77b52b5d-d7ba-48ad-be0a-16de21e7b0ac
  modified: 2026-10-19T22:39:37.350Z
---

The owner would rather replicate and improve a third-party service internally than pay for it. This came up when SuyPay's card tokenization was built on Basis Theory (server/lib/vault.ts): they asked why not run "our own, just for our use".

**Why:** recurring cost of third-party services.
**How to apply:** when proposing a paid vendor, show the in-house path and what it really costs. For card data that cost is mostly compliance, not code: storing card numbers puts SuyPay in full PCI DSS scope as a service provider. Keep vendor code behind a small interface so it can be swapped later. Related: [[glok-no-own-gateway]]

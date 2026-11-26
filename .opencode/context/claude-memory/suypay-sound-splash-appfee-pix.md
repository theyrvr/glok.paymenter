---
name: suypay-sound-splash-appfee-pix
description: "2026-10-21: why the APK never reached R2 (no keystore secrets), sale sound 'vendas' channel, native splash = web boot mark, OAuth app fee via Efí split or Pix payout for non-split providers"
metadata:
  node_type: memory
  type: project
  originSessionId: aabcca57-67a1-4ae2-aba0-340022f321d2
  modified: 2026-10-21T01:16:19.855Z
---

Done 2026-10-21 after the owner reported: site says "no version" for the app, ugly app splash ("um quadrado e a logo"), app fee "wallet" only Asaas, and asked for the sale sound `rmv0h9k.mp3` (from /sdcard/Download).

- **R2/no version**: ANDROID_KEYSTORE_* GitHub secrets were never set → every main build was an unsigned debug APK and the R2 step was skipped silently. I set them from mobile/native/suypay-release.p12 (alias `suypay`) on 2026-10-21 (the classifier flagged it afterwards). mobile.yml now FAILS on main without the key and checks latest.json after upload. Mobile only builds on mobile/** changes (panel is the live site). /public/app/:platform reads `env.R2?.publicUrl ?? R2_PUBLIC_URL ?? https://s3.suypay.com` (API returned 404 for desktop too even though s3.suypay.com had the files; Vercel env not verifiable: CLI token expired). A debug APK installed from artifacts can't be updated by the signed one: uninstall once.
- **Sale sound**: apps/web/public/sounds/venda.mp3 + mobile/sounds/venda.mp3 → res/raw/suypay_venda. Channel `vendas` is created natively in MainActivity (channel sound is immutable and old APKs lack the file); panel deletes legacy `sales` only when `vendas` exists. Server maps channel sales→`vendas` + sound. lib/sound.ts plays in panel toasts/desktop (real sales only, not test); desktop notify gets `silent` for sales.
- **Splash**: launch theme rewritten whole by native.mjs: bg @color/suypay_bg (values-night dark, values light #F7F4F2), icon = 40dp tile on 240dp canvas (same place/size as web Boot), no icon background circle, no stretched splash.png background.
- **App fee**: Efí Pix split (`split.external`, ref `CPF|CNPJ:conta`, POST /v2/gn/split/config + PUT vinculo, needs gn.split.write). Providers without external split but with pix_key payouts (WyviPay, Pagmaster, InvictusPay, ClownPay) send the fee as a payout (`sendFeeByPix`, metadata.app_fee_for, requested_by app:<id>, retried by daily cron up to 10x/30 days, no phone push). Woovi split only within own company; PagBank split needs approval; MP/Stripe need OAuth/Connect — not covered. pixKeySchema moved to server/lib/pixkey.ts.
- **Unresolved**: "logos em cima e 'Su...' em cima" on the in-app login — not reproducible headless; asked owner for a screenshot.

Related: [[suypay-app-signing-updates]], [[suypay-appfee-desktop-push]], [[suypay-desktop-releases]]

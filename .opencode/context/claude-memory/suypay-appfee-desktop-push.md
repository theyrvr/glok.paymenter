---
name: suypay-appfee-desktop-push
description: "2026-10-21: OAuth app fee (application fee via provider split), desktop notifications as devices, why phone push never worked (no Firebase Android app), status badge swap fix, status-bar scrim; KravoPay docs domain doesn't exist"
metadata:
  node_type: memory
  type: project
  originSessionId: e6d9890a-b336-4c72-893e-a30c11557a4a
  modified: 2026-10-20T23:45:37.684Z
---

Built 2026-10-21 after the owner reported: status badge animating "from the side", app scroll under the status bar, no push after a test payment, "Ligar neste celular" doing nothing, and asked for Windows/Ubuntu notifications, KravoPay, and a way for OAuth app developers to earn.

- **Push root cause**: the Firebase project `suypay` had NO Android app registered, and the GitHub secret GOOGLE_SERVICES_JSON was never set → APK built without Firebase → getToken throws. Auto mode blocked me from creating the Firebase app with the service account; left `scratchpad/firebase-android.mjs` (creates app, writes mobile/native/google-services.json, `gh secret set`) for the owner to run, then a new mobile build is needed. Also FCM_* must be on Vercel. Panel now shows why (DeviceState: unavailable/denied/offline). New devices default `prefs.test = true`.
- **Desktop notifications**: computer = device with platform 'desktop' (random token in desktop settings.json), server delivers via Redis channel `live:dev:<id>` + 1 h buffer (`deliverToDevice`/`deviceStream` in services/live.ts, GET /v1/me/devices/:id/stream, `?last=` replay). Electron main shows the Notification; closing hides to tray on both OSes (`settings.background`), "Abrir ao ligar o computador" (Windows login item, Linux ~/.config/autostart). Live-stream toasts no longer make OS notifications.
- **App fee**: services/appfees.ts. oauth_apps.fee {fixed, percent ≤20, required, receivers{provider: ref}}, grant keeps accepted terms (min of grant/current applies), payments.application_fee (status derived in serializeFee). Paid as an extra split part to the developer; only providers with `split.external` (Asaas walletId; sandbox auto in test). `application_fee_amount` lowers it per payment. Fee changes panel-only. Report GET /v1/oauth-apps/:id/fees.
- **Badge**: flex items blockify `.swap`, so Swap's width morph checks the parent is flex/grid. `--inset-*` vars prefer Capacitor's `--safe-area-inset-*`; `.is-app body::before` scrim over the status bar.
- **KavroPay**: "kravopay" was a typo; the owner later gave docs.kavropay.online and it is integrated (see [[suypay-kavro-sublink-motion]]).

**How to apply:** E2E scripts in scratchpad `e2e/{appfee,desktop}.mts`; badge verified by pausing animations at fixed currentTime (real timing is unreliable on this box). Related: [[suypay-desktop-releases]], [[suypay-modes-app-address]], [[suypay-flow-app-attempts]]

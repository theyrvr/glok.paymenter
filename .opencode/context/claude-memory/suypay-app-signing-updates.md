---
name: suypay-app-signing-updates
description: "2026-10-20: Android app signed with one fixed key (mobile/native/suypay-release.p12, never lose), APK + latest.json in R2 for in-app update prompt, own adaptive icon, iPhone = PWA (free)"
metadata:
  node_type: memory
  type: project
  originSessionId: ede90d35-ba8b-42ae-81da-a8e96d30b4f4
  modified: 2026-10-20T16:16:04.162Z
---

Fixed 2026-10-20 after the owner reported: login button didn't open Chrome, long-press almost copied the link, icon "leaking black", app couldn't update, "sem certificado". Only free solutions wanted, for Android and iOS.

- **Updates/"certificado"**: CI built debug APKs with a new random key per run, so a new APK never installed over the old. Now a fixed PKCS12 key `mobile/native/suypay-release.p12` + `.password` (git-ignored; alias `suypay`; losing it = users must uninstall). Secrets via scratchpad `secrets-app.sh` (auto mode blocks me writing GitHub secrets: the owner runs it). Signed main builds upload `app/android/suypay-<ver>.apk` + `latest.json` to R2; `GET /api/public/app/android` → `checkAppUpdate` in lib/native.ts → confirm dialog in Layout.tsx. Play Protect warnings for sideloaded apps only go away with Play Store ($25 once).
- **Login**: startAppShell's capture click handler also opened the API link → two tabs racing. Links with `data-app-self` are skipped.
- **Icon**: capacitor-assets insets the adaptive background 16.7% (black ring). native.mjs writes its own adaptive XML (pink color + vector S + monochrome) and the Android 12 splash attributes.
- **iOS**: a native app needs Apple Developer ($99/yr) — not free. Free path: PWA (manifest.webmanifest, start_url /app). Web push for the PWA not built yet.

**How to apply:** never regenerate the key; app version code = CI run_number. Related: [[suypay-flow-app-attempts]], [[suypay-modes-app-address]]

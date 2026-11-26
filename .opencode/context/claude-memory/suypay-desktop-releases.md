---
name: suypay-desktop-releases
description: "2026-10-20: Electron desktop app (desktop/), app release push endpoint + token, apps refuse new signups, safe areas/theme/scrollbar in the apps, site 'Baixar o app'"
metadata:
  type: project
---

Built 2026-10-20 after the owner asked for: mobile scroll/scrollbar in our style, update push to everyone, app following phone theme and not going under the status bar, animated "add field" rows in dialogs, app usable only by accounts made on the site, "Baixar o app" on the site per OS, and Windows/Linux apps with Discord RPC.

- **desktop/** (outside workspaces, like mobile/): Electron 44, main.cjs + sandboxed preload.cjs exposing `window.suypayDesktop` (DesktopBridge in lib/native.ts). Sign-in = same PKCE hand-off but the browser returns to `http://127.0.0.1:<port>/auth` (`/auth/github?app=&port=`). Tray (Windows hides to tray on close, Linux quits), electron-updater generic from R2 `app/desktop/`, Discord RPC via @xhayper/discord-rpc. `.github/workflows/desktop.yml` builds NSIS + AppImage/.deb, uploads to R2, writes `app/windows|linux/latest.json`.
- **Discord Application ID** 1562201470718443551 (given by owner 2026-10-20) lives in desktop/package.json `suypay.discordClientId`; repo variable `DISCORD_CLIENT_ID` only overrides it.
- **Release push**: `POST /api/internal/app-release` (server/routes/releases.ts), Bearer token whose SHA-256 is hardcoded there; plaintext only in GitHub secret `APP_RELEASE_TOKEN` (set 2026-10-20, plaintext not kept anywhere else). Android → FCM to all android devices, channel `updates`, data.kind `app.update` → app re-offers the update. Redis NX per version.
- **Apps refuse new accounts**: app/desktop GitHub callback for a user without user row + membership → `signup_on_site`, nothing created.
- **Safe areas / theme**: Capacitor SystemBars insetsHandling css + EdgeToEdge.enable in MainActivity (native.mjs); app.css pads by env(safe-area-inset-*). Apps follow system theme (index.html + followSystemTheme), `.theme-toggle` hidden in `.is-app`. @capacitor/status-bar removed.
- **Scrollbar gotcha**: in Chrome 121+ `scrollbar-width/color` disable `::-webkit-scrollbar` rules; standard props now only under `@supports not selector(::-webkit-scrollbar)` (design/tokens.css).
- **flow.ts**: any flex-column/one-column grid inside `.modal-body/.sheet-body` is a flow container; list rows keyed by position use `useRowKeys` (NewPayment.tsx).

- **App polish round 2 (2026-10-20)**: in `.is-app` the page scrolls inside <body> (Android ignores ::-webkit-scrollbar on the viewport) → use `scrollPageTop()` not window.scrollTo; bars/dialog backdrop have no backdrop-filter in the app (WebView jank); useApi keeps a per org:mode:path memory cache (stale-while-revalidate); boot mark breathes by scale only, aligned to timeline (alignBoot); logout uses location.replace without setting anonymous (was flashing /login); Login shows Boot while session loads; Android splash icon = ic_splash_s with its own pink. Test-mode pushes: title "Teste · …", Android channel `tests`, null-mode events never notify; Configuração re-registers the phone (syncThisDevice) so "Ligar neste celular" isn't wrong after re-login.

- **Own title bar (2026-10-21, v2)**: owner said the first overlay version "aumentou o card" (panel content reached the bar). Now the BrowserWindow's own page is titlebar.html (+ titlebar.cjs bridge, IPC `frame`/`frame-do` only from that file) and the panel lives in a WebContentsView (`view`, `panel()`) laid out 36px below; never go back to an overlay/--inset-top hack. Fluent scrollbars disabled by switch (owner: desktop scroll "sem design"). Self-update: hourly check, silent quitAndInstall when the window is hidden/minimized/unfocused 1 min (Windows + AppImage), `settings.updateHidden` reopens to tray. Android: AppUpdater plugin (PackageInstaller session, USER_ACTION_NOT_REQUIRED) → silent after the first self-install, installed on appStateChange background. Test sales ring the sale sound everywhere (channel `vendas_teste`, PushChannel `test_sales`).

**How to apply:** new app-only features go through DesktopBridge/native.ts; new desktop IPC must check `fromPanel`. Related: [[suypay-modes-app-address]], [[suypay-app-signing-updates]]

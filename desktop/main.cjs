// The Sarah computer app (Windows and Linux): a window on the panel itself (dash.sarah.rest), always current like the
// phone app (mobile/). What only a desktop app does lives here: the GitHub sign-in through the system browser and back
// to a local port, system notifications, the tray, self-update from R2 (electron-updater) and the Discord status.
//
// The panel gets only the small bridge in preload.cjs; it never reaches Node. Only the panel and its API open in the
// window: anything else goes to the system browser.
const { app, BrowserWindow, Menu, WebContentsView, Notification, Tray, dialog, ipcMain, nativeImage, nativeTheme, session, shell } = require('electron')
const { autoUpdater } = require('electron-updater')
const crypto = require('node:crypto')
const fs = require('node:fs')
const os = require('node:os')
const http = require('node:http')
const path = require('node:path')
const { pathToFileURL } = require('node:url')
const pkg = require('./package.json')

const DASH = process.env.SUYPAY_DASH_URL || 'https://dash.sarah.rest'
const dashHost = new URL(DASH).hostname
/** api.<domain> next to dash.<domain>: the panel calls it, and the sign-in starts on it */
const apiHost = dashHost.startsWith('dash.') ? dashHost.replace(/^dash\./, 'api.') : dashHost
const OWN = new Set([dashHost, apiHost])
const SITE = dashHost.startsWith('dash.') ? `https://www.${dashHost.slice(5)}` : DASH
/** The Discord application whose name shows as "Jogando Sarah" (desktop/README.md). Empty: no Discord status. */
const DISCORD_CLIENT_ID = process.env.SUYPAY_DISCORD_CLIENT_ID || pkg.suypay?.discordClientId || ''
const ICON = path.join(__dirname, 'assets', 'icon.png')

// the panel knows it is inside the app before any script of it runs (index.html): no landing, the system's theme
app.userAgentFallback = `${app.userAgentFallback} SarahApp SuyPayApp SarahDesktop/${app.getVersion()} SuyPayDesktop/${app.getVersion()}`
if (process.platform === 'win32') app.setAppUserModelId('com.suypay.app')
// Windows 11's Fluent scrollbars are drawn by the system and skip the panel's own (design/tokens.css): the classic
// ones, which take the panel's style, like in Chrome
app.commandLine.appendSwitch('disable-features', 'FluentScrollbar,FluentOverlayScrollbar,OverlayScrollbar')

/* ── settings: a small JSON next to the app's data ── */
const settingsFile = () => path.join(app.getPath('userData'), 'settings.json')
// background: closing the window keeps the app in the tray, so sale notifications keep coming (both systems; opening
// the app again shows the window, even where the tray icon is hidden). login: opens hidden when the computer starts.
const settings = { discord: true, background: true, login: false, ...(() => { try { return JSON.parse(fs.readFileSync(settingsFile(), 'utf8')) } catch { return {} } })() }
const save = () => { try { fs.writeFileSync(settingsFile(), JSON.stringify(settings)) } catch { /* read-only profile */ } }
// opened by the computer at login, or reopened by an update that installed itself while the window was hidden:
// straight to the tray
const startHidden = process.argv.includes('--hidden') || settings.updateHidden === true
if (settings.updateHidden) { delete settings.updateHidden; save() }

/** @type {BrowserWindow | null} */
let win = null
/**
 * The panel, in its own view under our title bar (titlebar.html, the window's own page). Being a separate view,
 * nothing of the panel (its top bar, a dialog, the page's scrollbar) ever reaches the bar's strip.
 * @type {WebContentsView | null}
 */
let view = null
const panel = () => (view && !view.webContents.isDestroyed() ? view.webContents : null)
/** Windows and Linux: our bar instead of the system's. The Mac keeps its own. */
const OWN_BAR = process.platform !== 'darwin'
const BAR = 36
/** @type {Tray | null} */
let tray = null
let quitting = false

/** The panel or its API, over https (http only when SUYPAY_DASH_URL points at a local panel) */
const isOwn = (url) => { try { const u = new URL(url); return (u.protocol === 'https:' || DASH.startsWith('http:')) && OWN.has(u.hostname) } catch { return false } }
const OFFLINE = path.join(__dirname, 'offline.html')
const isOffline = (url) => url.startsWith(pathToFileURL(OFFLINE).href)
/** Only web addresses leave for the browser: never file:, javascript: or a scheme that starts another program */
function openExternal(url) {
  try { const u = new URL(url); if (u.protocol === 'https:' || u.protocol === 'http:') void shell.openExternal(u.href) } catch { /* not an address */ }
}
function show() {
  if (!win) return createWindow()
  if (win.isMinimized()) win.restore()
  win.show()
  win.focus()
}

function createWindow() {
  const bg = nativeTheme.shouldUseDarkColors ? '#0c0b0d' : '#fbf8f9'
  win = new BrowserWindow({
    width: 1280, height: 820, minWidth: 380, minHeight: 560, show: false, title: 'Sarah', icon: ICON,
    backgroundColor: bg, autoHideMenuBar: true,
    // no system title bar on Windows and Linux: titlebar.html is ours (minimize, maximize, close) in the panel's
    // colors. Windows keeps its resize borders, snap and shadow.
    ...(OWN_BAR ? { titleBarStyle: 'hidden' } : {}),
    webPreferences: { preload: path.join(__dirname, 'titlebar.cjs'), contextIsolation: true, sandbox: true, nodeIntegration: false },
  })
  view = new WebContentsView({ webPreferences: { preload: path.join(__dirname, 'preload.cjs'), contextIsolation: true, sandbox: true, nodeIntegration: false, spellcheck: true, autoplayPolicy: 'no-user-gesture-required' } })
  view.setBackgroundColor(bg)
  win.contentView.addChildView(view)
  const layout = () => {
    if (!win || !view) return
    const [width, height] = win.getContentSize()
    const top = OWN_BAR && !win.isFullScreen() ? BAR : 0
    view.setBounds({ x: 0, y: top, width, height: Math.max(0, height - top) })
  }
  layout()
  // a downloaded update waits for the window to be left alone (self-update below)
  for (const ev of ['hide', 'blur', 'minimize']) win.on(ev, whenIdle)
  for (const ev of ['show', 'focus', 'restore']) win.on(ev, () => clearTimeout(idle))
  for (const ev of ['resize', 'maximize', 'unmaximize', 'enter-full-screen', 'leave-full-screen', 'restore']) win.on(ev, layout)
  // the keyboard goes to the panel, never to the bar
  win.on('focus', () => panel()?.focus())
  if (OWN_BAR) void win.loadFile(path.join(__dirname, 'titlebar.html'))
  // started with the computer: straight to the tray, notifications on, no window in the way
  win.once('ready-to-show', () => { if (!startHidden) win?.show() })
  if (!OWN_BAR) setImmediate(() => { if (!startHidden) win?.show() })
  const wc = view.webContents
  // links to other sites, window.open, a redirect out (GitHub): the browser, never this window
  wc.setWindowOpenHandler(({ url }) => { openExternal(url); return { action: 'deny' } })
  const guard = (e, url) => { if (!isOwn(url) && !isOffline(url)) { e.preventDefault(); openExternal(url) } }
  wc.on('will-navigate', guard)
  wc.on('will-redirect', guard)
  // no internet (or the panel down): a page of our own that tries again
  wc.on('did-fail-load', (_e, code, _desc, url, isMain) => {
    if (!isMain || code === -3 /* aborted: a navigation replaced it */) return
    void panel()?.loadFile(OFFLINE, { query: { to: isOwn(url) ? url : DASH } })
  })
  // hidden in the tray: Discord stops showing the screen
  win.on('show', () => void pushPresence())
  win.on('hide', () => void pushPresence())
  win.on('close', (e) => {
    // stays in the tray, so sale notifications keep coming (turned off in the tray menu, it quits)
    if (!quitting && settings.background) {
      e.preventDefault()
      win?.hide()
      // said once, so closing the window never looks like the avisos stopped
      if (!settings.toldBackground) { settings.toldBackground = true; save(); notify({ title: 'A Sarah continua aberta', body: tray ? 'Os avisos de venda seguem chegando. Para sair de vez, use o ícone da Sarah perto do relógio.' : 'Os avisos de venda seguem chegando. Abra a Sarah de novo para ver a janela.' }) }
    }
  })
  // the bar's buttons follow the window: restore icon when maximized, dimmed when another window has the focus
  for (const ev of ['maximize', 'unmaximize', 'focus', 'blur', 'enter-full-screen', 'leave-full-screen']) win.on(ev, sendFrame)
  win.on('closed', () => { view?.webContents.close?.(); view = null; win = null })
  void wc.loadURL(DASH)
}

/* ── sign-in: the browser comes back to a one-time port on 127.0.0.1 (server/routes/auth.ts) ── */
let authServer = null
const DONE_PAGE = (ok) => `<!doctype html><html lang="pt-BR"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Sarah</title>
<style>:root{color-scheme:dark light}body{margin:0;min-height:100vh;display:grid;place-items:center;font:16px system-ui,sans-serif;background:#0c0b0d;color:#f4eef1}@media(prefers-color-scheme:light){body{background:#fbf8f9;color:#140f12}}main{text-align:center;padding:24px}h1{font-size:22px;margin:0 0 8px}p{margin:0;opacity:.7}</style>
<main><h1>${ok ? 'Pronto, pode voltar para o app' : 'Não deu para entrar'}</h1><p>${ok ? 'A Sarah já está abrindo. Esta aba pode ser fechada.' : 'Volte para o app e tente de novo.'}</p></main></html>`

function authPort() {
  if (authServer) { authServer.close(); authServer = null }
  return new Promise((resolve, reject) => {
    const server = http.createServer((req, res) => {
      const u = new URL(req.url ?? '/', 'http://127.0.0.1')
      if (u.pathname !== '/auth') { res.writeHead(404).end(); return }
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' }).end(DONE_PAGE(u.searchParams.has('code')))
      // the same shape as the phone app's link, so the panel finishes both the same way (lib/native.ts)
      panel()?.send('auth-return', `com.suypay.app://auth?${u.searchParams}`)
      show()
      server.close()
      if (authServer === server) authServer = null
    })
    server.on('error', reject)
    server.listen(0, '127.0.0.1', () => resolve(server.address().port))
    // the sign-in has 10 minutes on the server; nobody waits that long here
    setTimeout(() => { server.close(); if (authServer === server) authServer = null }, 10 * 60_000).unref()
    authServer = server
  })
}

/* ── Discord status: the screen open in the panel, never a company name or an amount ── */
let rpc = null
let rpcReady = false
let presence = null
const startedAt = new Date()
let retry = null

async function connectDiscord() {
  if (!DISCORD_CLIENT_ID || !settings.discord || rpc) return
  try {
    const { Client } = await import('@xhayper/discord-rpc')
    const client = new Client({ clientId: DISCORD_CLIENT_ID, transport: { type: 'ipc' } })
    rpc = client
    client.on('ready', () => { rpcReady = true; void pushPresence() })
    client.on('disconnected', () => { rpcReady = false; rpc = null; scheduleDiscord() })
    await client.login()
  } catch {
    // Discord closed or not installed: try again in a while, quietly
    rpcReady = false; rpc = null; scheduleDiscord()
  }
}
function scheduleDiscord() {
  clearTimeout(retry)
  if (settings.discord && DISCORD_CLIENT_ID) retry = setTimeout(() => void connectDiscord(), 60_000)
}
async function pushPresence() {
  if (!rpc || !rpcReady) return
  try {
    if (!presence || !win?.isVisible()) return void (await rpc.user?.clearActivity())
    await rpc.user?.setActivity({
      details: 'Cuidando das vendas', state: presence.section, startTimestamp: startedAt,
      largeImageKey: `${SITE}/app-icon-512.png`, largeImageText: 'Sarah', instance: false,
      buttons: [{ label: 'Conhecer a Sarah', url: SITE }],
    })
  } catch { /* Discord went away mid-call: "disconnected" brings it back */ }
}
async function setDiscord(on) {
  settings.discord = on
  save()
  if (on) return void connectDiscord()
  clearTimeout(retry)
  const client = rpc
  rpc = null; rpcReady = false
  try { await client?.user?.clearActivity(); await client?.destroy() } catch { /* already gone */ }
}

/* ── tray ── */
function createTray() {
  try {
    tray = new Tray(nativeImage.createFromPath(ICON).resize({ width: 32, height: 32 }))
  } catch { tray = null; return }
  tray.setToolTip('Sarah')
  const menu = () => Menu.buildFromTemplate([
    { label: 'Abrir a Sarah', click: show },
    ...(DISCORD_CLIENT_ID ? [{ label: 'Mostrar no Discord', type: 'checkbox', checked: settings.discord, click: (i) => { void setDiscord(i.checked); tray?.setContextMenu(menu()) } }] : []),
    { label: 'Continuar recebendo avisos com a janela fechada', type: 'checkbox', checked: settings.background, click: (i) => { settings.background = i.checked; save(); tray?.setContextMenu(menu()) } },
    { label: 'Abrir ao ligar o computador', type: 'checkbox', checked: settings.login, click: (i) => { setLogin(i.checked); tray?.setContextMenu(menu()) } },
    { label: 'Procurar atualização', click: () => checkUpdates(true) },
    { type: 'separator' },
    { label: 'Sair', click: () => { quitting = true; app.quit() } },
  ])
  tray.setContextMenu(menu())
  tray.on('click', show)
}

/*
 * ── self-update: the installer CI put in R2 (.github/workflows/desktop.yml) ──
 * Downloaded by itself, and installed by itself as soon as nobody is using the window (hidden in the tray, or
 * another window in front for a minute): the app closes, updates and opens again as it was. Someone at the window
 * gets the offer to restart now; otherwise it waits for the window to be left alone, or for the app to close.
 * The .deb is the exception: the system asks for the password, so it only updates when the app closes.
 */
let asked = false
let ready = null
let idle = null
const canSilent = process.platform === 'win32' || !!process.env.APPIMAGE
const inUse = () => !!win && win.isVisible() && !win.isMinimized() && win.isFocused()
function installNow() {
  if (!ready) return
  settings.updateHidden = !win || !win.isVisible() || win.isMinimized()
  save()
  quitting = true
  autoUpdater.quitAndInstall(true, true)
}
/** Left alone (hidden, minimized or behind another window): installs in a minute, unless the window comes back */
function whenIdle() {
  clearTimeout(idle)
  if (!ready || !canSilent || inUse()) return
  idle = setTimeout(() => { if (!inUse()) installNow() }, 60_000)
}
function checkUpdates(byHand = false) {
  if (!app.isPackaged) return
  autoUpdater.checkForUpdates().then((r) => {
    if (byHand && !r?.isUpdateAvailable) void dialog.showMessageBox({ type: 'info', title: 'Sarah', message: 'Você já está na versão mais nova.', detail: `Versão ${app.getVersion()}` })
  }).catch(() => {
    if (byHand) void dialog.showMessageBox({ type: 'warning', title: 'Sarah', message: 'Não deu para procurar atualização agora.', detail: 'Confira a internet e tente de novo.' })
  })
}
autoUpdater.autoDownload = true
autoUpdater.autoInstallOnAppQuit = true
autoUpdater.on('update-downloaded', async (info) => {
  ready = info
  if (!inUse()) return whenIdle()
  if (asked) return
  asked = true
  const { response } = await dialog.showMessageBox({
    type: 'info', buttons: ['Reiniciar agora', 'Depois'], defaultId: 0, cancelId: 1, title: 'Sarah',
    message: `A versão ${info.version} está pronta`, detail: canSilent ? 'Reinicie para usar. Se preferir, ela entra sozinha quando você deixar a janela de lado.' : 'Reinicie para usar. Se preferir, ela entra sozinha da próxima vez que o app fechar.',
  })
  if (response === 0) installNow()
  else whenIdle()
})

/* ── open with the computer: Windows through its login items, Linux through ~/.config/autostart (XDG) ── */
const autostartFile = () => path.join(app.getPath('appData'), 'autostart', 'suypay.desktop')
function setLogin(on) {
  settings.login = on
  save()
  if (process.platform === 'linux') {
    // an AppImage moves with its file: the path it runs from now is the one to start
    const exe = process.env.APPIMAGE || process.execPath
    try {
      if (on) { fs.mkdirSync(path.dirname(autostartFile()), { recursive: true }); fs.writeFileSync(autostartFile(), `[Desktop Entry]\nType=Application\nName=Sarah\nExec="${exe.replace(/"/g, '\\"')}" --hidden\nIcon=suypay\nX-GNOME-Autostart-enabled=true\nTerminal=false\n`) }
      else fs.rmSync(autostartFile(), { force: true })
    } catch { /* read-only home: the box stays as asked, nothing starts */ }
  } else app.setLoginItemSettings({ openAtLogin: on, args: on ? ['--hidden'] : [] })
}

/*
 * ── notifications ──
 * The panel listens to this computer's own stream (server/services/live.ts) and hands each notification here: the
 * system shows it (Windows notification center, the Ubuntu/GNOME banner via libnotify) even with the window hidden.
 * A click opens the window on the screen it is about. Each computer is one device with a random secret of its own,
 * kept in settings.json; the server knows it only by its row in Configuração.
 */
function device() {
  if (!settings.deviceToken) { settings.deviceToken = crypto.randomBytes(32).toString('base64url'); save() }
  const system = process.platform === 'win32' ? 'Windows' : process.platform === 'darwin' ? 'Mac' : 'Linux'
  return { token: settings.deviceToken, name: `${system} · ${os.hostname()}`.slice(0, 80) }
}
/** Notifications on screen now, so a newer one about the same payment replaces the older one instead of piling up */
const shown = new Map()
function notify(n) {
  if (!Notification.isSupported() || !n?.title) return
  // silent = a sale: the panel already rang the Sarah sale sound (lib/sound.ts), the system's would ring over it
  if (n.tag) shown.get(n.tag)?.close()
  const note = new Notification({ title: n.title.slice(0, 120), body: (n.body ?? '').slice(0, 300), icon: ICON, silent: n.silent === true, timeoutType: 'default' })
  if (n.tag) { shown.set(n.tag, note); note.on('close', () => { if (shown.get(n.tag) === note) shown.delete(n.tag) }) }
  note.on('click', () => { show(); panel()?.send('notification-click', n.data ?? {}) })
  note.show()
}

/* ── our title bar (titlebar.html, its bridge in titlebar.cjs): only that page moves the window ── */
const frameState = () => ({ maximized: !!win?.isMaximized(), focused: !!win?.isFocused(), fullscreen: !!win?.isFullScreen() })
function sendFrame() { if (win && !win.isDestroyed()) win.webContents.send('frame', frameState()) }
const fromWindow = (e) => !!win && e.sender === win.webContents && e.senderFrame === e.sender.mainFrame && e.senderFrame.url.startsWith(pathToFileURL(path.join(__dirname, 'titlebar.html')).href)
ipcMain.on('frame', (e) => { e.returnValue = fromWindow(e) ? frameState() : null })
ipcMain.on('frame-do', (e, what) => {
  if (!fromWindow(e) || !win) return
  if (what === 'minimize') win.minimize()
  else if (what === 'maximize') win.isMaximized() ? win.unmaximize() : win.maximize()
  // the same as the system's X: to the tray when "background" is on (the close handler above)
  else if (what === 'close') win.close()
})

/* ── the bridge (preload.cjs): only the panel may use it ── */
const fromPanel = (e) => { try { return isOwn(e.senderFrame?.url ?? '') } catch { return false } }
ipcMain.on('version', (e) => { e.returnValue = app.getVersion() })
ipcMain.on('open-external', (e, url) => { if (fromPanel(e) && typeof url === 'string') openExternal(url) })
ipcMain.on('focus', (e) => { if (fromPanel(e)) show() })
ipcMain.handle('auth-port', (e) => { if (!fromPanel(e)) throw new Error('not allowed'); return authPort() })
ipcMain.handle('device', (e) => { if (!fromPanel(e)) throw new Error('not allowed'); return device() })
ipcMain.on('notify', (e, n) => { if (fromPanel(e) && n && typeof n.title === 'string') notify(n) })
ipcMain.on('presence', (e, p) => {
  if (!fromPanel(e)) return
  presence = p && typeof p.section === 'string' ? { section: p.section.slice(0, 60) } : null
  void pushPresence()
})

/* ── start ── */
if (!app.requestSingleInstanceLock()) app.quit()
else {
  app.on('second-instance', show)
  app.whenReady().then(() => {
    Menu.setApplicationMenu(null)
    // the panel may show notifications and copy to the clipboard; camera, microphone, location and the rest: no
    const allowed = new Set(['notifications', 'clipboard-sanitized-write', 'fullscreen'])
    session.defaultSession.setPermissionRequestHandler((wc, perm, cb) => cb(allowed.has(perm) && isOwn(wc.getURL())))
    session.defaultSession.setPermissionCheckHandler((_wc, perm, origin) => allowed.has(perm) && isOwn(origin))
    createWindow()
    createTray()
    // the setting can be stale (the AppImage moved, the user removed the entry): written again on each start
    if (settings.login) setLogin(true)
    void connectDiscord()
    checkUpdates()
    setInterval(checkUpdates, 3600_000).unref()
  })
  app.on('before-quit', () => { quitting = true })
  app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit() })
  app.on('activate', show)
}

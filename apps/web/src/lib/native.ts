import { api } from './api'
import { panelSection } from './router'
import { isSale, playSaleSound } from './sound'

/*
 * The Sarah phone app (mobile/, Capacitor) opens this same panel. Here is the little the panel does differently
 * inside it: ask to notify sales, hand the phone's push token to the API, open the right screen when a
 * notification is tapped, and the Android back button. In a browser none of this loads.
 */

type Cap = { isNativePlatform?: () => boolean; getPlatform?: () => string }
const cap = () => (typeof window !== 'undefined' ? (window as unknown as { Capacitor?: Cap }).Capacitor : undefined)

export const isNativeApp = () => !!cap()?.isNativePlatform?.()
export const nativePlatform = () => (isNativeApp() ? (cap()!.getPlatform?.() as 'android' | 'ios') : null)

/*
 * Notifications come from Firebase Cloud Messaging on both systems (@capacitor-firebase/messaging, installed in the
 * app): the token is an FCM token on iOS too, so the server has one way to send. The plugin is reached through the
 * native bridge by name, without its web package (which would bring the Firebase JS SDK into the panel).
 */
type Listener = { remove: () => Promise<void> }
type FcmNotification = { title?: string; body?: string; data?: Record<string, unknown> }
interface FirebaseMessagingPlugin {
  checkPermissions(): Promise<{ receive: 'prompt' | 'prompt-with-rationale' | 'granted' | 'denied' }>
  requestPermissions(): Promise<{ receive: 'prompt' | 'prompt-with-rationale' | 'granted' | 'denied' }>
  getToken(): Promise<{ token: string }>
  deleteToken(): Promise<void>
  createChannel(c: { id: string; name: string; description?: string; importance?: number; visibility?: number; sound?: string; vibration?: boolean; lights?: boolean; lightColor?: string }): Promise<void>
  listChannels(): Promise<{ channels: { id: string }[] }>
  deleteChannel(o: { id: string }): Promise<void>
  addListener(e: 'tokenReceived', fn: (x: { token: string }) => void): Promise<Listener>
  addListener(e: 'notificationReceived', fn: (x: { notification: FcmNotification }) => void): Promise<Listener>
  addListener(e: 'notificationActionPerformed', fn: (x: { notification: FcmNotification }) => void): Promise<Listener>
}
/**
 * A native plugin by name, handed over inside an object. The plugin itself answers any property as a native method,
 * "then" too: given to `await` (or returned from an async function) it asks the phone for a "then" that doesn't
 * exist and waits forever, so the sign-in button and the push token silently did nothing.
 */
const plugins = new Map<string, unknown>()
const plugin = async <T>(name: string): Promise<{ it: T }> => {
  const { registerPlugin } = await import('@capacitor/core')
  if (!plugins.has(name)) plugins.set(name, registerPlugin<T>(name))
  return { it: plugins.get(name) as T }
}
const messaging = () => plugin<FirebaseMessagingPlugin>('FirebaseMessaging')

const DEVICE_KEY = 'suypay:device'
export const currentDeviceId = () => { try { return localStorage.getItem(DEVICE_KEY) } catch { return null } }

/** What a notification carries (server/services/notify.ts): where it leads, the company, the mode and the event */
export type PushTap = { url?: string; org?: string; mode?: string; type?: string; kind?: string; id?: string }

/**
 * Android channels the server sends to (PushChannel in server/lib/push.ts). Each can be silenced in the phone.
 * Sales ring in "vendas", with the sale sound, which the app makes itself (mobile/scripts/native.mjs): a channel's
 * sound never changes once made. "sales" is the old one, phone sound, only for builds that don't have "vendas".
 */
const LEGACY_SALES = { id: 'sales', name: 'Vendas', description: 'Vendas aprovadas e assinaturas novas', importance: 5 }
const CHANNELS = [
  { id: 'alerts', name: 'Avisos importantes', description: 'Contestações, saques com erro, assinaturas atrasadas e cobranças barradas', importance: 5 },
  { id: 'activity', name: 'Movimentações', description: 'Devoluções, saques pagos e assinaturas canceladas', importance: 3 },
  { id: 'updates', name: 'Atualizações do app', description: 'Quando sai uma versão nova do app', importance: 3 },
  // the test mode never shares a channel with real money: its own sound setting, its own switch in the phone (its
  // sales ring in "vendas_teste", made by the app with the sale sound like "vendas")
  { id: 'tests', name: 'Modo de teste', description: 'Avisos do modo de teste, quando ligados na Configuração', importance: 3 },
]

/**
 * Asks for permission (once: if the person said no, only the button in Settings asks again) and registers this
 * phone. `onTap` gets where a tapped notification leads.
 */
export async function startNativeApp({ onTap, onForeground, ask }: { onTap: (t: PushTap) => void; onForeground: (title: string, body: string, data: PushTap) => void; ask: boolean }) {
  if (!isNativeApp()) return () => {}
  const [{ it: FM }, { App }] = await Promise.all([messaging(), import('@capacitor/app')])
  const subs = await Promise.all([
    FM.addListener('tokenReceived', ({ token }) => void saveToken(token)),
    FM.addListener('notificationActionPerformed', ({ notification }) => onTap((notification.data ?? {}) as PushTap)),
    FM.addListener('notificationReceived', ({ notification }) => onForeground(notification.title ?? '', notification.body ?? '', (notification.data ?? {}) as PushTap)),
    App.addListener('backButton', ({ canGoBack }) => { if (canGoBack) history.back(); else void App.minimizeApp() }),
  ])
  // Android 8+: the channels the server sends to, with sound; the important ones also pop up over other apps
  if (nativePlatform() === 'android') {
    const has = await FM.listChannels().then((r) => r.channels.some((c) => c.id === 'vendas'), () => false)
    if (has) await FM.deleteChannel({ id: LEGACY_SALES.id }).catch(() => null)
    await Promise.all([...CHANNELS, ...(has ? [] : [LEGACY_SALES])].map((c) => FM.createChannel({ ...c, visibility: 1, sound: 'default', vibration: c.importance >= 4, lights: true, lightColor: '#D8135C' }).catch(() => null)))
  }
  let perm = await FM.checkPermissions()
  if (perm.receive.startsWith('prompt') && ask) perm = await FM.requestPermissions()
  if (perm.receive === 'granted') await fcmToken(FM).then(saveToken, () => null)
  return () => subs.forEach((s) => void s.remove())
}

/** Fired when this phone's registration changes, so Configuração redraws "Este" and the button */
export const DEVICE_CHANGED = 'suypay:device'

async function saveToken(token: string) {
  if (!token) return false
  try {
    const d = await api<{ id: string }>('/v1/me/devices', { method: 'POST', body: { token, platform: nativePlatform(), name: deviceName() } })
    localStorage.setItem(DEVICE_KEY, d.id)
    dispatchEvent(new Event(DEVICE_CHANGED))
    return true
  } catch { return false /* tries again next time the app opens */ }
}

/** "Samsung SM-S918B" rather than "Linux": the model is what tells two phones apart in Configuração */
function deviceName() {
  const ua = navigator.userAgent
  const android = ua.match(/Android [\d.]+; (?:[a-z]{2}[-_][A-Z]{2}; )?([^;)]+?)(?: Build\/|\))/)?.[1]?.trim()
  if (android && android !== 'K') return android.slice(0, 80)
  if (/iPhone/.test(ua)) return 'iPhone'
  if (/iPad/.test(ua)) return 'iPad'
  return nativePlatform() === 'ios' ? 'iPhone' : 'Android'
}

/**
 * The phone's FCM token. Throws `unavailable` when the installed app has no Firebase inside (a build made without
 * google-services.json): asking again changes nothing there, only a newer app does.
 */
async function fcmToken(FM: FirebaseMessagingPlugin) {
  try { return (await FM.getToken()).token }
  catch (e) { throw Object.assign(new Error(String((e as Error)?.message ?? e)), { unavailable: true }) }
}

/** Where this phone stands: on, never asked, refused, the app can't receive at all, or the server didn't answer */
export type DeviceState = 'on' | 'prompt' | 'denied' | 'unavailable' | 'offline'

/**
 * Configuração opening: if the phone already allows notifications, this phone is (re)registered with the person
 * signed in now. Signing out removes the phone; signing back in on a phone that already allowed asks nothing, so
 * without this the screen said "not on" although the phone had it on. 'prompt' = never asked, 'denied' = refused.
 */
export async function syncThisDevice(): Promise<DeviceState> {
  if (!isNativeApp()) return 'denied'
  try {
    const { it: FM } = await messaging()
    const perm = await FM.checkPermissions()
    if (perm.receive !== 'granted') return perm.receive === 'denied' ? 'denied' : 'prompt'
    return (await saveToken(await fcmToken(FM))) ? 'on' : 'offline'
  } catch (e) { return (e as { unavailable?: boolean }).unavailable ? 'unavailable' : 'prompt' }
}

/** From Settings: asks again, then registers. Every way it can go wrong comes back as a state the screen explains. */
export async function enableNotifications(): Promise<DeviceState> {
  try {
    const { it: FM } = await messaging()
    let perm = await FM.checkPermissions()
    if (perm.receive !== 'granted') perm = await FM.requestPermissions()
    if (perm.receive !== 'granted') return 'denied'
    return (await saveToken(await fcmToken(FM))) ? 'on' : 'offline'
  } catch (e) { return (e as { unavailable?: boolean }).unavailable ? 'unavailable' : 'offline' }
}

/** On sign-out the phone stops receiving this person's sales */
export async function forgetThisDevice() {
  if (!isNativeApp() && !isDesktopApp()) return
  const id = currentDeviceId()
  if (id) await api(`/v1/me/devices/${id}`, { method: 'DELETE' }).catch(() => null)
  if (!isNativeApp()) { try { localStorage.removeItem(DEVICE_KEY) } catch { /* ignore */ } return }
  // the token goes too, even without the row's id here: a token that no longer exists is never sent to again
  // (never holding the sign-out for long if the phone doesn't answer)
  const { it: FM } = await messaging()
  await Promise.race([FM.deleteToken().catch(() => null), new Promise((r) => setTimeout(r, 3000))])
  try { localStorage.removeItem(DEVICE_KEY) } catch { /* ignore */ }
  dispatchEvent(new Event(DEVICE_CHANGED))
}

/** The top of the page: in the apps the page scrolls inside <body> (app.css), in a browser the window does */
export function scrollPageTop() {
  window.scrollTo({ top: 0 })
  if (document.body.scrollTop) document.body.scrollTo({ top: 0 })
}

/* ── the app shell: links out, sign-in through the browser, splash and status bar ── */

/** True inside the app even before the native bridge answers: the app adds this to its user agent */
export const inAppShell = () => isNativeApp() || isDesktopApp() || (typeof navigator !== 'undefined' && /\b(?:Sarah|SuyPay)App\b/.test(navigator.userAgent))

/**
 * The computer app (desktop/, Electron, Windows and Linux) hands the panel this bridge (desktop/preload.cjs). Only
 * these calls cross over: the panel never reaches Node or the file system.
 */
export type DesktopBridge = {
  platform: 'windows' | 'linux' | 'mac'
  version: string
  openExternal(url: string): void
  /** Starts the one-time local listener the browser comes back to after GitHub (server/routes/auth.ts) */
  authPort(): Promise<number>
  onAuthReturn(fn: (url: string) => void): void
  /** What the Discord status says: the screen only, never a name or an amount. null clears it. */
  setPresence(p: { section: string } | null): void
  focus(): void
  /** Builds from 2026-10-21 on (older ones lack them): this computer's secret and name for the server, a system notification, and the click on one */
  device?(): Promise<{ token: string; name: string }>
  notify?(n: { title: string; body: string; tag?: string; data?: PushTap; silent?: boolean }): void
  onNotificationClick?(fn: (data: PushTap) => void): void
}
const desktop = () => (typeof window !== 'undefined' ? (window as unknown as { suypayDesktop?: DesktopBridge }).suypayDesktop : undefined)
export const isDesktopApp = () => !!desktop()
/** Phone or computer app: the sign-in happens in the browser and comes back */
export const isAppShell = () => isNativeApp() || isDesktopApp()

type BrowserPlugin = { open(o: { url: string; toolbarColor?: string; presentationStyle?: 'fullscreen' | 'popover' }): Promise<void>; close(): Promise<void> }
const browser = () => plugin<BrowserPlugin>('Browser')

/**
 * Anything that isn't the panel (docs, the site, a payment page, GitHub) opens in a browser tab over the app
 * (Chrome on Android, Safari on iPhone), never inside the app. An app build without the Browser plugin falls back
 * to leaving: Capacitor hands addresses outside allowNavigation to the system browser.
 */
export async function openExternal(url: string) {
  const d = desktop()
  if (d) return d.openExternal(url)
  const C = (window as unknown as { Capacitor?: { isPluginAvailable?: (n: string) => boolean } }).Capacitor
  try {
    if (C?.isPluginAvailable && !C.isPluginAvailable('Browser')) throw new Error('no Browser plugin')
    await (await browser()).it.open({ url, toolbarColor: document.documentElement.dataset.theme === 'light' ? '#fbf8f9' : '#0c0b0d', presentationStyle: 'popover' })
  } catch { location.href = url }
}

const VERIFIER_KEY = 'suypay:auth-verifier'
const DONE_KEY = 'suypay:auth-done'
const b64url = (bytes: ArrayBuffer | Uint8Array) => btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')

/**
 * "Continuar com GitHub" in the app: a secret stays here, the browser tab gets only its SHA-256, and the server
 * sends the tab back to com.suypay.app://auth with a code that is worthless without the secret (routes/auth.ts).
 */
export async function signInWithBrowser(apiBase: string, redirect: string) {
  const verifier = b64url(crypto.getRandomValues(new Uint8Array(32)))
  const challenge = b64url(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier)))
  try { localStorage.setItem(VERIFIER_KEY, verifier) } catch { /* private storage off: the exchange will ask to try again */ }
  const d = desktop()
  const port = d ? String(await d.authPort()) : null
  await openExternal(`${apiBase}/auth/github?${new URLSearchParams({ redirect, app: challenge, ...(port ? { port } : {}) })}`)
}

const LOGIN_ERRORS = new Set(['access_denied', 'invalid_state', 'signup_on_site', 'app_handoff'])

/** Back from the browser tab: close it, trade the code for the session, open the screen that was asked for */
async function finishSignIn(url: string, apiBase: string) {
  let u: URL
  try { u = new URL(url) } catch { return }
  if (!url.startsWith('com.suypay.app://auth')) return
  // Android keeps answering the launch link for the whole life of the app: each link is handled once
  try { if (localStorage.getItem(DONE_KEY) === url) return; localStorage.setItem(DONE_KEY, url) } catch { return }
  if (isNativeApp()) await (await browser()).it.close().catch(() => null)
  const code = u.searchParams.get('code'), error = u.searchParams.get('error')
  let verifier: string | null = null
  try { verifier = localStorage.getItem(VERIFIER_KEY); localStorage.removeItem(VERIFIER_KEY) } catch { /* ignore */ }
  const fail = (e: string) => location.replace(`/login?error=${encodeURIComponent(LOGIN_ERRORS.has(e) ? e : 'app_signin')}`)
  if (error) return fail(error)
  // no secret here: the sign-in started on another phone, or the app was reinstalled in between
  if (!code || !verifier) return fail('app_handoff')
  try {
    const r = await fetch(`${apiBase}/auth/app/exchange`, { method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ code, verifier }) })
    const j = await r.json().catch(() => null) as { redirect?: string } | null
    if (!r.ok || !j?.redirect) return fail('app_handoff')
    // only a path of the panel, never another site
    location.replace(/^\/(?![\/\\])/.test(j.redirect) ? j.redirect : '/')
  } catch { fail('app_signin') }
}

/**
 * Inside the apps the panel wears the phone's (or computer's) theme and follows it when it changes: there is no
 * theme button there (app.css hides it). The site and the panel in a browser keep the remembered choice.
 */
function followSystemTheme(onChange?: () => void) {
  const mq = matchMedia('(prefers-color-scheme: dark)')
  const apply = () => { document.documentElement.dataset.theme = mq.matches ? 'dark' : 'light'; onChange?.() }
  apply()
  mq.addEventListener('change', apply)
}

/** Every link out of the panel (docs, site, payment page) or meant for a new tab goes to the browser */
function sendLinksOut(skip: (a: HTMLAnchorElement) => boolean) {
  document.addEventListener('click', (e) => {
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey) return
    const a = (e.target as Element | null)?.closest?.('a[href]') as HTMLAnchorElement | null
    if (!a || a.hasAttribute('download') || skip(a)) return
    const url = new URL(a.href, location.href)
    if (!/^https?:$/.test(url.protocol)) return
    if (url.origin === location.origin && a.target !== '_blank') return
    e.preventDefault()
    void openExternal(url.href)
  }, true)
  window.open = ((url?: string | URL) => { if (url) void openExternal(new URL(String(url), location.href).href); return null }) as typeof window.open
}

/**
 * Started once in main.tsx, inside the app only: links leaving the panel go to the browser, the sign-in comes back
 * from it, the splash leaves when the first real screen is drawn, and the status bar follows the theme.
 */
export async function startAppShell(apiBase: string) {
  if (!isNativeApp()) return
  const { registerPlugin } = await import('@capacitor/core')
  const { App } = await import('@capacitor/app')

  // a link with its own app handling (the GitHub sign-in in Login.tsx) is left to it: opening it here too would race
  // two browser tabs, one of them without the sign-in challenge
  sendLinksOut((a) => a.hasAttribute('data-app-self'))

  App.addListener('appUrlOpen', ({ url }) => void finishSignIn(url, apiBase))
  // the app was closed while the browser tab was open: it starts again from the link
  const launch = await App.getLaunchUrl().catch(() => null)
  if (launch?.url) void finishSignIn(launch.url, apiBase)

  // the splash stays until the panel shows something other than the loading mark (or 6 s, capacitor.config.ts)
  const Splash = registerPlugin<{ hide(o?: { fadeOutDuration?: number }): Promise<void> }>('SplashScreen')
  const root = document.getElementById('root')
  const ready = () => !!root?.firstElementChild && !root.querySelector(':scope > .boot')
  const hide = () => void Splash.hide({ fadeOutDuration: 200 }).catch(() => null)
  if (ready()) hide()
  else if (root) { const mo = new MutationObserver(() => { if (ready()) { mo.disconnect(); hide() } }); mo.observe(root, { childList: true }) }

  // the panel is drawn under the status bar (edge to edge, app.css pads it): only the icons change, light on the dark
  // theme and dark on the light one. SystemBars comes with @capacitor/core.
  const { SystemBars, SystemBarsStyle } = await import('@capacitor/core')
  followSystemTheme(() => void SystemBars.setStyle({ style: document.documentElement.dataset.theme === 'light' ? SystemBarsStyle.Light : SystemBarsStyle.Dark }).catch(() => null))

  // a long press on a link or button is a press, not "copy link" or a text selection
  document.addEventListener('contextmenu', (e) => {
    const t = e.target as Element | null
    if (t?.closest?.('a, button, [role=button], .btn') && !t.closest('input, textarea, [contenteditable]')) e.preventDefault()
  })
}

/** A newer build of the app than the one installed (only Android: iPhone updates come from the App Store) */
export type AppUpdate = { version: string; code: number; url: string; notes?: string }

/**
 * Asks the API which build is the newest (CI publishes it, .github/workflows/mobile.yml) and compares it with the
 * installed one. The panel itself is always current; this is only about the app around it.
 */
export async function checkAppUpdate(apiBase: string): Promise<AppUpdate | null> {
  if (nativePlatform() !== 'android') return null
  try {
    const { App } = await import('@capacitor/app')
    const [info, r] = await Promise.all([App.getInfo(), fetch(`${apiBase}/public/app/android`, { cache: 'no-store' })])
    if (!r.ok) return null
    const latest = await r.json() as AppUpdate
    return latest?.url && Number(latest.code) > Number(info.build) ? latest : null
  } catch { return null }
}

type AppUpdaterPlugin = { status(): Promise<{ canInstall: boolean; silent: boolean }>; allow(): Promise<void>; install(o: { url: string }): Promise<void> }
/**
 * Builds from 2026-10-21 on install their own updates (AppUpdater in mobile/scripts/native.mjs). null: an older
 * build, where the APK opens in the browser. silent: Android installs without asking (only do it in the background:
 * installing closes the app).
 */
export async function appUpdaterStatus() {
  const C = (window as unknown as { Capacitor?: { isPluginAvailable?: (n: string) => boolean } }).Capacitor
  if (nativePlatform() !== 'android' || !C?.isPluginAvailable?.('AppUpdater')) return null
  try { return await (await plugin<AppUpdaterPlugin>('AppUpdater')).it.status() } catch { return null }
}
export const allowAppUpdates = async () => (await plugin<AppUpdaterPlugin>('AppUpdater')).it.allow()
export const installAppUpdate = async (url: string) => (await plugin<AppUpdaterPlugin>('AppUpdater')).it.install({ url })

/** Screens by the word in their address, for the Discord status of the computer app */
const SECTION_NAMES: Record<string, string> = {
  '': 'Início', payments: 'Pagamentos', subscriptions: 'Assinaturas', disputes: 'Contestações', payouts: 'Saques',
  subaccounts: 'Subcontas', customers: 'Clientes', connections: 'Contas conectadas', rules: 'Regras',
  reconciliation: 'Conferência', protection: 'Proteção', developers: 'Desenvolvedores', webhooks: 'Webhooks',
  integrations: 'Integrações', events: 'Eventos', settings: 'Configuração',
}

/**
 * Started once in main.tsx, inside the computer app only: links out go to the browser, the sign-in comes back from
 * it (a local port, see signInWithBrowser), the theme follows the system, and Discord shows which screen is open.
 */
export function startDesktopShell(apiBase: string) {
  const d = desktop()
  if (!d) return
  followSystemTheme()
  sendLinksOut((a) => a.hasAttribute('data-app-self'))
  d.onAuthReturn((url) => void finishSignIn(url, apiBase))
  let last = ''
  const tell = () => {
    const [section = ''] = panelSection(location.pathname)
    const inPanel = !/^\/(login|convite)\b/.test(location.pathname)
    const name = inPanel ? SECTION_NAMES[section] ?? 'Painel' : ''
    if (name === last) return
    last = name
    d.setPresence(name ? { section: name } : null)
  }
  for (const k of ['pushState', 'replaceState'] as const) {
    const orig = history[k].bind(history)
    history[k] = ((...a: Parameters<History['pushState']>) => { orig(...a); queueMicrotask(tell) }) as History['pushState']
  }
  addEventListener('popstate', tell)
  tell()
}

/*
 * ── notifications on the computer (Windows, Linux) ──
 * No FCM there: the computer registers as a device like a phone (same choices in Configuração) and keeps its own
 * stream open (server/routes/devices.ts). What arrives with the window in front is a toast; otherwise the system
 * shows it, and a click opens its screen. "Parar" on this computer is remembered here, so it doesn't come back alone.
 */
const DESKTOP_OFF = 'suypay:desktop-notify-off'
const LAST_KEY = 'suypay:desktop-notice'
export const desktopNotificationsOff = () => { try { return localStorage.getItem(DESKTOP_OFF) === '1' } catch { return false } }

/** Registers this computer (again). `force` = the person asked for it in Configuração. */
export async function registerThisComputer(force = false): Promise<DeviceState> {
  const d = desktop()
  if (!d) return 'denied'
  if (!force && desktopNotificationsOff()) return 'prompt'
  try { if (force) localStorage.removeItem(DESKTOP_OFF) } catch { /* ignore */ }
  // an older build has no identity of its own: one kept here does the same job
  let me = await d.device?.().catch(() => null)
  if (!me) {
    let token: string | null = null
    try { token = localStorage.getItem('suypay:desktop-token'); if (!token) { token = b64url(crypto.getRandomValues(new Uint8Array(32))); localStorage.setItem('suypay:desktop-token', token) } } catch { return 'unavailable' }
    me = { token, name: d.platform === 'windows' ? 'Windows' : d.platform === 'mac' ? 'Mac' : 'Linux' }
  }
  try {
    const r = await api<{ id: string }>('/v1/me/devices', { method: 'POST', body: { token: me.token, platform: 'desktop', name: me.name } })
    localStorage.setItem(DEVICE_KEY, r.id)
    dispatchEvent(new Event(DEVICE_CHANGED))
    return 'on'
  } catch { return 'offline' }
}

/** "Parar" on this very computer */
export function stopThisComputer() {
  try { localStorage.setItem(DESKTOP_OFF, '1'); localStorage.removeItem(DEVICE_KEY) } catch { /* ignore */ }
  dispatchEvent(new Event(DEVICE_CHANGED))
}

type DeviceNotice = { id: number; title: string; body: string; url: string; tone: string; org: string; mode: string; kind: string; tag?: string }

export function startDesktopNotifications(apiBase: string, { onTap, onForeground }: { onTap: (t: PushTap) => void; onForeground: (title: string, body: string, data: PushTap) => void }) {
  const d = desktop()
  if (!d || typeof EventSource === 'undefined') return () => {}
  d.onNotificationClick?.((t) => onTap(t))
  let es: EventSource | null = null
  let retry: ReturnType<typeof setTimeout> | undefined
  let stopped = false
  const show = (n: DeviceNotice) => {
    // Device notices carry the payment/subscription ID in the server-generated mode:id tag.
    const prefix = `${n.mode}:`
    const id = n.tag?.startsWith(prefix) ? n.tag.slice(prefix.length) : undefined
    const data: PushTap = { url: n.url, org: n.org || undefined, mode: n.mode || undefined, kind: n.kind, id }
    if (document.hasFocus() && document.visibilityState === 'visible') return onForeground(n.title, n.body, data)
    // a sale rings with the Sarah sound instead of the system's (builds before it ignore `silent` and ring both)
    const sale = isSale(n.kind)
    if (sale) playSaleSound()
    if (d.notify) return d.notify({ title: n.title, body: n.body, tag: n.tag, data, silent: sale })
    // an older build: the browser's notification, which Electron shows the same way
    if (typeof Notification === 'undefined') return
    const x = new Notification(n.title, { body: n.body, icon: '/app-icon-192.png', tag: n.tag, silent: sale })
    x.onclick = () => { d.focus(); onTap(data) }
  }
  const open = () => {
    es?.close(); es = null
    clearTimeout(retry)
    const id = currentDeviceId()
    if (stopped || !id) return
    let last = '0'
    try { last = localStorage.getItem(`${LAST_KEY}:${id}`) ?? '0' } catch { /* ignore */ }
    const src = new EventSource(`${apiBase}/v1/me/devices/${encodeURIComponent(id)}/stream?last=${encodeURIComponent(last)}`, { withCredentials: true })
    es = src
    src.addEventListener('notice', (e) => {
      try {
        const n = JSON.parse((e as MessageEvent).data) as DeviceNotice
        try { localStorage.setItem(`${LAST_KEY}:${id}`, String(n.id)) } catch { /* ignore */ }
        show(n)
      } catch { /* ignore malformed */ }
    })
    // EventSource retries a dropped connection by itself; a refused one (removed in Configuração, signed out) closes
    // for good: one more try in a minute, registering again unless this computer was stopped
    src.onerror = () => {
      if (src.readyState !== EventSource.CLOSED || stopped) return
      retry = setTimeout(() => void registerThisComputer().then((st) => { if (st === 'on') open() }), 60_000)
    }
  }
  const changed = () => open()
  addEventListener(DEVICE_CHANGED, changed)
  void registerThisComputer().then(open)
  return () => { stopped = true; es?.close(); clearTimeout(retry); removeEventListener(DEVICE_CHANGED, changed) }
}

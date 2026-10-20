import { api } from './api'

/*
 * The SuyPay phone app (mobile/, Capacitor) opens this same panel. Here is the little the panel does differently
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
  addListener(e: 'tokenReceived', fn: (x: { token: string }) => void): Promise<Listener>
  addListener(e: 'notificationReceived', fn: (x: { notification: FcmNotification }) => void): Promise<Listener>
  addListener(e: 'notificationActionPerformed', fn: (x: { notification: FcmNotification }) => void): Promise<Listener>
}
const messaging = async () => (await import('@capacitor/core')).registerPlugin<FirebaseMessagingPlugin>('FirebaseMessaging')

const DEVICE_KEY = 'suypay:device'
export const currentDeviceId = () => { try { return localStorage.getItem(DEVICE_KEY) } catch { return null } }

export type PushTap = { url?: string; org?: string; mode?: string }

/**
 * Asks for permission (once: if the person said no, only the button in Settings asks again) and registers this
 * phone. `onTap` gets where a tapped notification leads.
 */
export async function startNativeApp({ onTap, onForeground, ask }: { onTap: (t: PushTap) => void; onForeground: (title: string, body: string) => void; ask: boolean }) {
  if (!isNativeApp()) return () => {}
  const [FM, { App }] = await Promise.all([messaging(), import('@capacitor/app')])
  const subs = await Promise.all([
    FM.addListener('tokenReceived', ({ token }) => void saveToken(token)),
    FM.addListener('notificationActionPerformed', ({ notification }) => onTap((notification.data ?? {}) as PushTap)),
    FM.addListener('notificationReceived', ({ notification }) => onForeground(notification.title ?? '', notification.body ?? '')),
    App.addListener('backButton', ({ canGoBack }) => { if (canGoBack) history.back(); else void App.minimizeApp() }),
  ])
  // Android 8+: the channel the server sends to ("sales"), with sound and heads-up
  if (nativePlatform() === 'android') await FM.createChannel({ id: 'sales', name: 'Vendas', description: 'Vendas aprovadas, contestações e saques', importance: 5, visibility: 1, sound: 'default', vibration: true, lights: true, lightColor: '#D8135C' }).catch(() => null)
  let perm = await FM.checkPermissions()
  if (perm.receive.startsWith('prompt') && ask) perm = await FM.requestPermissions()
  if (perm.receive === 'granted') await saveToken((await FM.getToken()).token)
  return () => subs.forEach((s) => void s.remove())
}

async function saveToken(token: string) {
  if (!token) return
  try {
    const d = await api<{ id: string }>('/v1/me/devices', { method: 'POST', body: { token, platform: nativePlatform(), name: navigator.userAgent.match(/\(([^;)]+);?/)?.[1]?.slice(0, 80) } })
    localStorage.setItem(DEVICE_KEY, d.id)
  } catch { /* tries again next time the app opens */ }
}

/** From Settings: ask again (the system settings when it was denied for good) */
export async function enableNotifications(): Promise<'granted' | 'denied'> {
  const FM = await messaging()
  const perm = await FM.requestPermissions()
  if (perm.receive === 'granted') { await saveToken((await FM.getToken()).token); return 'granted' }
  return 'denied'
}

/** On sign-out the phone stops receiving this person's sales */
export async function forgetThisDevice() {
  const id = currentDeviceId()
  if (!id) return
  await api(`/v1/me/devices/${id}`, { method: 'DELETE' }).catch(() => null)
  await (await messaging()).deleteToken().catch(() => null)
  try { localStorage.removeItem(DEVICE_KEY) } catch { /* ignore */ }
}

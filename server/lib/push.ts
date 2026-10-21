import { createSign } from 'node:crypto'
import { env } from '../env.js'
import { redis } from './redis.js'

/*
 * Firebase Cloud Messaging, HTTP v1, without the SDK: a service-account JWT traded for an access token (cached), then
 * one POST per device. Android gets it straight from FCM; iOS through the APNs key the project has in Firebase.
 */

const b64url = (v: Buffer | string) => Buffer.from(v).toString('base64url')

async function accessToken() {
  const fcm = env.FCM!
  const cacheKey = `fcm:token:${fcm.clientEmail}`
  const cached = await redis().get(cacheKey)
  if (cached) return cached
  const now = Math.floor(Date.now() / 1000)
  const head = b64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }))
  const claims = b64url(JSON.stringify({
    iss: fcm.clientEmail, scope: 'https://www.googleapis.com/auth/firebase.messaging',
    aud: 'https://oauth2.googleapis.com/token', iat: now, exp: now + 3600,
  }))
  const signature = createSign('RSA-SHA256').update(`${head}.${claims}`).sign(fcm.privateKey).toString('base64url')
  const r = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: `${head}.${claims}.${signature}` }),
    signal: AbortSignal.timeout(5000),
  })
  const j = await r.json().catch(() => null) as { access_token?: string; expires_in?: number; error_description?: string } | null
  if (!r.ok || !j?.access_token) throw new Error(`FCM auth: ${j?.error_description ?? r.status}`)
  await redis().set(cacheKey, j.access_token, 'EX', Math.max(60, (j.expires_in ?? 3600) - 300))
  return j.access_token
}

/**
 * Android notification channels, created by the app (lib/native.ts): sales ring like a sale, alerts are what needs
 * an answer (contestação, saque com erro), activity is the rest, updates is a new build of the app, tests is anything
 * from the test mode (never in the channel of real sales, so a test never sounds like money). Someone can silence one
 * in the phone's settings.
 */
export type PushChannel = 'sales' | 'alerts' | 'activity' | 'updates' | 'tests'

/**
 * Sales ring with the SuyPay sale sound: a sound only goes with a channel made with it, so on the phone it is the
 * "vendas" channel the app makes itself (mobile/scripts/native.mjs). Builds older than it don't have that channel,
 * and FCM then uses their default one ("sales"), with the phone's sound.
 */
const ANDROID_CHANNEL: Partial<Record<PushChannel, string>> = { sales: 'vendas' }
const ANDROID_SOUND: Partial<Record<PushChannel, string>> = { sales: 'suypay_venda' }

export type PushMessage = {
  title: string
  body: string
  channel?: PushChannel
  /** Strings only (FCM data): where tapping the notification leads, which company */
  data?: Record<string, string>
  /** Notifications of the same thing replace each other on the phone instead of piling up */
  tag?: string
}

export type PushResult = 'sent' | 'gone' | 'failed'

/** One device. "gone" = the token no longer exists (app removed, logged out): the caller deletes it. */
export async function sendPush(token: string, m: PushMessage): Promise<PushResult> {
  const fcm = env.FCM
  if (!fcm) return 'failed'
  const channel = m.channel ?? 'sales'
  const r = await fetch(`https://fcm.googleapis.com/v1/projects/${fcm.projectId}/messages:send`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${await accessToken()}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      message: {
        token,
        notification: { title: m.title, body: m.body },
        data: m.data ?? {},
        android: { priority: 'high', notification: { channel_id: ANDROID_CHANNEL[channel] ?? channel, sound: ANDROID_SOUND[channel] ?? 'default', tag: m.tag, color: '#D8135C', icon: 'ic_stat_suypay' } },
        apns: { headers: { 'apns-priority': '10', ...(m.tag ? { 'apns-collapse-id': m.tag.slice(0, 64) } : {}) }, payload: { aps: { sound: 'default', 'thread-id': channel } } },
      },
    }),
    signal: AbortSignal.timeout(5000),
  }).catch(() => null)
  if (!r) return 'failed'
  if (r.ok) return 'sent'
  const j = await r.json().catch(() => null) as { error?: { status?: string; details?: { errorCode?: string }[] } } | null
  const code = j?.error?.details?.find((d) => d.errorCode)?.errorCode ?? j?.error?.status
  // only a token FCM says is dead goes away; a bad message is our bug, never a reason to drop someone's phone
  return r.status === 404 || code === 'UNREGISTERED' ? 'gone' : 'failed'
}

import { rootHost, singleHost } from './format'

export class ApiError extends Error {
  constructor(public status: number, public type: string, message: string, public param?: string) {
    super(message)
  }
}

/**
 * Where the browser calls the API: api.<domain> (routes without /api), from the site, the panel and the payment page.
 * localhost and *.vercel.app previews have no api. host and keep /api on the same origin. VITE_API_URL overrides.
 * The OAuth consent host keeps its own /api on purpose: its session cookie never leaves that host.
 */
export const API = (() => {
  const env = import.meta.env.VITE_API_URL as string | undefined
  if (env) return env.replace(/\/$/, '')
  if (location.hostname.startsWith('oauth.') || singleHost()) return '/api'
  return `${location.protocol}//api.${rootHost()}`
})()

let org: string | null = localStorage.getItem('suypay-org')
let mode: 'test' | 'live' = (localStorage.getItem('suypay-mode') as 'test' | 'live') ?? 'test'

export const session = {
  get org() { return org },
  set org(v) { org = v; v ? localStorage.setItem('suypay-org', v) : localStorage.removeItem('suypay-org') },
  get mode() { return mode },
  set mode(v) { mode = v; localStorage.setItem('suypay-mode', v) },
}

/** Fired after any change made through the API, so every open screen refetches (see useApi) */
export const CHANGED = 'suypay:changed'

/** True while the live stream (lib/live.ts) is open: useApi then polls much less, since changes arrive by themselves. */
export const live = { connected: false, scope: null as string | null }

/** `body` is sent as JSON, except a Blob (a file), which goes as it is with its own type */
export async function api<T = any>(path: string, init: { method?: string; body?: unknown; headers?: Record<string, string> } = {}): Promise<T> {
  const raw = init.body instanceof Blob ? init.body : null
  const res = await fetch(`${API}${path}`, {
    method: init.method ?? (init.body ? 'POST' : 'GET'),
    credentials: 'include',
    headers: {
      ...(init.body ? { 'Content-Type': raw ? raw.type : 'application/json' } : {}),
      ...(org ? { 'Sarah-Org': org, 'SuyPay-Org': org } : {}),
      'Sarah-Mode': mode,
      'SuyPay-Mode': mode,
      ...init.headers,
    },
    body: raw ?? (init.body ? JSON.stringify(init.body) : undefined),
  })
  const json = await res.json().catch(() => null)
  if (!res.ok) throw new ApiError(res.status, json?.error?.type ?? 'api_error', json?.error?.message ?? `HTTP ${res.status}`, json?.error?.param)
  if ((init.method ?? (init.body ? 'POST' : 'GET')) !== 'GET') setTimeout(() => dispatchEvent(new Event(CHANGED)))
  return json as T
}

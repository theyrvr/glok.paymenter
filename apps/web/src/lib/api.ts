export class ApiError extends Error {
  constructor(public status: number, public type: string, message: string, public param?: string) {
    super(message)
  }
}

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
export const live = { connected: false }

export async function api<T = any>(path: string, init: { method?: string; body?: unknown; headers?: Record<string, string> } = {}): Promise<T> {
  const res = await fetch(`/api${path}`, {
    method: init.method ?? (init.body ? 'POST' : 'GET'),
    credentials: 'same-origin',
    headers: {
      ...(init.body ? { 'Content-Type': 'application/json' } : {}),
      ...(org ? { 'SuyPay-Org': org } : {}),
      'SuyPay-Mode': mode,
      ...init.headers,
    },
    body: init.body ? JSON.stringify(init.body) : undefined,
  })
  const json = await res.json().catch(() => null)
  if (!res.ok) throw new ApiError(res.status, json?.error?.type ?? 'api_error', json?.error?.message ?? `HTTP ${res.status}`, json?.error?.param)
  if ((init.method ?? (init.body ? 'POST' : 'GET')) !== 'GET') setTimeout(() => dispatchEvent(new Event(CHANGED)))
  return json as T
}

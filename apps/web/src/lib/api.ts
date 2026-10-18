export class ApiError extends Error {
  constructor(public status: number, public type: string, message: string, public param?: string) {
    super(message)
  }
}

let org: string | null = localStorage.getItem('glok-org')
let mode: 'test' | 'live' = (localStorage.getItem('glok-mode') as 'test' | 'live') ?? 'test'

export const session = {
  get org() { return org },
  set org(v) { org = v; v ? localStorage.setItem('glok-org', v) : localStorage.removeItem('glok-org') },
  get mode() { return mode },
  set mode(v) { mode = v; localStorage.setItem('glok-mode', v) },
}

export async function api<T = any>(path: string, init: { method?: string; body?: unknown; headers?: Record<string, string> } = {}): Promise<T> {
  const res = await fetch(`/api${path}`, {
    method: init.method ?? (init.body ? 'POST' : 'GET'),
    credentials: 'same-origin',
    headers: {
      ...(init.body ? { 'Content-Type': 'application/json' } : {}),
      ...(org ? { 'Glok-Org': org } : {}),
      'Glok-Mode': mode,
      ...init.headers,
    },
    body: init.body ? JSON.stringify(init.body) : undefined,
  })
  const json = await res.json().catch(() => null)
  if (!res.ok) throw new ApiError(res.status, json?.error?.type ?? 'api_error', json?.error?.message ?? `HTTP ${res.status}`, json?.error?.param)
  return json as T
}

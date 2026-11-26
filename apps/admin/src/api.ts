export class AdminApiError extends Error {
  constructor(public status: number, public type: string, message: string, public param?: string) {
    super(message)
  }
}

let csrf: string | null = null
export const setAdminCsrf = (value: string | null) => { csrf = value }

type Init = { method?: string; body?: unknown; headers?: Record<string, string> }

export async function adminApi<T = any>(path: string, init: Init = {}): Promise<T> {
  const method = init.method ?? (init.body === undefined ? 'GET' : 'POST')
  const changing = !['GET', 'HEAD'].includes(method)
  const res = await fetch(`/api/admin${path}`, {
    method,
    credentials: 'include',
    headers: {
      ...(init.body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      ...(changing && csrf ? { 'x-suy-admin-csrf': csrf } : {}),
      ...init.headers,
    },
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
  })
  const contentType = res.headers.get('content-type') ?? ''
  const json = contentType.includes('application/json') ? await res.json().catch(() => null) : null
  if (!res.ok) throw new AdminApiError(res.status, json?.error?.type ?? 'api_error', json?.error?.message ?? `HTTP ${res.status}`, json?.error?.param)
  return json as T
}

export async function adminDownload(path: string, body: unknown, filename: string) {
  const res = await fetch(`/api/admin${path}`, {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json', ...(csrf ? { 'x-suy-admin-csrf': csrf } : {}) },
    body: JSON.stringify(body),
  })
  if (!res.ok) {
    const json = await res.json().catch(() => null)
    throw new AdminApiError(res.status, json?.error?.type ?? 'api_error', json?.error?.message ?? `HTTP ${res.status}`)
  }
  const url = URL.createObjectURL(await res.blob())
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  document.body.append(link)
  link.click()
  link.remove()
  URL.revokeObjectURL(url)
}

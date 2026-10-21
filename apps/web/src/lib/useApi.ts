import { useCallback, useEffect, useRef, useState } from 'react'
import { api, CHANGED, live as stream, session } from "./api"
import { useSession } from "./session"

/**
 * The last answer of each address (per company and mode), kept while the panel is open: going back to a screen
 * draws what it showed a moment ago and refreshes it quietly, instead of skeletons and a wait every time. On a
 * phone, where each request takes longer, that wait was most of what felt slow. Cleared by the page reload of
 * signing out.
 */
const cache = new Map<string, unknown>()
const remember = (key: string, v: unknown) => {
  cache.delete(key)
  cache.set(key, v)
  if (cache.size > 150) cache.delete(cache.keys().next().value!)
}

/**
 * Tiny fetch hook; refetches when org/mode change (key includes them).
 * Data stays fresh without F5: it reloads quietly after any change made in the panel (CHANGED),
 * when the tab comes back into view, when the live stream reports an event (lib/live.ts), and every `every` ms
 * while the tab is visible (0 turns that off).
 */
export function useApi<T = any>(path: string | null, deps: unknown[] = [], { every = 30_000, live = true }: { every?: number; live?: boolean } = {}) {
  const { epoch } = useSession()
  const key = `${session.org}:${session.mode}:${path}`
  const [data, setState] = useState<T | null>(() => (path && cache.has(key) ? cache.get(key) as T : null))
  const [error, setError] = useState<Error | null>(null)
  const [loading, setLoading] = useState(!!path && !cache.has(key))
  const seq = useRef(0)
  const keyNow = useRef(key)
  keyNow.current = key
  /** a screen changing its rows by itself (after an action) changes what the next visit shows too */
  const setData = useCallback((v: T | null | ((prev: T | null) => T | null)) => setState((prev) => {
    const next = typeof v === 'function' ? (v as (p: T | null) => T | null)(prev) : v
    if (next != null) remember(keyNow.current, next)
    return next
  }), [])

  const load = useCallback(async (quiet = false) => {
    if (!path) return
    const n = ++seq.current
    if (!quiet) {
      // seen before: show it now and refresh behind it
      if (cache.has(key)) { setState(cache.get(key) as T); setLoading(false); quiet = true }
      else setLoading(true)
    }
    try {
      const d = await api<T>(path)
      remember(key, d)
      if (n === seq.current) { setState(d); setError(null) } // a slower, older request never overwrites a newer one
    } catch (e) {
      if (n === seq.current && !quiet) setError(e as Error)
    } finally {
      if (n === seq.current) setLoading(false)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, epoch, ...deps])

  useEffect(() => { load() }, [load])

  useEffect(() => {
    if (!path || !live) return
    const quiet = () => { if (document.visibilityState === 'visible') load(true) }
    addEventListener(CHANGED, quiet)
    document.addEventListener('visibilitychange', quiet)
    // with the live stream open, changes arrive by themselves: poll only every 4th tick, as a safety net
    let tick = 0
    const t = every ? setInterval(() => { if (!stream.connected || ++tick % 4 === 0) quiet() }, every) : undefined
    return () => { removeEventListener(CHANGED, quiet); document.removeEventListener('visibilitychange', quiet); clearInterval(t) }
  }, [load, path, live, every])

  return { data, error, loading, reload: () => load(), setData }
}

type ListAnswer = { data: any[]; has_more?: boolean; next_page?: number | null }

/**
 * A list that pages (`?page=`, server/lib/page.ts): the first page comes from useApi and "Mostrar mais" appends the
 * next ones. Once someone paged, the list stops refreshing by itself, or the pages they opened would vanish.
 */
export function usePagedApi<T extends ListAnswer = ListAnswer>(path: string | null, deps: unknown[] = [], opts: { every?: number } = {}) {
  const [paged, setPaged] = useState(false)
  useEffect(() => setPaged(false), [path])
  const res = useApi<T>(path, deps, { ...opts, live: !paged })
  const [busy, setBusy] = useState(false)
  const more = async () => {
    const cur = res.data
    if (!path || !cur?.has_more || !cur.next_page || busy) return
    setBusy(true)
    try {
      const next = await api<T>(`${path}${path.includes('?') ? '&' : '?'}page=${cur.next_page}`)
      const seen = new Set(cur.data.map((r: any) => r.id))
      res.setData({ ...next, data: [...cur.data, ...next.data.filter((r: any) => !seen.has(r.id))] })
      setPaged(true)
    } finally { setBusy(false) }
  }
  return { ...res, more, moreBusy: busy, hasMore: !!res.data?.has_more && !!res.data?.next_page, paged }
}

import { useCallback, useEffect, useRef, useState } from 'react'
import { api, CHANGED, live as stream, session } from "./api"
import { useSession } from "./session"

/**
 * Tiny fetch hook; refetches when org/mode change (key includes them).
 * Data stays fresh without F5: it reloads quietly after any change made in the panel (CHANGED),
 * when the tab comes back into view, when the live stream reports an event (lib/live.ts), and every `every` ms
 * while the tab is visible (0 turns that off).
 */
export function useApi<T = any>(path: string | null, deps: unknown[] = [], { every = 30_000, live = true }: { every?: number; live?: boolean } = {}) {
  const { epoch } = useSession()
  const [data, setData] = useState<T | null>(null)
  const [error, setError] = useState<Error | null>(null)
  const [loading, setLoading] = useState(!!path)
  const key = `${session.org}:${session.mode}:${path}`
  const seq = useRef(0)

  const load = useCallback(async (quiet = false) => {
    if (!path) return
    const n = ++seq.current
    if (!quiet) setLoading(true)
    try {
      const d = await api<T>(path)
      if (n === seq.current) { setData(d); setError(null) } // a slower, older request never overwrites a newer one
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

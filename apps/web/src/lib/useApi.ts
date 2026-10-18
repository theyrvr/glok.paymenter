import { useCallback, useEffect, useState } from 'react'
import { api, session } from "./api"
import { useSession } from "./session"

/** Tiny fetch hook; refetches when org/mode change (key includes them). */
export function useApi<T = any>(path: string | null, deps: unknown[] = []) {
  const { epoch } = useSession()
  const [data, setData] = useState<T | null>(null)
  const [error, setError] = useState<Error | null>(null)
  const [loading, setLoading] = useState(!!path)
  const key = `${session.org}:${session.mode}:${path}`

  const load = useCallback(async () => {
    if (!path) return
    setLoading(true)
    try {
      setData(await api<T>(path))
      setError(null)
    } catch (e) {
      setError(e as Error)
    } finally {
      setLoading(false)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, epoch, ...deps])

  useEffect(() => { load() }, [load])
  return { data, error, loading, reload: load, setData }
}

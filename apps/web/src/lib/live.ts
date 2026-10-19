import { useEffect, useRef, useState } from 'react'
import { API, CHANGED, live, session } from './api'
import { money } from './format'
import { useSession } from './session'
import { useToast } from '../ui'

/**
 * Listens to the org's events (server/services/live.ts) and refreshes every open screen the moment a payment,
 * refund, dispute or Pix Automático changes. The server closes the stream every few minutes and EventSource
 * reconnects by itself; if it can't connect at all, the regular polling in useApi keeps the data fresh.
 */
export function useLiveUpdates() {
  const s = useSession()
  const toast = useToast()
  useEffect(() => {
    if (!s.org || typeof EventSource === 'undefined') return
    const es = new EventSource(`${API}/v1/stream?org=${encodeURIComponent(s.org.id)}&mode=${session.mode}`, { withCredentials: true })
    let t: ReturnType<typeof setTimeout> | undefined
    es.addEventListener('ready', () => { live.connected = true })
    es.addEventListener('suypay', (e) => {
      // several events usually come together (created + succeeded): refetch once
      clearTimeout(t)
      t = setTimeout(() => dispatchEvent(new Event(CHANGED)), 250)
      try {
        const m = JSON.parse((e as MessageEvent).data)
        if (m.type === 'payment.succeeded') toast(`Pagamento recebido: ${money(m.amount)}${m.customer ? `, ${m.customer}` : ''}`)
        if (m.type === 'dispute.created') toast('Um cliente contestou um pagamento. Veja em Contestações.', 'bad')
      } catch { /* ignore */ }
    })
    es.onerror = () => { live.connected = false }
    return () => { es.close(); clearTimeout(t); live.connected = false }
  }, [s.org?.id, s.mode]) // eslint-disable-line react-hooks/exhaustive-deps
}

/**
 * Rows that just arrived or changed while the screen was open (a sale paid, a refund done), so the list can mark
 * them for a moment. The first load marks nothing: what was already there isn't news.
 */
export function useFreshRows<T>(rows: T[] | undefined | null, key: (r: T) => string, signature: (r: T) => string, scope = '', ms = 2400) {
  const seen = useRef<Map<string, string> | null>(null)
  const seenScope = useRef(scope)
  const [fresh, setFresh] = useState<Set<string>>(new Set())
  useEffect(() => {
    if (!rows) return
    // another filter or search is a different list, not news
    if (seenScope.current !== scope) { seenScope.current = scope; seen.current = null; return }
    const now = new Map(rows.map((r) => [key(r), signature(r)]))
    const before = seen.current
    seen.current = now
    if (!before) return
    const changed = [...now].filter(([k, sig]) => before.get(k) !== sig).map(([k]) => k)
    if (!changed.length) return
    setFresh((f) => new Set([...f, ...changed]))
    // not cleared on the next change: each mark lives its own time
    setTimeout(() => setFresh((f) => { const n = new Set(f); changed.forEach((k) => n.delete(k)); return n }), ms)
  }, [rows, scope]) // eslint-disable-line react-hooks/exhaustive-deps
  return fresh
}

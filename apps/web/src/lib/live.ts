import { useEffect } from 'react'
import { CHANGED, live, session } from './api'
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
    const es = new EventSource(`/api/v1/stream?org=${encodeURIComponent(s.org.id)}&mode=${session.mode}`, { withCredentials: true })
    let t: ReturnType<typeof setTimeout> | undefined
    es.addEventListener('ready', () => { live.connected = true })
    es.addEventListener('glok', (e) => {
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

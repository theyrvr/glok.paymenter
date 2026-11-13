import { createElement, useEffect, useRef, useState } from 'react'
import { API, CHANGED, live, session } from './api'
import { useSession } from './session'
import { useToast } from '../ui'
import { isDesktopApp } from './native'
import { acceptSaleNotice } from './sale-notice'
import { isSale, playSaleSound } from './sound'

/** What the server says about an event worth telling: the same words the phone gets (server/services/notify.ts) */
export type LiveNotice = { kind: string; title: string; body: string; url: string; tone: 'ok' | 'bad' | 'info' }

/** Title on top, the detail under it: the toast the panel shows for a notice, and for a push with the app open */
export const noticeToast = (title: string, body: string) =>
  createElement('span', null, createElement('b', null, title), body ? createElement('br') : null, body || null)

/**
 * Listens to the org's events (server/services/live.ts) and refreshes every open screen the moment a payment,
 * refund, dispute or Pix Automático changes. The server closes the stream every few minutes and EventSource
 * reconnects by itself; if it can't connect at all, the regular polling in useApi keeps the data fresh.
 * The stream is the company and mode on screen only (the server filters), so a test sale never toasts in Real.
 */
export function useLiveUpdates() {
  const s = useSession()
  const toast = useToast()
  useEffect(() => {
    if (!s.org || typeof EventSource === 'undefined') return
    const es = new EventSource(`${API}/v1/stream?org=${encodeURIComponent(s.org.id)}&mode=${session.mode}`, { withCredentials: true })
    let t: ReturnType<typeof setTimeout> | undefined
    es.addEventListener('ready', () => { live.connected = true; live.scope = `${s.org!.id}:${session.mode}` })
    es.addEventListener('suypay', (e) => {
      // several events usually come together (created + succeeded): refetch once
      clearTimeout(t)
      t = setTimeout(() => dispatchEvent(new Event(CHANGED)), 250)
      try {
        const m = JSON.parse((e as MessageEvent).data) as { id?: string | null; notice?: LiveNotice | null }
        if (!m.notice) return
        const n = m.notice
        // the computer app in the background: the system notification comes from its own stream (lib/native.ts,
        // with the choices made in Configuração); here only the toast, when someone is looking
        if (isDesktopApp() && !(document.hasFocus() && document.visibilityState === 'visible')) return
        if (isSale(n.kind) && !acceptSaleNotice('stream', { kind: n.kind, id: m.id, org: s.org!.id, mode: s.mode })) return
        toast(noticeToast(n.title, n.body), n.tone)
        if (isSale(n.kind)) playSaleSound()
      } catch { /* ignore */ }
    })
    es.onerror = () => { live.connected = false }
    return () => { es.close(); clearTimeout(t); live.connected = false; live.scope = null }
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

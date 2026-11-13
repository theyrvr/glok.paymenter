/**
 * An open app can hear the same sale from its live stream and its device notification. Match actual arrivals,
 * rather than assuming an open stream received every event. Scope by company, mode, kind and payment/subscription.
 */
type Source = 'stream' | 'notification'
type SaleIdentity = { kind?: string | null; id?: string | null; org?: string | null; mode?: string | null }

export function createSaleNoticeMatcher(ttl = 30_000, maxKeys = 200) {
  const pending = new Map<string, Record<Source, number[]>>()
  return (source: Source, notice: SaleIdentity, now = Date.now()) => {
    const { kind, id, org, mode } = notice
    // Without a complete identity there is no safe way to match: it is better to announce than silently drop it.
    if (!kind || !id || !org || (mode !== 'live' && mode !== 'test')) return true
    const key = JSON.stringify([org, mode, kind, id])
    const times = pending.get(key) ?? { stream: [], notification: [] }
    for (const side of ['stream', 'notification'] as const) times[side] = times[side].filter((t) => t <= now && now - t < ttl)
    const other: Source = source === 'stream' ? 'notification' : 'stream'
    if (times[other].length) {
      times[other].shift()
      if (!times.stream.length && !times.notification.length) pending.delete(key)
      else pending.set(key, times)
      return false
    }
    times[source].push(now)
    if (times[source].length > 16) times[source].shift()
    pending.delete(key)
    pending.set(key, times)
    if (pending.size > maxKeys) pending.delete(pending.keys().next().value!)
    return true
  }
}

export const acceptSaleNotice = createSaleNoticeMatcher()

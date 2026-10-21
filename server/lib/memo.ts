/*
 * A few seconds of memory inside one server instance, for lookups that every request repeats (who is this person
 * in this company). Each hit saves a round trip to Postgres, which is most of what a request costs. Only for answers
 * that may be a few seconds old: whatever changes them calls `forget` in the same instance, and the other instances
 * catch up when the entry expires.
 */
const store = new Map<string, { at: number; value: Promise<unknown> }>()
const MAX = 2000

export function memo<T>(key: string, ttlMs: number, load: () => Promise<T>): Promise<T> {
  const hit = store.get(key)
  if (hit && Date.now() - hit.at < ttlMs) return hit.value as Promise<T>
  const value = load()
  store.set(key, { at: Date.now(), value })
  // a failed lookup is not remembered
  value.catch(() => { if (store.get(key)?.value === value) store.delete(key) })
  if (store.size > MAX) store.delete(store.keys().next().value!)
  return value
}

/** Drops every entry whose key starts with `prefix` */
export function forget(prefix: string) {
  for (const k of store.keys()) if (k.startsWith(prefix)) store.delete(k)
}

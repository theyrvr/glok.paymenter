/** Process-local OAuth cache. Concurrent callers share only the token request. */
export class ProviderTokenCache {
  private readonly tokens = new Map<string, { value: string; until: number }>()
  private readonly pending = new Map<string, Promise<string>>()

  constructor(private readonly maxEntries = 1000, private readonly now = () => Date.now()) {}

  async get(key: string, load: () => Promise<{ value: string; expiresIn: number }>): Promise<string> {
    const cached = this.tokens.get(key)
    if (cached && cached.until > this.now()) return cached.value
    if (cached) this.tokens.delete(key)
    const existing = this.pending.get(key)
    if (existing) return existing
    const request = (async () => {
      const result = await load()
      const seconds = Number.isFinite(result.expiresIn) ? Math.max(0, result.expiresIn) : 0
      const safeSeconds = Math.max(0, seconds - Math.min(90, seconds * 0.1))
      if (safeSeconds > 0) {
        for (const [entryKey, entry] of this.tokens) if (entry.until <= this.now()) this.tokens.delete(entryKey)
        while (this.tokens.size >= this.maxEntries && this.tokens.size > 0) this.tokens.delete(this.tokens.keys().next().value!)
        if (this.maxEntries > 0) this.tokens.set(key, { value: result.value, until: this.now() + safeSeconds * 1000 })
      }
      return result.value
    })()
    this.pending.set(key, request)
    try { return await request } finally { this.pending.delete(key) }
  }
}

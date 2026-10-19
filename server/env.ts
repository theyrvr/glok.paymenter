function required(name: string): string {
  const v = process.env[name]
  if (!v) throw new Error(`Missing env var ${name}`)
  return v
}

export const env = {
  get DATABASE_URL() { return required('DATABASE_URL') },
  get REDIS_URL() { return required('REDIS_URL') },
  get GITHUB_CLIENT_ID() { return required('GITHUB_CLIENT_ID') },
  get GITHUB_CLIENT_SECRET() { return required('GITHUB_CLIENT_SECRET') },
  get ENCRYPTION_KEY() { return required('ENCRYPTION_KEY') },
  /** Key 1 is ENCRYPTION_KEY, key n is ENCRYPTION_KEY_V<n>. The newest encrypts, all of them decrypt. */
  get ENCRYPTION_KEYS() {
    const keys = new Map<number, string>([[1, required('ENCRYPTION_KEY')]])
    for (let n = 2; process.env[`ENCRYPTION_KEY_V${n}`]; n++) keys.set(n, process.env[`ENCRYPTION_KEY_V${n}`]!)
    return keys
  },
  get CRON_SECRET() { return process.env.CRON_SECRET ?? '' },
  get APP_URL() {
    if (process.env.APP_URL) return process.env.APP_URL.replace(/\/$/, '')
    if (process.env.VERCEL_PROJECT_PRODUCTION_URL) return `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`
    return 'http://localhost:5173'
  },
  get PAY_URL() {
    if (process.env.PAY_URL) return process.env.PAY_URL.replace(/\/$/, '')
    const app = new URL(this.APP_URL)
    // Preview deployments have no pay subdomain; keep their links on the preview host.
    if (app.hostname.endsWith('.vercel.app')) return `${app.origin}/pay`
    app.hostname = app.hostname === 'localhost' ? 'pay.localhost' : `pay.${app.hostname.replace(/^www\./, '')}`
    return app.origin
  },
  /** Where companies authorize third-party apps (oauth.<domain>). Preview deployments keep it on their own host. */
  get OAUTH_URL() {
    if (process.env.OAUTH_URL) return process.env.OAUTH_URL.replace(/\/$/, '')
    const app = new URL(this.APP_URL)
    if (app.hostname.endsWith('.vercel.app')) return app.origin
    app.hostname = app.hostname === 'localhost' ? 'oauth.localhost' : `oauth.${app.hostname.replace(/^www\./, '')}`
    return app.origin
  },
  get isProd() { return process.env.NODE_ENV === 'production' || !!process.env.VERCEL },
}

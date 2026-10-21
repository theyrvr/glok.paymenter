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
  /** Cloudflare R2 for public files (company logos). Unset: uploads answer that storage isn't configured. */
  get R2() {
    const { R2_ACCOUNT_ID: accountId, R2_ACCESS_KEY_ID: accessKeyId, R2_SECRET_ACCESS_KEY: secretAccessKey, R2_BUCKET_NAME: bucket, R2_PUBLIC_URL: url } = process.env
    if (!accountId || !accessKeyId || !secretAccessKey || !bucket || !url) return null
    return { accountId, accessKeyId, secretAccessKey, bucket, publicUrl: url.replace(/\/$/, '') }
  },
  /**
   * Firebase Cloud Messaging (HTTP v1), for the phone app's sale notifications on Android and iOS (iOS through
   * the APNs key uploaded to Firebase). A service account with the "Firebase Cloud Messaging API Admin" role:
   * FCM_PROJECT_ID, FCM_CLIENT_EMAIL and FCM_PRIVATE_KEY (the PEM, with \n). Unset: no push, the rest works.
   */
  get FCM() {
    const { FCM_PROJECT_ID: projectId, FCM_CLIENT_EMAIL: clientEmail, FCM_PRIVATE_KEY: key } = process.env
    if (!projectId || !clientEmail || !key) return null
    return { projectId, clientEmail, privateKey: key.replace(/\\n/g, '\n') }
  },
  /**
   * Language model for the MED defenses (services/disputes.ts → autoDefend), any OpenAI-compatible API (chat
   * completions): AI_BASE_URL, AI_API_KEY, AI_MODEL. Unset: no automatic defense, the merchant answers by hand.
   */
  get AI() {
    const { AI_BASE_URL: baseUrl, AI_API_KEY: apiKey, AI_MODEL: model } = process.env
    if (!baseUrl || !apiKey || !model) return null
    return { baseUrl: baseUrl.replace(/\/$/, ''), apiKey, model }
  },
  /** HERE (Autocomplete API) for address suggestions on the payment page and panel (routes/address.ts). Unset: no suggestions, the CEP still fills in. */
  get HERE_API_KEY() { return process.env.HERE_API_KEY || null },
  get APP_URL() {
    if (process.env.APP_URL) return process.env.APP_URL.replace(/\/$/, '')
    if (process.env.VERCEL_PROJECT_PRODUCTION_URL) return `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`
    return 'http://localhost:5173'
  },
  /** Customer payment pages: checkout.<domain>. PAY_URL is the old name; pay.<domain> links already sent keep opening. */
  get CHECKOUT_URL() {
    const set = process.env.CHECKOUT_URL || process.env.PAY_URL
    if (set) return set.replace(/\/$/, '')
    const app = new URL(this.APP_URL)
    // Preview deployments have no checkout subdomain; keep their links on the preview host.
    if (app.hostname.endsWith('.vercel.app')) return `${app.origin}/pay`
    app.hostname = app.hostname === 'localhost' ? 'checkout.localhost' : `checkout.${app.hostname.replace(/^www\./, '')}`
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
  /**
   * The panel's own host: dash.<domain>. Preview deployments and localhost have no such host and keep the panel at
   * APP_URL/app, so this is null there (DASH_URL overrides either way).
   */
  get DASH_URL(): string | null {
    if (process.env.DASH_URL) return process.env.DASH_URL.replace(/\/$/, '')
    const app = new URL(this.APP_URL)
    if (!hasSubdomains(app.hostname)) return null
    return `${app.protocol}//dash.${app.host.replace(/^www\./, '')}`
  },
  /** Where the panel's home is, as a full URL: dash.<domain> or APP_URL/app */
  panelUrl(path = '/') {
    const dash = this.DASH_URL
    if (dash) return `${dash}${path.replace(/^\/app(?=\/|\?|$)/, '') || '/'}`
    return `${this.APP_URL}${/^\/(login|convite)(\/|\?|$)/.test(path) || path.startsWith('/app') ? path : `/app${path === '/' ? '' : path}`}`
  },
  /**
   * Public API: api.<domain>, routes without the /api prefix. The site, panel and payment page call it there too.
   * Preview deployments and localhost keep APP_URL/api (API_URL overrides).
   */
  get API_URL() {
    if (process.env.API_URL) return process.env.API_URL.replace(/\/$/, '')
    const app = new URL(this.APP_URL)
    if (!hasSubdomains(app.hostname)) return `${app.origin}/api`
    return `${app.protocol}//api.${app.host.replace(/^www\./, '')}`
  },
  /**
   * The session cookie is shared by www, dash and api (".suypay.com"), so logging in on the panel also shows
   * "Abrir painel" on the site and the panel can call api.<domain>. Host-only where there are no subdomains.
   */
  get COOKIE_DOMAIN(): string | undefined {
    if (process.env.COOKIE_DOMAIN) return process.env.COOKIE_DOMAIN
    const host = new URL(this.APP_URL).hostname
    return hasSubdomains(host) ? host.replace(/^www\./, '') : undefined
  },
  /** Browser origins of our own sites, allowed to call api.<domain> with the session cookie */
  isOwnOrigin(origin: string) {
    try {
      const host = new URL(origin).hostname
      const root = new URL(this.APP_URL).hostname.replace(/^www\./, '')
      return host === root || host.endsWith(`.${root}`) || (!this.isProd && /^(localhost|127\.0\.0\.1)$|\.localhost$/.test(host))
    } catch { return false }
  },
  get isProd() { return process.env.NODE_ENV === 'production' || !!process.env.VERCEL },
}

/** localhost and *.vercel.app previews can't have dash./api. subdomains of their own */
function hasSubdomains(host: string) {
  return host.includes('.') && !host.endsWith('.vercel.app') && !/^(localhost|127\.|\[)/.test(host) && !host.endsWith('.localhost')
}

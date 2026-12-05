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
  /**
   * The first private-platform owner. The server only honors this after the
   * matching person signs in through GitHub and while no active operator exists.
   */
  get PLATFORM_ADMIN_BOOTSTRAP_EMAIL() {
    return process.env.PLATFORM_ADMIN_BOOTSTRAP_EMAIL?.trim().toLowerCase() || 'yamiyo.engajamento@gmail.com'
  },
  /**
   * Dedicated Asaas account used to sell the platform itself. It is intentionally
   * separate from merchant provider accounts. The configured e-mail is checked
   * against Asaas immediately before a hosted checkout is created.
   */
  get BILLING_ASAAS() {
    const apiKey = process.env.BILLING_ASAAS_API_KEY?.trim()
    const webhookToken = process.env.BILLING_ASAAS_WEBHOOK_TOKEN?.trim()
    const expectedEmail = process.env.BILLING_ASAAS_ACCOUNT_EMAIL?.trim().toLowerCase()
    const environment = process.env.BILLING_ASAAS_ENVIRONMENT?.trim()
    const validToken = !!webhookToken && /^\S{32,255}$/.test(webhookToken)
    const validEmail = !!expectedEmail && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(expectedEmail)
    if (!apiKey || !validToken || !validEmail || (environment && environment !== 'sandbox' && environment !== 'production')) return null
    return {
      apiKey,
      webhookToken,
      expectedEmail,
      environment: environment === 'sandbox' ? 'sandbox' as const : 'production' as const,
    }
  },
  /**
   * Parent account of the isolated Asaas BaaS operation used by Carteira.
   * This is intentionally unrelated to merchant connections and to the
   * BILLING_ASAAS account used for Sarah platform plans.
   *
   * Production provisioning additionally requires the explicit readiness
   * switches below. A regular Asaas key must never silently create ordinary
   * subaccounts when the BaaS contract or its mandatory disclosures are not
   * live yet.
   */
  get WALLET_ASAAS() {
    const apiKey = process.env.WALLET_ASAAS_API_KEY?.trim()
    const webhookToken = process.env.WALLET_ASAAS_WEBHOOK_TOKEN?.trim()
    const expectedEmail = process.env.WALLET_ASAAS_ACCOUNT_EMAIL?.trim().toLowerCase()
    const environment = process.env.WALLET_ASAAS_ENVIRONMENT?.trim()
    const disclosureUrl = process.env.WALLET_ASAAS_DISCLOSURE_URL?.trim()
    const validToken = !!webhookToken && /^\S{32,255}$/.test(webhookToken)
    const validEmail = !!expectedEmail && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(expectedEmail)
    const validDisclosure = !!disclosureUrl && (() => {
      try {
        const url = new URL(disclosureUrl)
        return url.protocol === 'https:' && !url.username && !url.password
      } catch { return false }
    })()
    if (!apiKey || !validToken || !validEmail || (environment && environment !== 'sandbox' && environment !== 'production')) return null
    return {
      apiKey,
      webhookToken,
      expectedEmail,
      environment: environment === 'sandbox' ? 'sandbox' as const : 'production' as const,
      baasEnabled: process.env.WALLET_ASAAS_BAAS_ENABLED === 'true',
      operationReady: process.env.WALLET_ASAAS_OPERATION_READY === 'true',
      disclosureUrl: validDisclosure ? disclosureUrl! : null,
    }
  },
  /** Public, personalized seal supplied by Asaas. Also used for historical payments. */
  get WALLET_ASAAS_SEAL_URL(): string | null {
    const value = process.env.WALLET_ASAAS_SEAL_URL?.trim()
    if (!value) return null
    try {
      const url = new URL(value)
      const sealId = url.searchParams.get('id')?.trim()
      if (url.origin !== 'https://baas.asaas.com' || url.username || url.password || url.hash) return null
      if (!url.pathname.startsWith('/selos/') || url.pathname.endsWith('/') || !sealId || /^x+$/i.test(sealId)) return null
      return url.href
    } catch {
      return null
    }
  },
  /**
   * Billing for the R$ 13/month Carteira subscription. It always has its own
   * webhook endpoint and token, but an explicitly configured deployment may
   * use the same Asaas merchant account as platform-plan billing. That is
   * distinct from the BaaS parent account: enabling this billing path can
   * never enable BaaS provisioning.
   */
  get WALLET_BILLING_ASAAS() {
    const webhookToken = process.env.WALLET_BILLING_ASAAS_WEBHOOK_TOKEN?.trim()
    const validToken = !!webhookToken && /^\S{32,255}$/.test(webhookToken)
    if (process.env.WALLET_BILLING_ASAAS_USE_PLATFORM_ACCOUNT === 'true') {
      const platform = this.BILLING_ASAAS
      if (!platform || !validToken) return null
      return {
        apiKey: platform.apiKey,
        webhookToken,
        expectedEmail: platform.expectedEmail,
        environment: platform.environment,
      }
    }
    const apiKey = process.env.WALLET_BILLING_ASAAS_API_KEY?.trim()
    const expectedEmail = process.env.WALLET_BILLING_ASAAS_ACCOUNT_EMAIL?.trim().toLowerCase()
    const environment = process.env.WALLET_BILLING_ASAAS_ENVIRONMENT?.trim()
    const validEmail = !!expectedEmail && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(expectedEmail)
    if (!apiKey || !validToken || !validEmail || (environment && environment !== 'sandbox' && environment !== 'production')) return null
    return {
      apiKey,
      webhookToken,
      expectedEmail,
      environment: environment === 'sandbox' ? 'sandbox' as const : 'production' as const,
    }
  },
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
  /** Browser-only internal administration. It has its own origin whenever the host supports subdomains. */
  get ADMIN_URL(): string | null {
    if (process.env.ADMIN_URL) return process.env.ADMIN_URL.replace(/\/$/, '')
    const app = new URL(this.APP_URL)
    // Keep the private app on its own origin while developing. `.localhost`
    // resolves to 127.0.0.1 without a hosts-file entry.
    if (app.hostname === 'localhost') return `${app.protocol}//admin.localhost${app.port ? `:${app.port}` : ''}`
    if (!hasSubdomains(app.hostname)) return null
    return `${app.protocol}//admin.${app.host.replace(/^www\./, '')}`
  },
  /** Where the panel's home is, as a full URL: dash.<domain> or APP_URL/app */
  panelUrl(path = '/') {
    const dash = this.DASH_URL
    if (dash) return `${dash}${path.replace(/^\/app(?=\/|\?|$)/, '') || '/'}`
    return `${this.APP_URL}${/^\/(login|convite)(\/|\?|$)/.test(path) || path.startsWith('/app') ? path : `/app${path === '/' ? '' : path}`}`
  },
  /** Where the private platform administration app lives. */
  adminUrl(path = '/') {
    const admin = this.ADMIN_URL
    if (admin) return `${admin}${path === '/' ? '' : path}`
    return `${this.APP_URL}/admin${path === '/' ? '' : path}`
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
   * The session cookie is shared by www, dash and api (".sarah.rest" in production), so logging in on the panel also shows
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
  /** Exact origin for the separate platform-administration browser app. */
  isAdminOrigin(origin: string) {
    try {
      const admin = this.ADMIN_URL
      return !!admin && new URL(origin).origin === new URL(admin).origin
    } catch { return false }
  },
  /** Original browser host, preserved by our reverse proxies. */
  isAdminHost(host: string) {
    const admin = this.ADMIN_URL
    return !!admin && host.replace(/\/$/, '').toLowerCase() === new URL(admin).host.toLowerCase()
  },
  get isProd() { return process.env.NODE_ENV === 'production' || !!process.env.VERCEL },
}

/** localhost and *.vercel.app previews can't have dash./api. subdomains of their own */
function hasSubdomains(host: string) {
  return host.includes('.') && !host.endsWith('.vercel.app') && !/^(localhost|127\.|\[)/.test(host) && !host.endsWith('.localhost')
}

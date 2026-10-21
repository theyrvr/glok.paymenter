import { forwardRef, useCallback, useEffect } from 'react'
import { Link as RLink, NavLink as RNavLink, useLocation, useNavigate as useRNavigate, type LinkProps, type NavLinkProps, type NavigateOptions, type To } from 'react-router-dom'
import { useSession } from './session'

/**
 * The dashboard has its own host, dash.<domain>, where a company's screens sit at the root: dash.suypay.com/<slug>/payments.
 * Where there is no such host (localhost, *.vercel.app previews) it lives under /app on the site: /app/<slug>/payments.
 */
export const IS_DASH = typeof location !== 'undefined' && location.hostname.startsWith('dash.')
/** What comes before /<slug> in a panel address: '' on dash.<domain>, '/app' on the site */
/** Customer payment pages: checkout.<domain>, and the old pay.<domain> links already sent to customers */
export const onCheckoutHost = () => /^(checkout|pay)\./.test(window.location.hostname)

export const PANEL = IS_DASH ? '' : '/app'

/** Hosts without subdomains of their own: the panel stays on /app there */
const noSubdomains = (host: string) => /^(localhost|127\.|\[::1\])|\.vercel\.app$/.test(host) || !host.includes('.')

/**
 * Link from the site (or docs) to the panel. `path` is written as on dash.<domain>: '/', '/login', '/convite/x'.
 * Override with VITE_DASH_URL; without a dash host the same screen opens under /app on this site.
 */
export function panelUrl(path = '/') {
  const env = import.meta.env.VITE_DASH_URL as string | undefined
  if (env) return `${env.replace(/\/$/, '')}${path}`
  if (IS_DASH) return path
  const host = location.host
  if (noSubdomains(location.hostname)) return /^\/(login|convite)(\/|\?|$)/.test(path) ? path : `/app${path === '/' ? '' : path}`
  return `${location.protocol}//dash.${host.replace(/^www\./, '')}${path}`
}

/** The screen after the company: /app/acme/settings/team → ['settings', 'team'] (same on dash.<domain>) */
export const panelSection = (pathname: string) => pathname.split('/').slice(PANEL ? 3 : 2)

/**
 * Screens keep writing "/app/payments" and these wrappers put the open company in (and drop /app on dash.<domain>),
 * so a link never sends someone to another company by accident.
 */
export function withOrg(to: To, slug: string | undefined): To {
  if (typeof to !== 'string') return to
  const panel = to === '/app' || to.startsWith('/app/') || to.startsWith('/app?')
  if (!panel) return to
  if (!slug) return IS_DASH ? to.slice(4) || '/' : to
  return `${PANEL}/${slug}${to.slice(4)}`
}

/** The panel home of a company, for full page loads and the company switcher */
export const orgPath = (slug: string, rest = '') => `${PANEL}/${slug}${rest}`

export function useAppNavigate() {
  const nav = useRNavigate()
  const slug = useSession().org?.slug
  // stable between renders: screens put it in effect dependencies, and a new function each time loops forever
  return useCallback((to: To | number, opts?: NavigateOptions) => (typeof to === 'number' ? nav(to) : nav(withOrg(to, slug), opts)), [nav, slug])
}

export const Link = forwardRef<HTMLAnchorElement, LinkProps>(function Link({ to, ...rest }, ref) {
  const s = useSession()
  return <RLink ref={ref} to={withOrg(to, s.org?.slug)} {...rest} />
})

export const NavLink = forwardRef<HTMLAnchorElement, NavLinkProps>(function NavLink({ to, ...rest }, ref) {
  const s = useSession()
  return <RNavLink ref={ref} to={withOrg(to, s.org?.slug)} {...rest} />
})

const isPanel = (p: string) => p === '/app' || p.startsWith('/app/')

/** Paths this app draws itself (not the API, the OAuth callback or a file) */
const SPA_PATH = /^\/(?!api\/|auth\/|mcp\b|oauth\/(?:token|revoke|callback|login|handoff)\b)[^.]*$/

/**
 * Plain <a href="/privacidade"> links (site, legal pages, checkout footer) open inside the running app instead of
 * loading the whole page again: no blank frame and no loading mark between two pages of the same site. Anything
 * that must leave (new tab, download, another host, the API, a modifier key) is left to the browser. A new page
 * starts at the top, or at its #anchor.
 */
export function useInPageLinks() {
  const nav = useRNavigate()
  const { pathname, hash } = useLocation()
  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return
      const a = (e.target as Element | null)?.closest?.('a[href]') as HTMLAnchorElement | null
      if (!a || a.target && a.target !== '_self' || a.hasAttribute('download') || a.dataset.fullLoad !== undefined) return
      const url = new URL(a.href, location.href)
      if (url.origin !== location.origin || !SPA_PATH.test(url.pathname)) return
      // the panel keeps its own links (router Links); its plain hrefs (company switcher) reload on purpose
      if (IS_DASH || isPanel(url.pathname) || isPanel(location.pathname)) return
      // a jump inside the same page stays with the browser (smooth anchors, :target)
      if (url.pathname === location.pathname && url.search === location.search && url.hash) return
      e.preventDefault()
      nav(url.pathname + url.search + url.hash)
    }
    document.addEventListener('click', onClick)
    return () => document.removeEventListener('click', onClick)
  }, [nav])
  useEffect(() => {
    if (hash) document.getElementById(decodeURIComponent(hash.slice(1)))?.scrollIntoView()
    else window.scrollTo(0, 0)
  }, [pathname]) // eslint-disable-line react-hooks/exhaustive-deps
}

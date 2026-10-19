import { forwardRef, useCallback } from 'react'
import { Link as RLink, NavLink as RNavLink, useNavigate as useRNavigate, type LinkProps, type NavLinkProps, type NavigateOptions, type To } from 'react-router-dom'
import { useSession } from './session'

/**
 * The dashboard lives under the company's address: /app/<slug>/payments. Screens keep writing "/app/payments" and
 * these wrappers put the open company in, so a link never sends someone to another company by accident.
 */
export function withOrg(to: To, slug: string | undefined): To {
  if (typeof to !== 'string' || !slug) return to
  return to === '/app' || to.startsWith('/app/') || to.startsWith('/app?') ? `/app/${slug}${to.slice(4)}` : to
}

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

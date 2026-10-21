import { docsUrl, siteUrl } from '../lib/format'
import { onCheckoutHost } from '../lib/router'
import { Logo } from '../ui'
import { ThemeToggle } from './ThemeToggle'

/*
 * The footer of every page that is not the landing: privacy, terms, brand and the payment page. Same line
 * everywhere: the name and the year on the left, the documents on the right. The landing keeps its column footer.
 * On the payment page the documents open in a new tab, so the buyer never leaves the payment.
 */
export function SmallFooter({ theme = false, newTab = false }: { theme?: boolean; newTab?: boolean }) {
  const out = newTab ? { target: '_blank', rel: 'noreferrer' } : {}
  // the payment host only draws the payment, privacy and terms: the rest lives on the site
  const here = (path: string) => (onCheckoutHost() && !['/privacidade', '/termos'].includes(path) ? siteUrl(path) : path)
  return (
    <footer className="small-foot">
      <span className="small-foot-name"><Logo height={12} symbol={false} /><small>© {new Date().getFullYear()}</small></span>
      <nav aria-label="Documentos">
        <a href={here('/privacidade')} {...out}>Privacidade</a>
        <a href={here('/termos')} {...out}>Termos</a>
        <a href={here('/marca')} {...out}>Marca</a>
        <a href={docsUrl('/security')} {...out}>Segurança</a>
      </nav>
      {theme && <ThemeToggle />}
    </footer>
  )
}

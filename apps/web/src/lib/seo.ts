/**
 * Title, description and indexing rules for the current screen. The static tags in index.html are what link
 * previews and crawlers without JavaScript read; this keeps them right after each navigation.
 */
export interface Meta { title: string; description?: string; path?: string; noindex?: boolean }

function tag(attr: 'name' | 'property', key: string, value: string) {
  let el = document.head.querySelector<HTMLMetaElement>(`meta[${attr}="${key}"]`)
  if (!el) { el = document.createElement('meta'); el.setAttribute(attr, key); document.head.appendChild(el) }
  el.content = value
}

export function setMeta({ title, description, path, noindex }: Meta) {
  document.title = title
  tag('property', 'og:title', title)
  tag('name', 'twitter:title', title)
  if (description) {
    tag('name', 'description', description)
    tag('property', 'og:description', description)
    tag('name', 'twitter:description', description)
  }
  // Private screens (panel, payment links, invites) never belong in a search result
  tag('name', 'robots', noindex ? 'noindex, nofollow' : 'index, follow, max-image-preview:large')
  let canonical = document.head.querySelector<HTMLLinkElement>('link[rel="canonical"]')
  if (noindex) { canonical?.remove(); return }
  const url = `${location.origin}${path ?? location.pathname}`
  if (!canonical) { canonical = document.createElement('link'); canonical.rel = 'canonical'; document.head.appendChild(canonical) }
  canonical.href = url
  tag('property', 'og:url', url)
}

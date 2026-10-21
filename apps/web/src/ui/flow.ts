/*
 * Flow: anything that appears or disappears inside the app animates, without each screen having to ask for it.
 *
 * One MutationObserver watches the page. When an element is added to a flow container (a card body, a form, a
 * modal, the checkout card... see CONTAINERS) or is itself a message (ITEMS: notices, field errors), it opens from
 * zero height and fades in, so what is below slides down instead of jumping. When one is removed, a copy of it is
 * put back where it was and closes the same way, then leaves. When a container swaps its content in one go (a
 * skeleton turning into the list, one checkout step turning into the next), the container's height morphs from
 * the old size to the new one while the new content fades in.
 *
 * Nothing here can be turned off (design/MOTION.md): it is how the interface moves. `data-flow="off"` on a
 * container is only for the few places that run their own animation.
 */

const CONTAINERS = [
  '[data-flow]', '.stack', '.card-body', '.card-flush', '.modal-body', '.sheet-body', '.modal-foot', '.sheet-foot', '.field', '.content',
  '.pay-card', '.pay-body', '.pay-payer-fields', '.pay-choose', '.pay-methods', '.conn-form-section', '.auth-card', '.empty',
  // rows added with a button in dialogs: extra info, split parts, installment fees, minimum and maximum fees
  '.meta-edit', '.conn-details', '.conn-installment', '.fee-edit', '.fee-method', '.fee-limit',
  // the panel's lists and groups of cards: balances, stats, connected accounts, rows of a list or a table, details
  '.grid', '.balances', '.stats', '.conn-grid', '.kv', '.timeline', '.plist', '.dest-list', '.proof-list', '.proof-lines',
  '.shares', '.attempts', '.dl-cards', '.btn-row', '.pay-hero', '.phones', '.grid-2', 'tbody',
].join(',')
/* Inside a dialog, any column (a flex column, a one-column grid) is a flow container too, so a field a screen adds
   without one of the classes above still opens instead of popping in. Rows (inline, buttons) are left alone. */
const DIALOG = '.modal-body, .sheet-body'
const ITEMS = '.notice, .field-msg, .pay-error, .pay-note, .callout, [data-flow-item]'
/* things that already animate themselves, or that must not move */
const SKIP = '.swap-in, .swap-out, .roll, .toast, .layer, .popover, .is-closing, .glide, [data-flow-skip], script, style, link'

const EASE = 'cubic-bezier(.25, 1, .5, 1)'
const IN = 320
const OUT = 220

const ghosts = new WeakSet<Node>()
const running = new WeakMap<Element, Animation>()

type Axis = 'y' | 'x' | 'none'
const px = (v: string) => parseFloat(v) || 0

function axisOf(parent: Element): Axis {
  const cs = getComputedStyle(parent)
  // table rows can't be squeezed below their content: they only rise
  if (cs.display.startsWith('table')) return 'none'
  if (cs.display.includes('flex')) {
    if (cs.flexDirection.startsWith('column')) return 'y'
    return cs.flexWrap === 'nowrap' ? 'x' : 'none'
  }
  if (cs.display.includes('grid')) return cs.gridTemplateColumns.trim().split(/\s+/).length > 1 ? 'none' : 'y'
  if (cs.display.startsWith('inline')) return 'none'
  return 'y'
}

/** keyframes that open (or, reversed, close) an element along the axis, cancelling the gap around it */
function sizeFrames(el: HTMLElement, parent: Element, axis: 'x' | 'y'): Keyframe[] | null {
  const cs = getComputedStyle(el)
  if (cs.display === 'contents' || cs.position === 'absolute' || cs.position === 'fixed') return null
  const r = el.getBoundingClientRect()
  const size = axis === 'y' ? r.height : r.width
  if (size < 1 || size > innerHeight * .9) return null
  if (axis === 'x' && px(cs.flexGrow) > 0) return null
  const pcs = getComputedStyle(parent)
  const gap = px(axis === 'y' ? pcs.rowGap : pcs.columnGap)
  // the gap sits before the element, or after it when it is the first one
  const hasBefore = !!visiblePrev(el)
  const [a, b] = axis === 'y' ? ['Top', 'Bottom'] : ['Left', 'Right']
  const dim = axis === 'y' ? 'height' : 'width'
  const closed: Keyframe = {
    [dim]: '0px', [`padding${a}`]: '0px', [`padding${b}`]: '0px', [`border${a}Width`]: '0px', [`border${b}Width`]: '0px',
    [`margin${a}`]: `${px(cs[`margin${a}` as 'marginTop']) - (hasBefore ? gap : 0)}px`,
    [`margin${b}`]: `${px(cs[`margin${b}` as 'marginBottom']) - (hasBefore ? 0 : gap)}px`,
    opacity: 0,
  }
  const open: Keyframe = {
    [dim]: `${size}px`, [`padding${a}`]: cs[`padding${a}` as 'paddingTop'], [`padding${b}`]: cs[`padding${b}` as 'paddingBottom'],
    [`border${a}Width`]: cs[`border${a}Width` as 'borderTopWidth'], [`border${b}Width`]: cs[`border${b}Width` as 'borderBottomWidth'],
    [`margin${a}`]: cs[`margin${a}` as 'marginTop'], [`margin${b}`]: cs[`margin${b}` as 'marginBottom'], opacity: 1,
  }
  return [closed, open]
}

function visiblePrev(el: Element) {
  let n = el.previousElementSibling
  while (n && ghosts.has(n)) n = n.previousElementSibling
  return n
}

/** runs an animation with the element clipped (content never spills while it opens or closes) */
function play(el: HTMLElement, frames: Keyframe[], opts: KeyframeAnimationOptions) {
  running.get(el)?.cancel()
  const before = el.style.overflow
  el.style.overflow = 'clip'
  const anim = el.animate(frames, { easing: EASE, ...opts })
  running.set(el, anim)
  const done = () => { if (running.get(el) === anim) { running.delete(el); el.style.overflow = before } }
  anim.addEventListener('finish', done)
  anim.addEventListener('cancel', done)
  return anim
}

const rise = (el: HTMLElement, delay = 0) => {
  running.get(el)?.cancel()
  const anim = el.animate([{ opacity: 0, transform: 'translateY(6px)' }, { opacity: 1, transform: 'none' }], { duration: IN, delay, easing: EASE, fill: 'backwards' })
  running.set(el, anim)
}

function enter(el: HTMLElement, parent: Element, delay: number) {
  const axis = axisOf(parent)
  const frames = axis === 'none' ? null : sizeFrames(el, parent, axis)
  if (!frames) return rise(el, delay)
  play(el, frames, { duration: IN, delay, fill: 'backwards' })
}

type Removed = { el: HTMLElement; next: Node | null; prev: Node | null }

/** a still copy of what was removed, put back in its place */
function ghostOf(parent: Element, r: Removed, placed: Map<Node, HTMLElement>) {
  const g = r.el.cloneNode(true) as HTMLElement
  ghosts.add(g)
  g.setAttribute('aria-hidden', 'true')
  g.inert = true
  g.style.pointerEvents = 'none'
  g.removeAttribute('id')
  g.querySelectorAll('[id]').forEach((n) => n.removeAttribute('id'))
  const next = r.next && (r.next.parentNode === parent ? r.next : placed.get(r.next))
  const prev = r.prev && (r.prev.parentNode === parent ? r.prev : placed.get(r.prev))
  if (next && next.parentNode === parent) parent.insertBefore(g, next)
  else if (prev && prev.parentNode === parent) parent.insertBefore(g, prev.nextSibling)
  else parent.appendChild(g)
  placed.set(r.el, g)
  return g
}

function leave(g: HTMLElement, parent: Element) {
  const axis = axisOf(parent)
  const frames = axis === 'none' ? null : sizeFrames(g, parent, axis)
  // a whole section that can't close smoothly just goes: a big block lingering would read as a freeze
  if (!frames && g.getBoundingClientRect().height > 240) return g.remove()
  const anim = frames
    ? play(g, [...frames].reverse(), { duration: OUT, fill: 'forwards' })
    : g.animate([{ opacity: 1 }, { opacity: 0, transform: 'scale(.98)' }], { duration: OUT, easing: EASE, fill: 'forwards' })
  const end = () => g.remove()
  anim.addEventListener('finish', end)
  anim.addEventListener('cancel', end)
}

/** content swapped in one go: the container morphs from the old height to the new one, the new content fades in */
function morph(parent: HTMLElement, removed: Removed[], added: HTMLElement[]) {
  const placed = new Map<Node, HTMLElement>()
  const copies = [...removed].reverse().map((r) => ghostOf(parent, r, placed))
  const shown = added.map((a) => [a, a.style.display] as const)
  for (const [a] of shown) a.style.display = 'none'
  const from = parent.getBoundingClientRect().height
  for (const c of copies) c.remove()
  for (const [a, d] of shown) a.style.display = d
  const to = parent.getBoundingClientRect().height
  added.forEach((a, i) => rise(a, Math.min(i, 5) * 40))
  if (Math.abs(from - to) < 2 || Math.max(from, to) > innerHeight * 1.4) return
  if (getComputedStyle(parent).display === 'contents') return
  play(parent, [{ height: `${from}px` }, { height: `${to}px` }], { duration: IN })
}

/*
 * <details> (the "Trocar chaves de acesso", "Taxas por parcela" and "Avançado" sections in dialogs): the browser
 * opens and closes them in one frame. Here the summary click is taken over: opening sets `open` and grows from the
 * summary's height to the full one; closing shrinks first and only then drops `open`, so the content stays visible
 * while it closes. React's onToggle still fires, since `open` really changes.
 */
function toggleDetails(d: HTMLDetailsElement, summary: HTMLElement) {
  const cs = getComputedStyle(d)
  const closed = summary.offsetHeight + px(cs.paddingTop) + px(cs.borderTopWidth) + px(cs.borderBottomWidth)
  const from = d.getBoundingClientRect().height
  const opening = !d.open || d.dataset.closing === '1'
  delete d.dataset.closing
  if (opening) {
    d.open = true
    const to = d.getBoundingClientRect().height
    play(d, [{ height: `${from}px` }, { height: `${to}px` }], { duration: IN })
    return
  }
  d.dataset.closing = '1'
  const anim = play(d, [{ height: `${from}px` }, { height: `${closed}px` }], { duration: OUT, fill: 'forwards' })
  anim.addEventListener('finish', () => { if (d.dataset.closing === '1') { delete d.dataset.closing; d.open = false } anim.cancel() })
}

function onSummaryClick(e: MouseEvent) {
  const summary = (e.target as Element | null)?.closest?.('summary')
  const d = summary?.parentElement
  if (!(d instanceof HTMLDetailsElement) || d.querySelector(':scope > summary') !== summary || d.closest('[data-flow="off"]')) return
  // a link or button inside the summary does its own thing
  const own = (e.target as Element).closest('a, button, input, label')
  if (own && summary!.contains(own)) return
  e.preventDefault()
  toggleDetails(d, summary as HTMLElement)
}

const inDialogColumn = (parent: Element) => {
  if (!parent.closest(DIALOG) || parent.closest('button, label, .btn, .input, .seg, .select, .popover')) return false
  const cs = getComputedStyle(parent)
  return (cs.display === 'flex' && cs.flexDirection.startsWith('column')) || (cs.display === 'grid' && cs.gridTemplateColumns.trim().split(/\s+/).length === 1)
}

const wants = (parent: Element, el: Element) =>
  (parent.matches(CONTAINERS) || el.matches(ITEMS) || inDialogColumn(parent)) && !el.matches(SKIP) && !parent.closest('[data-flow="off"], .is-closing')

let started = false

/** Starts the observer once, for the whole app. */
export function startFlow(root: HTMLElement = document.body) {
  if (started || typeof MutationObserver === 'undefined' || !('animate' in Element.prototype)) return
  started = true
  document.addEventListener('click', onSummaryClick)
  new MutationObserver((records) => {
    if (document.visibilityState === 'hidden') return
    const byParent = new Map<HTMLElement, { added: HTMLElement[]; removed: Removed[] }>()
    const at = (p: HTMLElement) => byParent.get(p) ?? byParent.set(p, { added: [], removed: [] }).get(p)!
    for (const r of records) {
      const parent = r.target
      if (!(parent instanceof HTMLElement) || !parent.isConnected || ghosts.has(parent)) continue
      r.addedNodes.forEach((n) => { if (n instanceof HTMLElement && !ghosts.has(n)) at(parent).added.push(n) })
      r.removedNodes.forEach((n) => { if (n instanceof HTMLElement && !ghosts.has(n)) at(parent).removed.push({ el: n, next: r.nextSibling, prev: r.previousSibling }) })
    }
    for (const [parent, { added, removed }] of byParent) {
      // a keyed reorder shows up as removed and added: that is a move, not an exit
      const add = added.filter((a) => a.parentNode === parent && !removed.some((r) => r.el === a) && wants(parent, a))
      const rem = removed.filter((r) => !r.el.isConnected && !added.includes(r.el) && wants(parent, r.el))
      if (rem.length && add.length) { morph(parent, rem, add); continue }
      add.forEach((a, i) => enter(a, parent, Math.min(i, 5) * 40))
      if (rem.length) {
        const placed = new Map<Node, HTMLElement>()
        const copies = [...rem].reverse().map((r) => ghostOf(parent, r, placed))
        copies.forEach((g) => leave(g, parent))
      }
    }
  }).observe(root, { childList: true, subtree: true })
}

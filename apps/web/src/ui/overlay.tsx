import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { I } from '../components/icons'
import { Button } from './primitives'

/* ── media ─────────────────────────────────────────────────── */
export function useIsMobile(q = '(max-width: 639px)') {
  const [m, setM] = useState(() => matchMedia(q).matches)
  useEffect(() => {
    const mq = matchMedia(q)
    const h = () => setM(mq.matches)
    mq.addEventListener('change', h)
    return () => mq.removeEventListener('change', h)
  }, [q])
  return m
}

let scrollLocks = 0
let previousBodyOverflow = ''
let previousBodyPaddingRight = ''
function useLockScroll(on: boolean) {
  useLayoutEffect(() => {
    if (!on) return
    const body = document.body
    if (scrollLocks++ === 0) {
      previousBodyOverflow = body.style.overflow
      previousBodyPaddingRight = body.style.paddingRight
      // Hiding a classic scrollbar widens the page. Preserve that space while the dialog is open so
      // centered app content does not jump sideways on pages tall enough to scroll.
      const gutter = Math.max(
        0,
        window.innerWidth - document.documentElement.clientWidth,
        body.offsetWidth - body.clientWidth,
      )
      if (gutter) {
        const padding = Number.parseFloat(getComputedStyle(body).paddingRight) || 0
        body.style.paddingRight = `${padding + gutter}px`
      }
    }
    body.style.overflow = 'hidden'
    return () => {
      if (--scrollLocks === 0) {
        body.style.overflow = previousBodyOverflow
        body.style.paddingRight = previousBodyPaddingRight
      }
    }
  }, [on])
}

/**
 * Every overlay leaves with an animation, however it is closed: `open` turning false, or the parent simply unmounting
 * it (`{editing && <EditDialog />}`), which React does at once. On the way out a static copy of the layer is left on
 * the page with `is-closing` and removed when its exit animation ends. The copy is taken from the real nodes, so it
 * shows exactly what was on screen, never a half-emptied dialog. StrictMode's test unmount leaves the node in place,
 * and that is skipped.
 */
export function useExitGhost(ref: React.RefObject<HTMLElement>, ms: number, shown = true) {
  useLayoutEffect(() => {
    const el = ref.current
    if (!shown) return
    return () => {
      if (!el) return
      const scrolls = [...el.querySelectorAll<HTMLElement>('*')].filter((n) => n.scrollTop).map((n) => [n, n.scrollTop] as const)
      queueMicrotask(() => {
        if (el.isConnected) return
        const ghost = el.cloneNode(true) as HTMLElement
        ghost.classList.add('is-closing')
        ghost.setAttribute('aria-hidden', 'true')
        ghost.style.pointerEvents = 'none'
        ghost.removeAttribute('id')
        document.body.appendChild(ghost)
        // the copy keeps the scroll position the person left the list at
        const nodes = [...ghost.querySelectorAll<HTMLElement>('*')], originals = [...el.querySelectorAll<HTMLElement>('*')]
        for (const [n, top] of scrolls) { const i = originals.indexOf(n); if (i >= 0) nodes[i].scrollTop = top }
        setTimeout(() => ghost.remove(), ms)
      })
    }
  }, [shown]) // eslint-disable-line react-hooks/exhaustive-deps
}

/**
 * Closing by tapping outside only closes. A layer used to close on pointerdown, so the click that followed fell
 * through to whatever was under it (the button that opened it, a row, a link) and pressed it too. A backdrop now
 * closes on its own click, started and ended on it; a popover, which has no backdrop, eats the one click that
 * closed it.
 */
export function useBackdrop(onClose: () => void) {
  const down = useRef(false)
  return {
    onPointerDown: (e: React.PointerEvent) => { down.current = e.target === e.currentTarget },
    onClick: (e: React.MouseEvent) => { if (down.current && e.target === e.currentTarget) onClose(); down.current = false },
  }
}

function swallowClick() {
  const stop = (e: Event) => { e.preventDefault(); e.stopPropagation(); off() }
  const off = () => { document.removeEventListener('click', stop, true); document.removeEventListener('pointerdown', later, true); clearTimeout(t) }
  // a scroll or drag that never became a click: the next press is a new one
  const later = () => off()
  document.addEventListener('click', stop, true)
  setTimeout(() => document.addEventListener('pointerdown', later, true))
  const t = setTimeout(off, 800)
}

/* ── popover (anchored, flips when out of room) ─────────────── */
type PopoverProps = { anchor: HTMLElement | null; open: boolean; onClose: () => void; children: ReactNode; align?: 'start' | 'end'; width?: number | 'anchor'; className?: string }

export function Popover(props: PopoverProps) {
  return props.open ? <PopoverLayer {...props} /> : null
}

function PopoverLayer({ anchor, open, onClose, children, align = 'start', width, className = '' }: PopoverProps) {
  const ref = useRef<HTMLDivElement>(null)
  useExitGhost(ref, 160)
  const [pos, setPos] = useState<{ top: number; left: number; w?: number; up: boolean } | null>(null)

  useLayoutEffect(() => {
    if (!open || !anchor) return
    const place = () => {
      const r = anchor.getBoundingClientRect()
      const h = ref.current?.offsetHeight ?? 240
      const w = width === 'anchor' ? r.width : (width ?? ref.current?.offsetWidth ?? 220)
      const up = r.bottom + h + 12 > innerHeight && r.top > h + 12
      let left = align === 'end' ? r.right - w : r.left
      left = Math.max(8, Math.min(left, innerWidth - w - 8))
      setPos({ top: up ? r.top - h - 6 : r.bottom + 6, left, w: width === 'anchor' ? r.width : undefined, up })
    }
    place()
    addEventListener('resize', place)
    addEventListener('scroll', place, true)
    return () => { removeEventListener('resize', place); removeEventListener('scroll', place, true) }
  }, [open, anchor, align, width])

  useEffect(() => {
    if (!open) return
    const down = (e: PointerEvent) => { if (!ref.current?.contains(e.target as Node) && !anchor?.contains(e.target as Node)) { swallowClick(); onClose() } }
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') { onClose(); anchor?.focus() } }
    document.addEventListener('pointerdown', down)
    document.addEventListener('keydown', key)
    return () => { document.removeEventListener('pointerdown', down); document.removeEventListener('keydown', key) }
  }, [open, onClose, anchor])

  return createPortal(
    <div ref={ref} className={`popover ${pos?.up ? 'is-up' : ''} ${className}`} style={{ top: pos?.top ?? -9999, left: pos?.left ?? -9999, width: pos?.w ?? (typeof width === 'number' ? width : undefined) }}>
      {children}
    </div>,
    document.body,
  )
}

/* ── select (popover on desktop, bottom sheet on mobile) ────── */
export interface Option<T> { value: T; label: ReactNode; hint?: ReactNode; icon?: ReactNode }

export function Select<T extends string>({ value, onChange, options, placeholder = 'Selecionar', label, block, disabled = false }:
  { value: T | null; onChange: (v: T) => void; options: Option<T>[]; placeholder?: string; label?: string; block?: boolean; disabled?: boolean }) {
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState(0)
  const btn = useRef<HTMLButtonElement>(null)
  const mobile = useIsMobile()
  const current = options.find((o) => o.value === value)

  useEffect(() => { if (open) setActive(Math.max(0, options.findIndex((o) => o.value === value))) }, [open]) // eslint-disable-line

  const pick = (v: T) => {
    if (disabled) return
    onChange(v)
    setOpen(false)
    btn.current?.focus()
  }
  const onKey = (e: React.KeyboardEvent) => {
    if (disabled) return
    if (!open && ['ArrowDown', 'ArrowUp', 'Enter', ' '].includes(e.key)) { e.preventDefault(); setOpen(true); return }
    if (!open) return
    if (e.key === 'ArrowDown') { e.preventDefault(); setActive((a) => (a + 1) % options.length) }
    if (e.key === 'ArrowUp') { e.preventDefault(); setActive((a) => (a - 1 + options.length) % options.length) }
    if (e.key === 'Enter') { e.preventDefault(); pick(options[active].value) }
  }

  const list = (
    <div role="listbox" className="menu-list">
      {options.map((o, i) => (
        <button key={o.value} type="button" role="option" aria-selected={o.value === value} className={`menu-item ${i === active ? 'is-active' : ''}`} onMouseEnter={() => setActive(i)} onClick={() => pick(o.value)}>
          {o.icon && <span className="menu-ic">{o.icon}</span>}
          <span className="menu-text">{o.label}{o.hint && <small>{o.hint}</small>}</span>
          {o.value === value && <I.check width={16} className="menu-check" />}
        </button>
      ))}
    </div>
  )

  return (
    <>
      <button ref={btn} type="button" className={`select ${open ? 'is-open' : ''} ${block ? 'select-block' : ''}`} aria-haspopup="listbox" aria-expanded={open} aria-label={label} disabled={disabled} onClick={() => setOpen(!open)} onKeyDown={onKey}>
        {current?.icon && <span className="menu-ic">{current.icon}</span>}
        <span className={`select-value ${current ? '' : 'is-placeholder'}`}>{current?.label ?? placeholder}</span>
        <I.chevron width={16} className="select-chev" />
      </button>
      {mobile
        ? <Sheet open={open} onClose={() => setOpen(false)} title={label ?? placeholder}>{list}</Sheet>
        : <Popover anchor={btn.current} open={open} onClose={() => setOpen(false)} width="anchor" className="popover-menu">{list}</Popover>}
    </>
  )
}

/* ── menu (action list) ─────────────────────────────────────── */
export function Menu({ trigger, items, align = 'end' }: { trigger: (p: { onClick: () => void; ref: React.Ref<HTMLButtonElement> }) => ReactNode; items: { label: ReactNode; icon?: ReactNode; danger?: boolean; onSelect: () => void }[]; align?: 'start' | 'end' }) {
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLButtonElement>(null)
  const mobile = useIsMobile()
  const list = (
    <div className="menu-list" role="menu">
      {items.map((it, i) => (
        <button key={i} type="button" role="menuitem" className={`menu-item ${it.danger ? 'is-danger' : ''}`} onClick={() => { setOpen(false); it.onSelect() }}>
          {it.icon && <span className="menu-ic">{it.icon}</span>}<span className="menu-text">{it.label}</span>
        </button>
      ))}
    </div>
  )
  return (
    <>
      {trigger({ onClick: () => setOpen(!open), ref })}
      {mobile ? <Sheet open={open} onClose={() => setOpen(false)}>{list}</Sheet>
        : <Popover anchor={ref.current} open={open} onClose={() => setOpen(false)} align={align} width={220} className="popover-menu">{list}</Popover>}
    </>
  )
}

/* ── dialog: centered on ≥640px, draggable bottom sheet below ── */
export function Dialog({ open, onClose, title, description, children, footer, size = 'md' }:
  { open: boolean; onClose: () => void; title?: ReactNode; description?: ReactNode; children: ReactNode; footer?: ReactNode; size?: 'sm' | 'md' | 'lg' }) {
  const mobile = useIsMobile()
  if (mobile) return <Sheet open={open} onClose={onClose} title={title} description={description} footer={footer}>{children}</Sheet>
  return <Modal open={open} onClose={onClose} title={title} description={description} footer={footer} size={size}>{children}</Modal>
}

function useEscape(open: boolean, onClose: () => void) {
  useEffect(() => {
    if (!open) return
    const h = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    addEventListener('keydown', h)
    return () => removeEventListener('keydown', h)
  }, [open, onClose])
}

type LayerProps = { open: boolean; onClose: () => void; title?: ReactNode; description?: ReactNode; children: ReactNode; footer?: ReactNode }

function Modal(props: LayerProps & { size: string }) {
  return props.open ? <ModalLayer {...props} /> : null
}

function ModalLayer({ open, onClose, title, description, children, footer, size }: LayerProps & { size: string }) {
  const ref = useRef<HTMLDivElement>(null)
  useLockScroll(true)
  useEscape(open, onClose)
  useExitGhost(ref, 220)
  const backdrop = useBackdrop(onClose)
  return createPortal(
    <div ref={ref} className="layer" {...backdrop}>
      <div className={`modal modal-${size}`} role="dialog" aria-modal>
        {title && (
          <header className="modal-head">
            <div><h2>{title}</h2>{description && <p>{description}</p>}</div>
            <button className="icon-btn" onClick={onClose} aria-label="Fechar"><I.x /></button>
          </header>
        )}
        <div className="modal-body">{children}</div>
        {footer && <footer className="modal-foot">{footer}</footer>}
      </div>
    </div>,
    document.body,
  )
}

export function Sheet(props: LayerProps) {
  return props.open ? <SheetLayer {...props} /> : null
}

function SheetLayer({ open, onClose, title, description, children, footer }: LayerProps) {
  const ref = useRef<HTMLDivElement>(null)
  const sheet = useRef<HTMLDivElement>(null)
  const [drag, setDrag] = useState(0)
  const start = useRef<number | null>(null)
  const close = useRef(onClose)
  close.current = onClose
  useLockScroll(true)
  useEscape(open, onClose)
  useExitGhost(ref, 260)
  const backdrop = useBackdrop(onClose)
  const end = () => { if (drag > 90) onClose(); setDrag(0); start.current = null }

  /*
   * Pull it down to close, from anywhere on the sheet, like the phone's own sheets: from the handle or the title at
   * any time, from the content once it is scrolled to its top (otherwise the finger scrolls the content). A long pull
   * or a quick flick closes it; a short one springs back. Fields keep their own gestures.
   */
  useEffect(() => {
    const el = sheet.current
    if (!el) return
    let y0 = 0, t0 = 0, dy = 0, pulling = false, candidate = false
    const body = () => el.querySelector<HTMLElement>(':scope > .sheet-body')
    const onStart = (e: TouchEvent) => {
      const t = e.target as HTMLElement
      candidate = e.touches.length === 1 && !t.closest('input, textarea, select, [contenteditable], [data-no-drag], .seg, .chart')
      if (!candidate) return
      // inside a list that scrolls on its own (a menu), only its top lets the sheet go
      const inBody = body()?.contains(t)
      const scroller = t.closest<HTMLElement>('.sheet-body, .menu-list')
      if (inBody && scroller && scroller.scrollTop > 0) candidate = false
      y0 = e.touches[0].clientY; t0 = performance.now(); dy = 0; pulling = false
    }
    const onMove = (e: TouchEvent) => {
      if (!candidate) return
      dy = e.touches[0].clientY - y0
      if (!pulling) {
        if (dy < -4) { candidate = false; return }   // going up: it's a scroll
        if (dy > 8) pulling = true
        else return
      }
      e.preventDefault()
      setDrag(Math.max(0, dy - 8))
    }
    const onEnd = () => {
      if (!pulling) { candidate = false; return }
      const v = dy / Math.max(1, performance.now() - t0)
      if (dy > 110 || (v > 0.55 && dy > 40)) close.current()
      setDrag(0)
      pulling = candidate = false
    }
    el.addEventListener('touchstart', onStart, { passive: true })
    el.addEventListener('touchmove', onMove, { passive: false })
    el.addEventListener('touchend', onEnd)
    el.addEventListener('touchcancel', onEnd)
    return () => { el.removeEventListener('touchstart', onStart); el.removeEventListener('touchmove', onMove); el.removeEventListener('touchend', onEnd); el.removeEventListener('touchcancel', onEnd) }
  }, [])

  return createPortal(
    <div ref={ref} className="layer layer-sheet" {...backdrop} style={drag ? { background: `color-mix(in srgb, var(--overlay) ${Math.max(30, 100 - drag / 4)}%, transparent)` } : undefined}>
      <div ref={sheet} className="sheet" role="dialog" aria-modal style={drag ? { transform: `translateY(${drag}px)`, transition: 'none' } : undefined}>
        <div className="sheet-grab" onPointerDown={(e) => { if (e.pointerType === 'touch') return; start.current = e.clientY; (e.target as HTMLElement).setPointerCapture(e.pointerId) }}
          onPointerMove={(e) => start.current != null && setDrag(Math.max(0, e.clientY - start.current))} onPointerUp={end} onPointerCancel={end}>
          <i />
        </div>
        {title && <header className="sheet-head"><h2>{title}</h2>{description && <p>{description}</p>}</header>}
        <div className="sheet-body">{children}</div>
        {footer && <footer className="sheet-foot">{footer}</footer>}
      </div>
    </div>,
    document.body,
  )
}

/* ── confirm (replaces window.confirm) ──────────────────────── */
interface ConfirmOpts { title: string; text?: ReactNode; confirm?: string; cancel?: string; danger?: boolean }
const ConfirmCtx = createContext<(o: ConfirmOpts) => Promise<boolean>>(async () => false)
export const useConfirm = () => useContext(ConfirmCtx)

export function ConfirmProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<(ConfirmOpts & { resolve: (v: boolean) => void }) | null>(null)
  const ask = useCallback((o: ConfirmOpts) => new Promise<boolean>((resolve) => setState({ ...o, resolve })), [])
  const done = (v: boolean) => { state?.resolve(v); setState(null) }
  return (
    <ConfirmCtx.Provider value={ask}>
      {children}
      <Dialog open={!!state} onClose={() => done(false)} title={state?.title} size="sm"
        footer={<><Button variant="ghost" onClick={() => done(false)}>{state?.cancel ?? 'Cancelar'}</Button><Button variant={state?.danger ? 'danger' : 'primary'} onClick={() => done(true)} autoFocus>{state?.confirm ?? 'Confirmar'}</Button></>}>
        {state?.text && <p className="muted" style={{ margin: 0 }}>{state.text}</p>}
      </Dialog>
    </ConfirmCtx.Provider>
  )
}

/* ── toasts ─────────────────────────────────────────────────── */
type ToastTone = 'ok' | 'bad' | 'info'
const ToastCtx = createContext<(msg: ReactNode, tone?: ToastTone) => void>(() => {})
export const useToast = () => useContext(ToastCtx)

export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<{ id: number; msg: ReactNode; tone: ToastTone; out?: boolean }[]>([])
  const push = useCallback((msg: ReactNode, tone: ToastTone = 'ok') => {
    const id = Date.now() + Math.random()
    setItems((x) => [...x.slice(-2), { id, msg, tone }])
    setTimeout(() => setItems((x) => x.map((t) => (t.id === id ? { ...t, out: true } : t))), 3600)
    setTimeout(() => setItems((x) => x.filter((t) => t.id !== id)), 3900)
  }, [])
  // the live region joins after the first paint: the prerendered landing is hydrated, and a portal can't be
  const [mounted, setMounted] = useState(false)
  useEffect(() => setMounted(true), [])
  return (
    <ToastCtx.Provider value={push}>
      {children}
      {mounted && createPortal(
        <div className="toasts" aria-live="polite">
          {items.map((t) => (
            <div key={t.id} className={`toast toast-${t.tone} ${t.out ? 'is-out' : ''}`}>
              <span className="toast-ic">{t.tone === 'ok' ? <I.check width={16} /> : t.tone === 'bad' ? <I.x width={16} /> : <I.sparkle width={16} />}</span>
              <span>{t.msg}</span>
            </div>
          ))}
        </div>,
        document.body,
      )}
    </ToastCtx.Provider>
  )
}

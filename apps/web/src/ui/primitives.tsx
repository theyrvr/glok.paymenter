import { useEffect, useRef, useState, type ButtonHTMLAttributes, type ReactNode, type SVGProps } from 'react'
import { I } from '../components/icons'
import { STATUS_LABEL } from '../lib/format'
import { Rise, RollNumber, Swap } from './motion'

type Variant = 'primary' | 'secondary' | 'ghost' | 'danger' | 'light'
type Size = 'sm' | 'md' | 'lg'

export function Button({ variant = 'secondary', size = 'md', loading, icon, iconRight, block, children, className = '', ...rest }:
  ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant; size?: Size; loading?: boolean; icon?: ReactNode; iconRight?: ReactNode; block?: boolean }) {
  return (
    <button className={`btn btn-${variant} btn-${size} ${block ? 'btn-block' : ''} ${loading ? 'is-loading' : ''} ${className}`} disabled={loading || rest.disabled} {...rest}>
      {loading && <span className="spin" aria-hidden />}
      {icon && <span className="btn-ic">{icon}</span>}
      {children && <span className="btn-label">{children}</span>}
      {iconRight && <span className="btn-ic">{iconRight}</span>}
    </button>
  )
}

export function ButtonLink({ href, variant = 'secondary', size = 'md', icon, iconRight, children, className = '', ...rest }:
  { href: string; variant?: Variant; size?: Size; icon?: ReactNode; iconRight?: ReactNode; children: ReactNode; className?: string; target?: string; onClick?: () => void }) {
  return (
    <a href={href} className={`btn btn-${variant} btn-${size} ${className}`} {...rest}>
      {icon && <span className="btn-ic">{icon}</span>}<span className="btn-label">{children}</span>{iconRight && <span className="btn-ic">{iconRight}</span>}
    </a>
  )
}

export const IconButton = ({ label, children, className = '', ...rest }: ButtonHTMLAttributes<HTMLButtonElement> & { label: string }) => (
  <button className={`icon-btn ${className}`} aria-label={label} title={label} {...rest}>{children}</button>
)

export function Card({ title, subtitle, actions, children, className = '', flush, as: Tag = 'section' }:
  { title?: ReactNode; subtitle?: ReactNode; actions?: ReactNode; children?: ReactNode; className?: string; flush?: boolean; as?: 'section' | 'div' }) {
  return (
    <Tag className={`card ${className}`}>
      {(title || actions) && (
        <header className="card-head">
          <div className="card-titles">{title && <h3>{title}</h3>}{subtitle && <p>{subtitle}</p>}</div>
          {actions && <div className="card-actions">{actions}</div>}
        </header>
      )}
      {children !== undefined && <div className={flush ? 'card-flush' : 'card-body'}>{children}</div>}
    </Tag>
  )
}

export type Tone = 'ok' | 'warn' | 'bad' | 'info' | 'neutral' | 'brand' | 'accent'
export const Badge = ({ tone = 'neutral', dot, children }: { tone?: Tone; dot?: boolean; children: ReactNode }) => (
  <span className={`badge badge-${tone}`}>{dot && <i className="badge-dot" />}{children}</span>
)

const STATUS_TONE: Record<string, Tone> = {
  succeeded: 'ok', requires_method: 'info', pending: 'info', processing: 'info', failed: 'bad', canceled: 'neutral', refunded: 'neutral', partially_refunded: 'warn',
}
// a status that changes on screen (live updates) swaps in place, like the landing's words
export const Status = ({ status }: { status: string }) => <Badge tone={STATUS_TONE[status] ?? 'neutral'} dot><Swap k={status}>{STATUS_LABEL[status] ?? status}</Swap></Badge>

export const Skeleton = ({ h = 14, w = '100%', r }: { h?: number | string; w?: number | string; r?: number }) => <span className="skel" style={{ height: h, width: w, borderRadius: r }} />

/**
 * A list while it loads, drawn like its rows: a line of text on the left, a short value on the right, the same
 * hairline between rows and about the same height, so the list arrives in the place its outline already held.
 */
const ROW_W = [44, 58, 36, 50, 40, 54]
export const SkeletonRows = ({ n = 3, h = 52 }: { n?: number; h?: number }) => (
  <div className="card-body skel-rows" aria-busy="true" aria-label="Carregando">
    {Array.from({ length: n }, (_, i) => (
      <div key={i} className="skel-row" style={{ minHeight: h }}>
        <span className="skel-row-main"><Skeleton h={12} w={`${ROW_W[i % ROW_W.length]}%`} />{h >= 48 && <Skeleton h={10} w={`${ROW_W[(i + 3) % ROW_W.length] - 14}%`} />}</span>
        <Skeleton h={12} w={64} />
      </div>
    ))}
  </div>
)

/** A card of label/value lines while it loads (details of a payment, a subscription) */
export const SkeletonCard = ({ rows = 3, wide }: { rows?: number; wide?: boolean }) => (
  <section className="card" aria-hidden>
    <header className="card-head"><Skeleton h={14} w={wide ? 160 : 110} /></header>
    <div className="card-body skel-kv">{Array.from({ length: rows }, (_, i) => <div key={i}><Skeleton h={12} w={70 + (i % 3) * 18} /><Skeleton h={12} w={90 + ((i + 1) % 3) * 24} /></div>)}</div>
  </section>
)

/** The page of one payment or subscription while it loads: back link, amount and status, actions, two columns of cards */
export const SkeletonDetail = () => (
  <div className="stack" aria-busy="true" aria-label="Carregando">
    <Skeleton h={14} w={96} />
    <div className="pay-hero">
      <div className="row" style={{ gap: 12 }}><Skeleton h={38} w={190} r={10} /><Skeleton h={22} w={74} r={99} /></div>
      <div className="row" style={{ gap: 14 }}><Skeleton h={12} w={56} /><Skeleton h={12} w={110} /><Skeleton h={12} w={96} /></div>
      <div className="row" style={{ gap: 8 }}><Skeleton h={40} w={112} r={10} /><Skeleton h={40} w={128} r={10} /></div>
    </div>
    <div className="grid grid-main">
      <div className="stack"><SkeletonCard rows={2} wide /><SkeletonCard rows={4} /></div>
      <div className="stack"><SkeletonCard rows={4} /><SkeletonCard rows={3} /></div>
    </div>
  </div>
)

export const Spinner = () => <span className="spin" aria-label="Carregando" />

export function Empty({ icon, title, text, action }: { icon?: ReactNode; title: string; text?: string; action?: ReactNode }) {
  return (
    <div className="empty">
      {icon && <div className="empty-ic">{icon}</div>}
      <h4>{title}</h4>
      {text && <p>{text}</p>}
      {action && <div className="empty-action">{action}</div>}
    </div>
  )
}

/** A person (round) or a company (`square`, the same tile as the SuyPay symbol): the picture, or the first letter */
export const Avatar = ({ src, name, size = 28, square }: { src?: string | null; name?: string | null; size?: number; square?: boolean }) =>
  src ? <img className={`avatar ${square ? 'avatar-sq' : ''}`} src={src} alt="" width={size} height={size} style={{ width: size, height: size }} />
    : <span className={`avatar avatar-fallback ${square ? 'avatar-sq' : ''}`} style={{ width: size, height: size, fontSize: size * .42 }}>{(name ?? '?').slice(0, 1).toUpperCase()}</span>

export const Kbd = ({ children }: { children: ReactNode }) => <kbd className="kbd">{children}</kbd>

export function Copy({ text, label, className = '' }: { text: string; label?: ReactNode; className?: string }) {
  const [ok, setOk] = useState(false)
  return (
    <button type="button" className={`copy ${ok ? 'is-ok' : ''} ${className}`} onClick={(e) => { e.stopPropagation(); navigator.clipboard?.writeText(text); setOk(true); setTimeout(() => setOk(false), 1400) }} aria-label="Copiar">
      {label && <span className="copy-label">{label}</span>}
      <span className="copy-ic">{ok ? <I.check width={14} height={14} /> : <I.copy width={14} height={14} />}</span>
    </button>
  )
}

export function PageHeader({ title, subtitle, actions }: { title: ReactNode; subtitle?: ReactNode; actions?: ReactNode }) {
  return (
    <div className="page-head">
      <div className="page-titles">{typeof title === 'string' ? <Rise as="h1" text={title} /> : <h1>{title}</h1>}{subtitle && <p>{subtitle}</p>}</div>
      {actions && <div className="page-actions">{actions}</div>}
    </div>
  )
}

// The icon only repeats what the tone says, so it comes from the tone and never from the content
const NOTICE_ICON: Record<Tone, (p: SVGProps<SVGSVGElement>) => ReactNode> = {
  ok: I.checkCircle, warn: I.alert, bad: I.xCircle, info: I.info, neutral: I.info, brand: I.info, accent: I.checkCircle,
}

/** Text first; the icon sits in the top-right corner so no empty column runs down the left. */
export function Notice({ tone = 'info', icon, children, action }: { tone?: Tone; icon?: ReactNode; children: ReactNode; action?: ReactNode }) {
  const Ic = NOTICE_ICON[tone]
  return (
    <div className={`notice notice-${tone}`} role={tone === 'bad' || tone === 'warn' ? 'alert' : 'status'}>
      <div className="notice-body">{children}</div>
      {action && <div className="notice-action">{action}</div>}
      <span className="notice-ic" aria-hidden>{icon ?? <Ic />}</span>
    </div>
  )
}

/** A stat tile number: rolls up like an odometer (ui/motion.tsx) and rolls again when the value changes. */
export const CountUp = RollNumber

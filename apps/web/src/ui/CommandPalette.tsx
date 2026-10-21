import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { useAppNavigate as useNavigate } from '../lib/router'
import { I } from '../components/icons'
import { api } from '../lib/api'
import { money } from '../lib/format'
import { Kbd } from './primitives'
import { useBackdrop, useExitGhost } from './overlay'

export interface Command { id: string; label: string; group: string; icon?: ReactNode; hint?: ReactNode; run: () => void; keywords?: string }

export function CommandPalette({ open, onClose, commands }: { open: boolean; onClose: () => void; commands: Command[] }) {
  const [q, setQ] = useState('')
  const [active, setActive] = useState(0)
  const [found, setFound] = useState<Command[]>([])
  const input = useRef<HTMLInputElement>(null)
  const nav = useNavigate()

  useEffect(() => { if (open) { setQ(''); setActive(0); setTimeout(() => input.current?.focus(), 10) } }, [open])

  // live payment search
  useEffect(() => {
    if (!open || q.trim().length < 2) { setFound((f) => (f.length ? [] : f)); return }
    const t = setTimeout(async () => {
      try {
        const r = await api(`/v1/payments?limit=5&q=${encodeURIComponent(q.trim())}`)
        setFound(r.data.map((p: any) => ({
          id: p.id, group: 'Pagamentos', label: `${money(p.amount)} · ${p.customer?.name ?? ''}`, hint: p.description ?? p.id.slice(0, 14),
          icon: <I.card />, run: () => nav(`/app/payments/${p.id}`),
        })))
      } catch { setFound([]) }
    }, 180)
    return () => clearTimeout(t)
  }, [q, open, nav])

  const list = useMemo(() => {
    const n = q.trim().toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
    const filtered = n ? commands.filter((c) => `${c.label} ${c.keywords ?? ''}`.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').includes(n)) : commands
    return [...found, ...filtered]
  }, [q, commands, found])

  useEffect(() => setActive(0), [q])
  const layer = useRef<HTMLDivElement>(null)
  useExitGhost(layer, 220, open)
  const backdrop = useBackdrop(onClose)
  if (!open) return null
  const run = (c: Command) => { onClose(); c.run() }

  return createPortal(
    <div ref={layer} className="layer" {...backdrop} onKeyDown={(e) => {
      if (e.key === 'Escape') onClose()
      if (e.key === 'ArrowDown') { e.preventDefault(); setActive((a) => Math.min(list.length - 1, a + 1)) }
      if (e.key === 'ArrowUp') { e.preventDefault(); setActive((a) => Math.max(0, a - 1)) }
      if (e.key === 'Enter' && list[active]) run(list[active])
    }}>
      <div className="cmdk" role="dialog" aria-label="Buscar">
        <div className="cmdk-input"><I.search /><input ref={input} value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar pagamentos, páginas ou ações…" /><Kbd>esc</Kbd></div>
        <div className="cmdk-list">
          {list.length === 0 && <div className="empty" style={{ padding: 32 }}><p>Nada encontrado para “{q}”.</p></div>}
          {list.map((c, i) => (
            <div key={c.id}>
              {(i === 0 || list[i - 1].group !== c.group) && <div className="cmdk-group">{c.group}</div>}
              <button type="button" className={`menu-item ${i === active ? 'is-active' : ''}`} onMouseEnter={() => setActive(i)} onClick={() => run(c)}>
                {c.icon && <span className="menu-ic">{c.icon}</span>}
                <span className="menu-text">{c.label}{c.hint && <small>{c.hint}</small>}</span>
                {i === active && <I.arrow width={14} className="menu-check" />}
              </button>
            </div>
          ))}
        </div>
      </div>
    </div>,
    document.body,
  )
}

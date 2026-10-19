import type { ReactNode } from 'react'

export interface Column<T> {
  key: string
  label: ReactNode
  render: (row: T) => ReactNode
  align?: 'right'
  /** On mobile: 'title' = card headline, 'meta' = right of headline, 'hide' = omitted, default = label/value row */
  mobile?: 'title' | 'meta' | 'sub' | 'hide'
  width?: number | string
}

/** Table on ≥940px, stacked tappable cards below. */
/** `card` replaces the generic phone card when the list has a better one-line shape (payments). */
export function DataList<T>({ rows, columns, onRow, rowKey, dense, card, cardAction, fresh }: { rows: T[]; columns: Column<T>[]; onRow?: (r: T) => void; rowKey: (r: T) => string; dense?: boolean; card?: (r: T) => ReactNode; cardAction?: (r: T) => ReactNode; /** keys of rows that just changed (useFreshRows) */ fresh?: Set<string> }) {
  const title = columns.find((c) => c.mobile === 'title')
  const meta = columns.find((c) => c.mobile === 'meta')
  const subs = columns.filter((c) => c.mobile === 'sub')
  const rest = columns.filter((c) => !c.mobile)
  return (
    <>
      <div className="dl-table">
        <table className={`table ${dense ? 'is-dense' : ''}`}>
          <thead><tr>{columns.map((c) => <th key={c.key} className={c.align === 'right' ? 'r' : ''} style={{ width: c.width }}>{c.label}</th>)}</tr></thead>
          <tbody>
            {rows.map((r) => (
              <tr key={rowKey(r)} className={`${onRow ? 'is-click' : ''} ${fresh?.has(rowKey(r)) ? 'is-fresh' : ''}`} onClick={onRow && (() => onRow(r))} tabIndex={onRow ? 0 : undefined} onKeyDown={onRow && ((e) => e.key === 'Enter' && onRow(r))}>
                {columns.map((c) => <td key={c.key} className={c.align === 'right' ? 'r' : ''}>{c.render(r)}</td>)}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <ul className="dl-cards">
        {rows.map((r) => (
          <li key={rowKey(r)} className={fresh?.has(rowKey(r)) ? 'is-fresh' : undefined}>
            <button type="button" className="dl-card" onClick={onRow && (() => onRow(r))} disabled={!onRow}>
              {card ? card(r) : <>
              <div className="dl-card-top">
                <div className="dl-card-title">{title?.render(r)}</div>
                {meta && <div className="dl-card-meta">{meta.render(r)}</div>}
              </div>
              {subs.length > 0 && <div className="dl-card-sub">{subs.map((c) => <span key={c.key}>{c.render(r)}</span>)}</div>}
              {rest.length > 0 && (
                <dl className="dl-card-rows">
                  {rest.map((c) => <div key={c.key}><dt>{c.label}</dt><dd>{c.render(r)}</dd></div>)}
                </dl>
              )}
              </>}
            </button>
            {cardAction?.(r)}
          </li>
        ))}
      </ul>
    </>
  )
}

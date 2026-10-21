import { sql } from './db.js'
import { badRequest } from './errors.js'

/*
 * Every list of the API pages the same way: `limit` (how many, 1 to 100) and either `page` (1, 2, 3...) or
 * `starting_after` (the id of the last item seen, for walking a list that keeps growing). Anything else is refused
 * instead of silently turned into a default: a typo must not become "the whole table".
 */
export type Page = { limit: number; page: number; offset: number; after: string | null }

const MAX_PAGE = 1000 // deeper than this, filter or walk with starting_after: big offsets make Postgres read and drop rows

export function pageOf(q: Record<string, string | undefined>, { def = 25, max = 100 } = {}): Page {
  const int = (name: string, v: string | undefined, min: number, top: number, fallback: number) => {
    if (v === undefined || v === '') return fallback
    if (!/^\d{1,6}$/.test(v) || Number(v) < min || Number(v) > top) throw badRequest(`“${name}” vai de ${min} a ${top}.`, name)
    return Number(v)
  }
  const limit = int('limit', q.limit, 1, max, def)
  const page = int('page', q.page, 1, MAX_PAGE, 1)
  const after = q.starting_after?.trim() || null
  if (after && q.page) throw badRequest('Use page ou starting_after, não os dois.', 'page')
  if (after && !/^[a-z]{2,6}_[A-Za-z0-9]{6,40}$/.test(after)) throw badRequest('“starting_after” é o id do último item da página anterior.', 'starting_after')
  return { limit, page, offset: after ? 0 : (page - 1) * limit, after }
}

/**
 * Rows after the cursor, newest first. Ties on created_at are broken by id, so no item is skipped or repeated
 * between pages. `table` is the real table, `alias` how the query names it.
 */
export function keyset(p: Page, table: string, alias?: string) {
  if (!p.after) return sql``
  const col = (c: string) => sql.unsafe(alias ? `${alias}.${c}` : c)
  return sql`and (${col('created_at')}, ${col('id')}) < (select created_at, id from ${sql(table)} where id = ${p.after})`
}

/** The page asked for (`limit + 1` rows were read, so `has_more` needs no count) */
export function listOf<T, R>(rows: readonly T[], p: Page, map: (row: T) => R) {
  const data = rows.slice(0, p.limit).map(map)
  const hasMore = rows.length > p.limit
  return { object: 'list' as const, data, has_more: hasMore, page: p.after ? null : p.page, limit: p.limit, next_page: hasMore && !p.after ? p.page + 1 : null }
}

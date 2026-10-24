import { z } from 'zod'
import { sql } from '../lib/db.js'
import { badRequest } from '../lib/errors.js'
import { getProvider, type SplitPart } from '../providers/index.js'
import type { AccountRow, Mode } from './routing.js'

// Kept apart from subaccounts.ts so payments.ts can use it without an import cycle
export const splitsSchema = z.array(z.object({
  subaccount_id: z.string().min(1),
  /** Cents of the gross amount */
  amount: z.number().int().positive().optional(),
  /** Of the gross amount, up to two decimals */
  percentage: z.number().positive().max(99.99).multipleOf(0.01).optional(),
}).refine((p) => p.amount == null || p.percentage == null, 'Em cada parte, envie amount (centavos) ou percentage, não os dois.'))
  .min(1).max(20)
  .refine((parts) => new Set(parts.map((p) => p.subaccount_id)).size === parts.length, 'Cada subconta aparece uma vez só em splits.')

export type StoredSplit = { subaccount_id: string; amount: number }

/**
 * Turn the requested parts into cents and check them against the subaccounts. All of them must live in the same
 * connected account (the payment then goes through it), be usable, and leave the main account something.
 */
export async function resolveSplits(orgId: string, mode: Mode, amount: number, parts: z.infer<typeof splitsSchema>) {
  const rows = await sql`select * from subaccounts where org_id = ${orgId} and id in ${sql(parts.map((p) => p.subaccount_id))}`
  const byId = new Map(rows.map((r) => [r.id, r]))
  const stored: StoredSplit[] = []
  for (const p of parts) {
    const s = byId.get(p.subaccount_id)
    if (!s || s.mode !== mode) throw badRequest(`Não encontramos a subconta ${p.subaccount_id} no modo ${mode === 'live' ? 'real' : 'de teste'}.`, 'splits')
    if (['refused', 'blocked', 'inactive'].includes(s.status)) throw badRequest(`A subconta ${s.name} não pode receber (${s.status === 'refused' ? 'recusada' : s.status === 'blocked' ? 'bloqueada' : 'inativa'}).`, 'splits')
    stored.push({ subaccount_id: s.id, amount: p.amount ?? (p.percentage != null ? Math.floor((amount * p.percentage) / 100) : 0) })
  }
  const accounts = new Set(rows.map((r) => r.provider_account_id))
  if (accounts.size !== 1 || !rows[0].provider_account_id) throw badRequest('Todas as subcontas de um pagamento precisam ser da mesma conta conectada.', 'splits')
  const accountId = rows[0].provider_account_id as string
  const [account] = await sql<AccountRow[]>`select * from provider_accounts where id = ${accountId}`
  const adapter = getProvider(account.provider)
  if (!adapter.split) throw badRequest(`${adapter.name} não divide pagamentos.`, 'splits')
  if (adapter.split.whole) {
    // Some providers create the whole sale inside one subaccount rather than splitting it.
    if (stored.length !== 1) throw badRequest(`${adapter.name} não divide uma venda: ela cria a cobrança inteira dentro de uma subconta. Envie uma subconta só, sem amount.`, 'splits')
    if (parts[0].amount != null && parts[0].amount !== amount) throw badRequest(`Na ${adapter.name} a subconta recebe o valor inteiro: envie a parte sem amount (ou com o valor total).`, 'splits')
    if (parts[0].percentage != null) throw badRequest(`Na ${adapter.name} a subconta recebe o valor inteiro: não envie percentage.`, 'splits')
    return { account, adapter, splits: [{ subaccount_id: stored[0].subaccount_id, amount }], whole: true }
  }
  if (parts.some((p) => p.amount == null && p.percentage == null)) throw badRequest('Em cada parte, envie amount (centavos) ou percentage.', 'splits')
  if (stored.length > adapter.split.maxParts) throw badRequest(`${adapter.name} divide um pagamento em até ${adapter.split.maxParts} subcontas.`, 'splits')
  const total = stored.reduce((t, p) => t + p.amount, 0)
  if (stored.some((p) => p.amount < 1)) throw badRequest('Cada parte precisa ser de pelo menos R$ 0,01.', 'splits')
  if (total >= amount) throw badRequest('A soma das partes precisa ser menor que o valor do pagamento: a conta principal fica com o resto e paga as taxas.', 'splits')
  return { account, adapter, splits: stored, whole: false }
}

/** The parts as the provider knows them (split_ref), for the adapter call */
export async function splitParts(splits: StoredSplit[] | null | undefined): Promise<SplitPart[] | undefined> {
  if (!splits?.length) return undefined
  const rows = await sql`select id, split_ref from subaccounts where id in ${sql(splits.map((p) => p.subaccount_id))}`
  const ref = new Map(rows.map((r) => [r.id, r.split_ref as string]))
  return splits.map((p) => {
    const splitRef = ref.get(p.subaccount_id)
    if (!splitRef) throw badRequest(`A subconta ${p.subaccount_id} não existe mais.`, 'splits')
    return { splitRef, amount: p.amount }
  })
}

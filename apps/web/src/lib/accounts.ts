import { useApi } from './useApi'
import { useSession } from './session'
import type { Need } from '../pages/app/CustomerFields'
import { providerName } from '../ui'

/** Connected accounts of the current mode joined with what each provider can do. */
export function useAccounts() {
  const s = useSession()
  const { data: catalog } = useApi('/v1/providers')
  const { data: accounts } = useApi('/v1/provider-accounts')
  const env = s.mode === 'live' ? 'production' : 'sandbox'
  const list = (accounts?.data ?? [])
    .filter((a: any) => a.environment === env && a.enabled)
    .map((a: any) => ({ ...a, caps: catalog?.data?.find((c: any) => c.id === a.provider)?.capabilities ?? {} }))
  return { ready: !!catalog && !!accounts, list }
}

const NEED_LABEL: Record<Need, string> = { document: 'CPF ou CNPJ', email: 'e-mail', phone: 'celular', address: 'endereço' }

/**
 * For a method: fields every account needs (required) and fields only some need (hint naming who).
 * A sale skips accounts whose data is missing, so a hint is "without this, it won't go through X".
 */
export function requirements(list: any[], method: string, pixDueDate = false) {
  const able = list.filter((a) => a.methods.includes(method))
  const needs = (a: any): Need[] => [...new Set<Need>([
    ...(a.caps?.requires?.[method] ?? []),
    ...(pixDueDate && method === 'pix' ? a.caps?.pix_due_date_requires ?? [] : []),
  ])]
  const all: Need[] = (['document', 'email', 'phone', 'address'] as Need[]).filter((n) =>
    able.length > 0 && (pixDueDate ? able.some((a) => needs(a).includes(n)) : able.every((a) => needs(a).includes(n))))
  const hints: Partial<Record<Need, string>> = {}
  for (const n of ['document', 'email', 'phone', 'address'] as Need[]) {
    if (all.includes(n)) continue
    const who = [...new Set(able.filter((a) => needs(a).includes(n)).map((a) => providerName(a.provider)))]
    if (who.length) hints[n] = `Sem ${NEED_LABEL[n]}, a venda não passa ${who.length > 1 ? 'por ' + who.join(' e ') : `pela conta ${who[0]}`}.`
  }
  const maxInstallments = Math.max(1, ...able.map((a) => a.caps?.max_installments ?? 1))
  return { able, required: all, hints, maxInstallments }
}

/**
 * The providers that can do something, read from what each one declares (server/providers, `capabilities`), never
 * a list typed by hand: a provider added later shows up by itself, and no screen names only one of them.
 * `cap` picks the capability; the SuyPay test account is left out (it does everything).
 */
export function useProvidersWith(cap: (caps: any) => unknown) {
  const { data: catalog } = useApi('/v1/providers')
  const names = (catalog?.data ?? []).filter((p: any) => p.id !== 'sandbox' && cap(p.capabilities ?? {})).map((p: any) => providerName(p.id) as string)
  return { ready: !!catalog, names, text: listText(names) }
}

/** "A, B e C" */
export const listText = (items: string[]) => (items.length < 2 ? items.join('') : `${items.slice(0, -1).join(', ')} e ${items.at(-1)}`)

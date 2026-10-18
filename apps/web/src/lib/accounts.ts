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
export function requirements(list: any[], method: string) {
  const able = list.filter((a) => a.methods.includes(method))
  const needs = (a: any): Need[] => a.caps?.requires?.[method] ?? []
  const all: Need[] = (['document', 'email', 'phone', 'address'] as Need[]).filter((n) => able.length > 0 && able.every((a) => needs(a).includes(n)))
  const hints: Partial<Record<Need, string>> = {}
  for (const n of ['document', 'email', 'phone', 'address'] as Need[]) {
    if (all.includes(n)) continue
    const who = [...new Set(able.filter((a) => needs(a).includes(n)).map((a) => providerName(a.provider)))]
    if (who.length) hints[n] = `Sem ${NEED_LABEL[n]}, a venda não passa ${who.length > 1 ? 'por ' + who.join(' e ') : `pela conta ${who[0]}`}.`
  }
  const maxInstallments = Math.max(1, ...able.map((a) => a.caps?.max_installments ?? 1))
  return { able, required: all, hints, maxInstallments }
}

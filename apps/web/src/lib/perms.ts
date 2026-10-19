import { useSession } from './session'

/**
 * Who can do what in a company. The same table as the server (server/auth.ts ROLE_PERMS): the server is what
 * protects, this only decides what the panel shows.
 */
export type Role = 'owner' | 'admin' | 'developer' | 'finance' | 'member' | 'viewer'
export type Permission =
  | 'self' | 'payments.read' | 'charges.create' | 'payments.create' | 'payments.refund' | 'disputes.respond' | 'payouts.read'
  | 'payouts.create' | 'payouts.settings' | 'subaccounts.manage' | 'accounts.manage' | 'reconciliation.run' | 'developers.read'
  | 'developers.manage' | 'apps.authorize' | 'team.manage' | 'org.manage'

const ALL: Permission[] = [
  'self', 'payments.read', 'charges.create', 'payments.create', 'payments.refund', 'disputes.respond', 'payouts.read', 'payouts.create',
  'payouts.settings', 'subaccounts.manage', 'accounts.manage', 'reconciliation.run', 'developers.read', 'developers.manage', 'apps.authorize', 'team.manage', 'org.manage',
]
const SELL: Permission[] = ['self', 'payments.read', 'charges.create', 'payments.create']

export const ROLE_PERMS: Record<Role, Permission[]> = {
  owner: ALL,
  admin: ALL.filter((p) => p !== 'payouts.settings'),
  developer: [...SELL, 'developers.read', 'developers.manage'],
  finance: [...SELL, 'payments.refund', 'disputes.respond', 'payouts.read', 'payouts.create', 'subaccounts.manage', 'reconciliation.run'],
  member: SELL,
  viewer: ['self', 'payments.read', 'payouts.read'],
}

export const ROLES: { value: Role; label: string; detail: string }[] = [
  { value: 'owner', label: 'Dona', detail: 'Tudo, inclusive as chaves Pix que recebem saques. Uma por empresa: só muda por transferência.' },
  { value: 'admin', label: 'Admin', detail: 'Tudo, menos as regras de saque da dona. Convida pessoas e autoriza apps.' },
  { value: 'finance', label: 'Financeiro', detail: 'Vende, devolve, responde contestações e faz saques para as chaves salvas.' },
  { value: 'developer', label: 'Desenvolvedor', detail: 'Chaves de API, webhooks, eventos e apps OAuth. Vende, mas não mexe em dinheiro.' },
  { value: 'member', label: 'Vendedor', detail: 'Cria cobranças e acompanha as vendas.' },
  { value: 'viewer', label: 'Leitura', detail: 'Só vê vendas, saques e subcontas. Não muda nada.' },
]
export const roleLabel = (r: string | null | undefined) => ROLES.find((x) => x.value === r)?.label ?? 'Membro'

export const can = (role: string | null | undefined, p: Permission) => (ROLE_PERMS[role as Role] ?? []).includes(p)

/** can('payouts.read') for the company open now */
export function useCan() {
  const s = useSession()
  return (p: Permission) => can(s.org?.role, p)
}

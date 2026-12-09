/**
 * Planos vendidos pela própria Sarah — fonte única para servidor, painel e site.
 *
 * Este módulo é intencionalmente puro: sem banco, sem env, sem HTTP. O servidor
 * usa os helpers para cobrar e liberar recursos; o painel e o site usam os mesmos
 * dados para apresentar preço, descrição e benefícios. Nunca duplique esses
 * valores em componentes.
 *
 * O plano controla o acesso à plataforma. Ele NÃO inclui as tarifas de
 * processamento cobradas pelas contas conectadas.
 */

export type BillingPlan = 'impulso' | 'fluxo' | 'escala'
export type BillingInterval = 'monthly' | 'annual'
export type BillingFeature =
  | 'payments'
  | 'connections'
  | 'routing'
  | 'recurring'
  | 'webhooks'
  | 'integrations'
  | 'reconciliation'
  | 'subaccounts'
  | 'oauth'
  | 'protection'

export type Plan = {
  id: BillingPlan
  name: string
  /** Centavos por um ciclo mensal. */
  amount: number
  description: string
  features: readonly string[]
  featured?: boolean
}

/** Ordem comercial dos planos; a mesma no site, no painel e no admin. */
export const BILLING_PLAN_ORDER = ['impulso', 'fluxo', 'escala'] as const satisfies readonly BillingPlan[]
export const BILLING_INTERVAL_ORDER = ['monthly', 'annual'] as const satisfies readonly BillingInterval[]

export const BILLING_PLANS: Record<BillingPlan, Plan> = {
  impulso: {
    id: 'impulso',
    name: 'Impulso',
    amount: 10_000,
    description: 'Para começar a receber com clareza.',
    features: [
      'Cobranças por Pix, cartão e boleto',
      'Links de pagamento e clientes',
      'Contas conectadas e painel de vendas',
    ],
  },
  fluxo: {
    id: 'fluxo',
    name: 'Fluxo',
    amount: 25_000,
    description: 'Para quem já vende todos os dias.',
    featured: true,
    features: [
      'Tudo do Impulso',
      'Assinaturas no cartão e roteamento',
      'Webhooks, integrações e conferência',
    ],
  },
  escala: {
    id: 'escala',
    name: 'Escala',
    amount: 50_000,
    description: 'Para uma operação que não pode parar.',
    features: [
      'Tudo do Fluxo',
      'Subcontas, split e apps OAuth',
      'Proteção avançada e automações',
    ],
  },
}

/** O que cada plano libera no produto. Os rótulos abaixo são os mesmos no site. */
export const BILLING_FEATURES: Record<BillingFeature, { label: string; detail: string }> = {
  payments: { label: 'Cobranças', detail: 'Pix, boleto, cartão e links de pagamento' },
  connections: { label: 'Contas conectadas', detail: 'Use várias contas ao mesmo tempo' },
  routing: { label: 'Roteamento', detail: 'Escolha a conta por taxa, regra ou disponibilidade' },
  recurring: { label: 'Assinaturas', detail: 'Pix Automático e recorrência no cartão' },
  webhooks: { label: 'Webhooks', detail: 'Avisos normalizados com assinatura' },
  integrations: { label: 'Integrações', detail: 'UTMs, pixels e ferramentas de marketing' },
  reconciliation: { label: 'Conferência', detail: 'Comparação diária com cada conta' },
  subaccounts: { label: 'Subcontas e split', detail: 'Divisão com vendedores e parceiros' },
  oauth: { label: 'Apps OAuth', detail: 'Apps autorizados por várias empresas' },
  protection: { label: 'Proteção', detail: 'Limites, bloqueios e sinais de risco' },
}

const FEATURES: Record<BillingPlan, readonly BillingFeature[]> = {
  impulso: ['payments', 'connections'],
  fluxo: ['payments', 'connections', 'routing', 'recurring', 'webhooks', 'integrations', 'reconciliation'],
  escala: ['payments', 'connections', 'routing', 'recurring', 'webhooks', 'integrations', 'reconciliation', 'subaccounts', 'oauth', 'protection'],
}

export const BILLING_INTERVALS = {
  monthly: { cycle: 'MONTHLY', label: 'Mensal', unit: 'mês', multiplier: 1 },
  annual: { cycle: 'YEARLY', label: 'Anual', unit: 'ano', multiplier: 12 },
} as const

export const isBillingPlan = (value: string): value is BillingPlan => Object.hasOwn(BILLING_PLANS, value)
export const isBillingInterval = (value: string): value is BillingInterval => Object.hasOwn(BILLING_INTERVALS, value)
export const planIncludes = (plan: BillingPlan, feature: BillingFeature) => FEATURES[plan].includes(feature)
export const planFeatures = (plan: BillingPlan): readonly BillingFeature[] => FEATURES[plan]
export const billingAmount = (plan: BillingPlan, interval: BillingInterval) => BILLING_PLANS[plan].amount * BILLING_INTERVALS[interval].multiplier
export const billingIntervalLabel = (interval: BillingInterval) => BILLING_INTERVALS[interval].label
export const billingIntervalUnit = (interval: BillingInterval) => BILLING_INTERVALS[interval].unit
export const billingProviderCycle = (interval: BillingInterval) => BILLING_INTERVALS[interval].cycle

import { env } from '../env.js'
import type { Mode } from './routing.js'
import { WALLET_BAAS_PAUSED } from './payment-availability.js'

export function walletBaasConfiguration(mode: Mode) {
  const config = env.WALLET_ASAAS
  const sealUrl = env.WALLET_ASAAS_SEAL_URL
  if (!config) return { config, sealUrl, reasons: ['A abertura de conta no Asaas ainda não está disponível.'] }
  const production = config.environment === 'production'
  if (production !== (mode === 'live')) {
    return { config, sealUrl, reasons: [`A Carteira está configurada no modo ${production ? 'real' : 'de teste'}.`] }
  }

  const reasons: string[] = WALLET_BAAS_PAUSED ? ['A abertura da Carteira está temporariamente indisponível.'] : []
  if (!config.baasEnabled) reasons.push('A operação BaaS da Carteira ainda não está habilitada.')
  if (!config.operationReady) reasons.push('A homologação operacional da Carteira ainda não foi confirmada.')
  if (production && !config.disclosureUrl) reasons.push('Falta configurar a página com as condições e os avisos exigidos pelo Asaas.')
  if (production && !sealUrl) reasons.push('Falta configurar o selo oficial da Carteira fornecido pelo Asaas.')
  return { config, sealUrl, reasons }
}

export function walletBaasReadiness(mode: Mode) {
  const { config, sealUrl, reasons } = walletBaasConfiguration(mode)
  return {
    ready: !!config && reasons.length === 0,
    baas_configured: !!config,
    operation_ready: !!config?.operationReady && !!config?.baasEnabled,
    disclosure_url: config?.disclosureUrl ?? null,
    seal_url: sealUrl,
    reasons,
  }
}

/** A connected Asaas account is separate from the BaaS route. */
export function isWalletPayment(payment: { wallet_id?: string | null; wallet_route_id?: string | null }) {
  return !!(payment.wallet_id || payment.wallet_route_id)
}

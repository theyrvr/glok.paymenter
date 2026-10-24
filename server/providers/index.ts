import { abacatepay } from './abacatepay.js'
import { appmax } from './appmax.js'
import { asaas } from './asaas.js'
import { efi } from './efi.js'
import { inter } from './inter.js'
import { mercadopago } from './mercadopago.js'
import { pagarme } from './pagarme.js'
import { pagbank } from './pagbank.js'
import { sandbox } from './sandbox.js'
import { stripe } from './stripe.js'
import { woovi } from './woovi.js'
import type { ProviderAdapter } from './types.js'

export const providers: Record<string, ProviderAdapter> = {
  mercadopago, asaas, efi, stripe, pagarme, pagbank, appmax, woovi, inter, abacatepay, sandbox,
}

export function getProvider(id: string): ProviderAdapter {
  const p = providers[id]
  if (!p) throw new Error(`Unknown provider ${id}`)
  return p
}

export * from './types.js'

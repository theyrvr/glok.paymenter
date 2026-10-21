import { abacatepay } from './abacatepay.js'
import { appmax } from './appmax.js'
import { clownpay } from './clownpay.js'
import { asaas } from './asaas.js'
import { efi } from './efi.js'
import { evopay } from './evopay.js'
import { inter } from './inter.js'
import { invictuspay } from './invictuspay.js'
import { kavropay } from './kavropay.js'
import { mercadopago } from './mercadopago.js'
import { pagarme } from './pagarme.js'
import { pagbank } from './pagbank.js'
import { pagmaster } from './pagmaster.js'
import { rivoopay } from './rivoopay.js'
import { sandbox } from './sandbox.js'
import { stripe } from './stripe.js'
import { tribopay } from './tribopay.js'
import { woovi } from './woovi.js'
import { wyvipay } from './wyvipay.js'
import type { ProviderAdapter } from './types.js'

export const providers: Record<string, ProviderAdapter> = {
  mercadopago, asaas, efi, stripe, pagarme, pagbank, appmax, woovi, evopay, inter, wyvipay, pagmaster, clownpay, invictuspay, tribopay, rivoopay, abacatepay, kavropay, sandbox,
}

export function getProvider(id: string): ProviderAdapter {
  const p = providers[id]
  if (!p) throw new Error(`Unknown provider ${id}`)
  return p
}

export * from './types.js'

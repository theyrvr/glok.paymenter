import { appmax } from './appmax.js'
import { asaas } from './asaas.js'
import { efi } from './efi.js'
import { evopay } from './evopay.js'
import { inter } from './inter.js'
import { mercadopago } from './mercadopago.js'
import { sandbox } from './sandbox.js'
import { stripe } from './stripe.js'
import { woovi } from './woovi.js'
import type { ProviderAdapter } from './types.js'

export const providers: Record<string, ProviderAdapter> = { mercadopago, asaas, efi, stripe, appmax, woovi, evopay, inter, sandbox }

export function getProvider(id: string): ProviderAdapter {
  const p = providers[id]
  if (!p) throw new Error(`Unknown provider ${id}`)
  return p
}

export * from './types.js'

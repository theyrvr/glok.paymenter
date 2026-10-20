import { Hono } from 'hono'
import { actorOf, type AppEnv } from '../auth.js'
import { z } from 'zod'
import { env } from '../env.js'
import { ApiError } from '../lib/errors.js'
import { setAllowedOrigins, vaultConfigured, vaultMerchant, vaultPublicConfig, VaultError } from '../lib/vault.js'
import { body } from '../lib/validate.js'
import { cardDetail, createCard, createCardSchema, listCards, removeCard } from '../services/cards.js'
import { envForMode } from '../services/routing.js'

// ── Cartões salvos no cofre ───────────────────────────────────
export const cardRoutes = new Hono<AppEnv>()

/** What the card fields on the merchant's page need: the vault and SuyPay's public key for this mode */
cardRoutes.get('/cards/config', async (c) => {
  const a = c.get('auth')
  return c.json({ object: 'card_config', mode: a.mode, vault: await vaultPublicConfig(envForMode(a.mode), vaultMerchant(a.orgId, a.mode)) })
})

const originsSchema = z.object({
  allowed_origins: z.array(z.string().trim().transform((o, ctx) => {
    try {
      const u = new URL(o)
      if (u.protocol === 'https:' || u.hostname === 'localhost' || u.hostname.endsWith('.localhost')) return u.origin
    } catch { /* below */ }
    ctx.addIssue({ code: 'custom', message: `“${o}” não é um site. Use só o começo do endereço, como https://loja.com.br.` })
    return z.NEVER
  })).max(19, 'No máximo 19 sites.'),
}).strict()

/** Sites allowed to show the card fields. SuyPay's payment page always stays on the list, so links keep working. */
cardRoutes.patch('/cards/config', async (c) => {
  const a = c.get('auth')
  const input = await body(c, originsSchema)
  const vaultEnv = envForMode(a.mode)
  if (!vaultConfigured(vaultEnv)) throw new ApiError(400, 'invalid_request', 'O cofre de cartões não está ligado neste modo.', { code: 'account_not_enabled' })
  const own = new URL(env.CHECKOUT_URL).origin
  const origins = input.allowed_origins.length ? [...new Set([own, ...input.allowed_origins])] : []
  try {
    await setAllowedOrigins(vaultEnv, vaultMerchant(a.orgId, a.mode), origins)
  } catch (e) {
    if (e instanceof VaultError && e.status < 500) throw new ApiError(400, 'invalid_request', e.message)
    throw new ApiError(502, 'provider_error', 'O cofre de cartões não respondeu. Tente de novo em instantes.', { code: 'provider_unavailable' })
  }
  return c.json({ object: 'card_config', mode: a.mode, vault: await vaultPublicConfig(vaultEnv, vaultMerchant(a.orgId, a.mode)) })
})

cardRoutes.post('/cards', async (c) => {
  const input = await body(c, createCardSchema)
  const a = c.get('auth')
  return c.json(await createCard(a.orgId, a.mode, input, actorOf(a)), 201)
})

cardRoutes.get('/cards', async (c) => c.json(await listCards(c.get('auth').orgId, c.get('auth').mode, c.req.query())))

cardRoutes.get('/cards/:id', async (c) => c.json(await cardDetail(c.get('auth').orgId, c.get('auth').mode, c.req.param('id'))))

cardRoutes.delete('/cards/:id', async (c) => c.json(await removeCard(c.get('auth').orgId, c.get('auth').mode, c.req.param('id'))))

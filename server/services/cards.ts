import { z } from 'zod'
import { sql } from '../lib/db.js'
import { ApiError, badRequest, notFound } from '../lib/errors.js'
import { id } from '../lib/ids.js'
import { cardSaved, savedOf } from '../lib/secrets.js'
import { cardExpressions, deleteCard as deleteVaultCard, readCard, releaseCvc, vaultConfigured, VaultError, vaultMerchant } from '../lib/vault.js'
import type { VaultCard } from '../providers/index.js'
import { customerSchema, metadataSchema, upsertCustomer } from './payments.js'
import { envForMode, type Mode } from './routing.js'
import { serializeCard } from './serialize.js'

// A vault token is bound to one company when the buyer types the card (its publishable key), and becomes one card here
const CLAIM_WINDOW_MS = 24 * 3600_000

export const createCardSchema = z.object({
  /** Token the card fields (suy.js) returned, made with this company's publishable key for this mode */
  vault_token: z.string().trim().regex(/^tok_[A-Za-z0-9]{10,40}$/, 'Envie o id do token que os campos de cartão devolveram (tok_...).'),
  holder_name: z.string().trim().min(2, 'Escreva o nome impresso no cartão.').max(120),
  /** The card's owner: a new or existing customer (by CPF/CNPJ), or customer_id */
  customer: customerSchema.optional(),
  customer_id: z.string().optional(),
  metadata: metadataSchema.default({}),
}).refine((c) => !(c.customer && c.customer_id), { message: 'Mande customer ou customer_id, não os dois.', path: ['customer_id'] })

export async function createCard(orgId: string, mode: Mode, input: z.infer<typeof createCardSchema>, createdBy?: string) {
  const env = envForMode(mode)
  if (!vaultConfigured(env)) throw new ApiError(400, 'invalid_request', `O cofre de cartões não está ligado${mode === 'test' ? ' no modo de teste' : ''}. Fale com o suporte da SuyPay.`, { code: 'account_not_enabled' })
  let info
  try {
    info = await readCard(env, vaultMerchant(orgId, mode), input.vault_token)
  } catch (e) {
    if (e instanceof VaultError && e.status < 500) throw badRequest('Esse token de cartão não existe neste modo. Gere de novo no formulário de cartão com a chave pública deste modo.', 'vault_token')
    throw new ApiError(502, 'provider_error', 'O cofre de cartões não respondeu. Tente de novo em instantes.', { code: 'provider_unavailable' })
  }
  const created = new Date(info.createdAt).getTime()
  if (!Number.isFinite(created) || Date.now() - created > CLAIM_WINDOW_MS) throw badRequest('Esse token de cartão é antigo demais. Peça o cartão de novo ao cliente.', 'vault_token')
  const now = new Date()
  if (info.expYear < now.getFullYear() || (info.expYear === now.getFullYear() && info.expMonth < now.getMonth() + 1)) throw new ApiError(400, 'invalid_request', 'Esse cartão está vencido.', { code: 'card_expired', param: 'vault_token' })

  let customerId: string | null = null
  if (input.customer_id) {
    const [c] = await sql`select id from customers where id = ${input.customer_id} and org_id = ${orgId} and mode = ${mode}`
    if (!c) throw notFound('Cliente')
    customerId = c.id
  } else if (input.customer) customerId = (await upsertCustomer(orgId, mode, input.customer)).id

  const row = {
    id: id('card'), org_id: orgId, mode, customer_id: customerId, vault_token: info.tokenId, brand: info.brand, bin: info.bin, last4: info.last4,
    exp_month: info.expMonth, exp_year: info.expYear, holder_name: input.holder_name, fingerprint: info.fingerprint,
    cvc_until: info.cvcExpiresAt ? new Date(info.cvcExpiresAt) : null, metadata: input.metadata as any, created_by: createdBy ?? null,
  }
  try {
    const [c] = await sql`insert into cards ${sql(row)} returning *`
    return cardWithCustomer(c)
  } catch (e) {
    if ((e as { code?: string }).code === '23505') throw new ApiError(409, 'conflict', 'Esse token de cartão já foi usado. Cada token vira um cartão só uma vez.', { param: 'vault_token' })
    throw e
  }
}

async function cardWithCustomer(c: any) {
  const [cu] = c.customer_id ? await sql`select * from customers where id = ${c.customer_id}` : []
  return serializeCard(c, cu)
}

export async function getCard(orgId: string, mode: Mode, cardId: string) {
  const [c] = await sql`select * from cards where id = ${cardId} and org_id = ${orgId} and mode = ${mode} and deleted_at is null`
  if (!c) throw notFound('Cartão')
  return c
}

export const cardDetail = async (orgId: string, mode: Mode, cardId: string) => cardWithCustomer(await getCard(orgId, mode, cardId))

export async function listCards(orgId: string, mode: Mode, q: Record<string, string>) {
  const limit = Math.min(Number(q.limit ?? 50) || 50, 100)
  const rows = await sql`
    select * from cards where org_id = ${orgId} and mode = ${mode} and deleted_at is null
      ${q.customer_id ? sql`and customer_id = ${q.customer_id}` : sql``}
      ${q.starting_after ? sql`and created_at < (select created_at from cards where id = ${q.starting_after})` : sql``}
    order by created_at desc limit ${limit + 1}`
  return { object: 'list', has_more: rows.length > limit, data: rows.slice(0, limit).map((c) => serializeCard(c)) }
}

/** Removes the card from the vault too: nothing can charge it afterwards, not even the accounts' saved copies */
export async function removeCard(orgId: string, mode: Mode, cardId: string) {
  const c = await getCard(orgId, mode, cardId)
  const [sub] = await sql`select id from subscriptions where card_id = ${c.id} and status in ('pending', 'active', 'past_due') limit 1`
  if (sub) throw badRequest(`Esse cartão paga a assinatura ${sub.id}. Cancele a assinatura antes de apagar o cartão.`, 'id')
  await deleteVaultCard(envForMode(mode), vaultMerchant(orgId, mode), c.vault_token).catch(() => {
    throw new ApiError(502, 'provider_error', 'O cofre de cartões não respondeu. Tente de novo em instantes.', { code: 'provider_unavailable' })
  })
  await sql`delete from card_accounts where card_id = ${c.id}`
  const [u] = await sql`update cards set deleted_at = now(), cvc_until = null, updated_at = now() where id = ${c.id} returning *`
  return { ...serializeCard(u), deleted: true }
}

/** A saved card ready for the payment loop: the vault expressions and what each account kept of it */
export async function chargeableCard(orgId: string, mode: Mode, cardId: string) {
  const c = await getCard(orgId, mode, cardId)
  const saved = new Map<string, string>()
  for (const r of await sql`select id, org_id, provider_account_id, saved from card_accounts where card_id = ${c.id}`) saved.set(r.provider_account_id, savedOf(r as any))
  const cvc = !!c.cvc_until && new Date(c.cvc_until).getTime() > Date.now() + 30_000
  const vault: VaultCard = { ...cardExpressions(c.vault_token, cvc), holderName: c.holder_name, brand: c.brand, last4: c.last4 }
  return { row: c, vault, cvc, saved }
}

export async function rememberSaved(orgId: string, cardId: string, accountId: string, value: string) {
  const rowId = id('cacc')
  const sealed = cardSaved.seal({ id: rowId, org_id: orgId }, value)
  // the first value an account gave stays; a later approval of the same card on the same account changes nothing
  await sql`insert into card_accounts ${sql({ id: rowId, org_id: orgId, card_id: cardId, provider_account_id: accountId, saved: sealed })} on conflict (card_id, provider_account_id) do nothing`
}

/** The first approval happened: the CVC must stop existing (PCI DSS 3.3.1), in the vault and in SuyPay's view of it */
export async function dropCvc(orgId: string, mode: Mode, cardId: string, vaultToken: string) {
  await releaseCvc(envForMode(mode), vaultMerchant(orgId, mode), vaultToken)
  await sql`update cards set cvc_until = null, updated_at = now() where id = ${cardId}`
}

/** The account no longer knows its copy of the card (removed there, or from another environment): the vault card is charged instead */
export async function forgetSaved(cardId: string, accountId: string) {
  await sql`delete from card_accounts where card_id = ${cardId} and provider_account_id = ${accountId}`
}

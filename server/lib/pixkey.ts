import { z } from 'zod'
import { isValidDocument } from './br.js'
import { digits, PIX_KEY_TYPES, type PixKeyType } from '../providers/index.js'

/* A Pix key typed by someone: saved destinations of payouts (services/payouts.ts) and an OAuth app's fee receiver (services/appfees.ts) */

export const pixKeySchema = z.object({
  key_type: z.enum(PIX_KEY_TYPES as [PixKeyType, ...PixKeyType[]]),
  key: z.string().trim().min(3).max(140),
}).superRefine((v, ctx) => {
  const d = digits(v.key)
  const bad = (message: string) => ctx.addIssue({ code: 'custom', path: ['key'], message })
  if (v.key_type === 'cpf' && (d.length !== 11 || !isValidDocument(d))) bad('Esse CPF não é válido. Confira os números.')
  if (v.key_type === 'cnpj' && (d.length !== 14 || !isValidDocument(d))) bad('Esse CNPJ não é válido. Confira os números.')
  if (v.key_type === 'email' && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v.key)) bad('Esse e-mail não parece certo.')
  if (v.key_type === 'phone' && !/^(55)?\d{10,11}$/.test(d)) bad('Escreva o celular com DDD, como (11) 91234-5678.')
  if (v.key_type === 'random' && !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v.key)) bad('A chave aleatória tem o formato 123e4567-e89b-12d3-a456-426614174000.')
})

/** Keys are stored the way each type is compared: digits for documents and phones, lower case for e-mails */
export const normalizeKey = (type: PixKeyType, key: string) =>
  type === 'cpf' || type === 'cnpj' ? digits(key) : type === 'phone' ? digits(key).replace(/^55(?=\d{10,11}$)/, '') : type === 'email' ? key.trim().toLowerCase() : key.trim().toLowerCase()

/** Enough to recognize the key, not enough to read it back from a log or a webhook */
export function maskKey(type: PixKeyType, key: string) {
  if (type === 'cpf') return `***.${key.slice(3, 6)}.${key.slice(6, 9)}-**`
  if (type === 'cnpj') return `**.${key.slice(2, 5)}.${key.slice(5, 8)}/${key.slice(8, 12)}-**`
  if (type === 'phone') return `(${key.slice(0, 2)}) *****-${key.slice(-4)}`
  if (type === 'email') { const [u, d] = key.split('@'); return `${u.slice(0, 1)}***@${d}` }
  return `${key.slice(0, 4)}…${key.slice(-4)}`
}


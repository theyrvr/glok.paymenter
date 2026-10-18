import type { Context } from 'hono'
import type { ZodIssue, ZodType, ZodTypeDef } from 'zod'
import { ApiError } from './errors.js'

// Field names people see, for the generic messages. Anything else falls back to the path itself.
const LABEL: Record<string, string> = {
  amount: 'valor', method: 'forma de pagamento', 'customer.name': 'nome do cliente', 'customer.email': 'e-mail', 'customer.document': 'CPF ou CNPJ',
  'customer.phone': 'celular', 'card.token': 'token do cartão', 'card.installments': 'parcelas', url: 'endereço', label: 'nome', frequency: 'frequência',
  start_date: 'data de início', description: 'descrição',
}

// zod's built-in English messages; ours (Portuguese) are passed through as they are
const DEFAULT = /^(Required|Invalid|Expected|String must|Number must|Array must|Too (small|big)|Unrecognized)/

function message(issue: ZodIssue) {
  const path = issue.path.join('.')
  const label = LABEL[path] ?? (path || 'dados')
  if (!DEFAULT.test(issue.message)) return issue.message
  if (issue.code === 'invalid_type' && issue.received === 'undefined') return `Preencha “${label}”.`
  if (issue.code === 'too_small') return issue.type === 'string' ? `“${label}” está curto demais.` : `“${label}” está abaixo do mínimo (${issue.minimum}).`
  if (issue.code === 'too_big') return issue.type === 'string' ? `“${label}” está longo demais.` : `“${label}” está acima do máximo (${issue.maximum}).`
  if (issue.code === 'invalid_enum_value') return `“${label}” precisa ser um destes: ${issue.options.join(', ')}.`
  return `Confira o campo “${label}”.`
}

export async function body<T>(c: Context, schema: ZodType<T, ZodTypeDef, unknown>): Promise<T> {
  let json: unknown
  const text = await c.req.text()
  try { json = text.trim() ? JSON.parse(text) : {} } catch { throw new ApiError(400, 'invalid_request', 'O corpo da requisição precisa ser um JSON válido.') }
  const r = schema.safeParse(json)
  if (!r.success) {
    const issue = r.error.issues[0]
    throw new ApiError(400, 'invalid_request', message(issue), { param: issue.path.join('.'), details: r.error.issues })
  }
  return r.data
}

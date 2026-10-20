// Card data checks done before anything is stored: a number that fails here never reaches an account

export const digits = (s: unknown) => String(s ?? '').replace(/\D/g, '')

export function luhn(number: string) {
  let sum = 0
  for (let i = 0; i < number.length; i++) {
    let d = Number(number[number.length - 1 - i])
    if (i % 2) { d *= 2; if (d > 9) d -= 9 }
    sum += d
  }
  return sum % 10 === 0
}

// Brazilian brands first: Elo and Hipercard ranges overlap Visa/Mastercard prefixes
const ELO = /^(401178|401179|431274|438935|451416|457393|457631|457632|504175|506699|5067[0-7]\d|50900\d|5090[1-9]\d|509[1-9]\d\d|627780|636297|636368|65003[1-3]|65003[5-9]|65004\d|65005[0-1]|65040[5-9]|6504[1-3]\d|65048[5-9]|65049\d|6505[0-2]\d|65053[0-8]|65054[1-9]|6505[5-8]\d|65059[0-8]|65070\d|65071[0-8]|65072[0-7]|65090[1-9]|65091\d|650920|65165[2-9]|6516[6-7]\d|65500\d|65501\d|65502[1-9]|6550[3-4]\d|65505[0-8])/
const BRANDS: [string, RegExp][] = [
  ['elo', ELO],
  ['hipercard', /^(606282|3841(0|4|6)0)/],
  ['american-express', /^3[47]/],
  ['diners-club', /^3(0[0-5]|[68])/],
  ['discover', /^(6011|65|64[4-9])/],
  ['jcb', /^35(2[89]|[3-8])/],
  ['mastercard', /^(5[1-5]|2(2[2-9]|[3-6]|7[01]|720))/],
  ['visa', /^4/],
]
export const brandOf = (number: string) => BRANDS.find(([, re]) => re.test(number))?.[0] ?? null

export interface CardData { number: string; exp_month: number; exp_year: number }

/** Normalized card, or the Portuguese reason it was refused (shown in the card fields) */
export function validate(input: { number?: unknown; exp_month?: unknown; exp_year?: unknown; cvc?: unknown }): { card: CardData; cvc: string | null; brand: string | null } | { error: string; field: string } {
  const number = digits(input.number)
  if (number.length < 13 || number.length > 19 || !luhn(number)) return { error: 'Número de cartão inválido.', field: 'number' }
  const month = Number(digits(input.exp_month))
  let year = Number(digits(input.exp_year))
  if (year < 100) year += 2000
  const now = new Date()
  if (!(month >= 1 && month <= 12) || year > now.getFullYear() + 25) return { error: 'Validade inválida.', field: 'expiry' }
  if (year < now.getFullYear() || (year === now.getFullYear() && month < now.getMonth() + 1)) return { error: 'Cartão vencido.', field: 'expiry' }
  const brand = brandOf(number)
  const cvc = input.cvc == null || input.cvc === '' ? null : digits(input.cvc)
  if (cvc !== null && !(brand === 'american-express' ? /^\d{4}$/ : /^\d{3}$/).test(cvc)) return { error: 'Código de segurança inválido.', field: 'cvc' }
  return { card: { number, exp_month: month, exp_year: year }, cvc, brand }
}

// Brazilian document checks, so a typo is caught here with a clear message instead of a vague provider error.

const digits = (s: string) => s.replace(/\D/g, '')

function cpf(d: string) {
  if (d.length !== 11 || /^(\d)\1+$/.test(d)) return false
  const check = (len: number) => {
    let sum = 0
    for (let i = 0; i < len; i++) sum += Number(d[i]) * (len + 1 - i)
    const r = (sum * 10) % 11
    return (r === 10 ? 0 : r) === Number(d[len])
  }
  return check(9) && check(10)
}

function cnpj(d: string) {
  if (d.length !== 14 || /^(\d)\1+$/.test(d)) return false
  const check = (len: number) => {
    const w = len === 12 ? [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2] : [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]
    const sum = w.reduce((s, x, i) => s + x * Number(d[i]), 0)
    const r = sum % 11
    return (r < 2 ? 0 : 11 - r) === Number(d[len])
  }
  return check(12) && check(13)
}

export function isValidDocument(raw: string) {
  const d = digits(raw)
  return d.length === 11 ? cpf(d) : d.length === 14 ? cnpj(d) : false
}

/** 10 or 11 digits with DDD, optionally with +55 */
export function isValidPhone(raw: string) {
  const d = digits(raw).replace(/^55(?=\d{10,11}$)/, '')
  return d.length === 10 || d.length === 11
}

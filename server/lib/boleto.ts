/*
 * Boleto numbers. Each account sends what it has: some only the digitable line (47 digits), some only the barcode
 * (44), some the line in the barcode field or with dots and spaces. From either one SuyPay derives the other, so the
 * payment page can always show the line to copy AND draw the barcode, and the API returns both, the same everywhere.
 * Layouts from FEBRABAN: bank slips (47-digit line) and "arrecadação/convênio" (48-digit line, starting with 8).
 */

const onlyDigits = (s?: string | null) => (s ?? '').replace(/\D/g, '')

/** Módulo 10 check digit (weights 2,1 from the right, digits of products added) */
function mod10(s: string) {
  let sum = 0, w = 2
  for (let i = s.length - 1; i >= 0; i--) { let n = Number(s[i]) * w; if (n > 9) n = Math.floor(n / 10) + (n % 10); sum += n; w = w === 2 ? 1 : 2 }
  return String((10 - (sum % 10)) % 10)
}
/** Módulo 11 check digit of arrecadação blocks (weights 2..9 from the right; 0 or 1 left → 0, 10 → 1 is not used) */
function mod11(s: string) {
  let sum = 0, w = 2
  for (let i = s.length - 1; i >= 0; i--) { sum += Number(s[i]) * w; w = w === 9 ? 2 : w + 1 }
  const r = sum % 11
  return r === 0 || r === 1 ? '0' : r === 10 ? '1' : String(11 - r)
}

/** The 44-digit barcode from a 47-digit (bank) or 48-digit (convênio) line */
export function barcodeFromLine(line: string): string | null {
  const d = onlyDigits(line)
  if (d.length === 47) return d.slice(0, 4) + d[32] + d.slice(33, 47) + d.slice(4, 9) + d.slice(10, 20) + d.slice(21, 31)
  if (d.length === 48 && d[0] === '8') return [0, 12, 24, 36].map((i) => d.slice(i, i + 11)).join('')
  return null
}

/** The digitable line from a 44-digit barcode */
export function lineFromBarcode(code: string): string | null {
  const b = onlyDigits(code)
  if (b.length !== 44) return null
  if (b[0] === '8') {
    const check = b[2] === '6' || b[2] === '7' ? mod10 : mod11
    return [0, 11, 22, 33].map((i) => b.slice(i, i + 11)).map((blk) => blk + check(blk)).join('')
  }
  const f1 = b.slice(0, 4) + b.slice(19, 24), f2 = b.slice(24, 34), f3 = b.slice(34, 44)
  return f1 + mod10(f1) + f2 + mod10(f2) + f3 + mod10(f3) + b[4] + b.slice(5, 19)
}

/** The line written the way banks print it, easy to read back and to type */
export function formatLine(line: string) {
  const d = onlyDigits(line)
  if (d.length === 47) return `${d.slice(0, 5)}.${d.slice(5, 10)} ${d.slice(10, 15)}.${d.slice(15, 21)} ${d.slice(21, 26)}.${d.slice(26, 32)} ${d[32]} ${d.slice(33)}`
  if (d.length === 48) return [0, 12, 24, 36].map((i) => `${d.slice(i, i + 11)}-${d[i + 11]}`).join(' ')
  return line.trim()
}

/** next_action of a boleto with both numbers, whatever the account sent */
export function normalizeBoleto<T extends { digitable_line?: string | null; barcode?: string | null }>(na: T): T {
  const line = onlyDigits(na.digitable_line), code = onlyDigits(na.barcode)
  // which is which by its length, not by the field it came in (Efí and Pagar.me put the line in both)
  const lineDigits = [line, code].find((x) => x.length === 47 || x.length === 48) ?? null
  const barDigits = [code, line].find((x) => x.length === 44) ?? (lineDigits ? barcodeFromLine(lineDigits) : null)
  const fullLine = lineDigits ?? (barDigits ? lineFromBarcode(barDigits) : null)
  return {
    ...na,
    digitable_line: fullLine ? formatLine(fullLine) : na.digitable_line ?? null,
    barcode: barDigits ?? na.barcode ?? null,
  }
}

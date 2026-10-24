const brl = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' })
const compact = new Intl.NumberFormat('pt-BR', { notation: 'compact', maximumFractionDigits: 1 })

export const money = (cents: number | null | undefined) => (cents == null ? '—' : brl.format(cents / 100))
export const moneyCompact = (cents: number) => `R$ ${compact.format(cents / 100)}`
export const pct = (v: number | null | undefined) => (v == null ? '—' : `${(v * 100).toFixed(1).replace('.', ',')}%`)

function brazilCalendarDate(date = new Date()) {
  const parts = new Intl.DateTimeFormat('en-US', { timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(date)
  const values = Object.fromEntries(parts.map((part) => [part.type, part.value]))
  return `${values.year}-${values.month}-${values.day}`
}

export function date(v: string | Date | null | undefined, withTime = true) {
  if (!v) return '—'
  const calendarDate = typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v)
  const d = calendarDate ? new Date(`${v}T12:00:00.000Z`) : new Date(v)
  const options: Intl.DateTimeFormatOptions = withTime
    ? { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }
    : { day: '2-digit', month: 'short', year: 'numeric' }
  if (calendarDate) options.timeZone = 'America/Sao_Paulo'
  return d.toLocaleString('pt-BR', options)
}

export function isPastCalendarDate(value: string) {
  return /^\d{4}-\d{2}-\d{2}$/.test(value) ? value < brazilCalendarDate() : new Date(value).getTime() < Date.now()
}

export function relative(v: string | Date) {
  const s = (Date.now() - new Date(v).getTime()) / 1000
  if (s < 60) return 'agora'
  if (s < 3600) return `há ${Math.floor(s / 60)} min`
  if (s < 86400) return `há ${Math.floor(s / 3600)} h`
  return date(v, false)
}

/** "123,45" | "123.45" | "R$ 1.234,56" → cents */
export function parseMoney(input: string): number {
  const clean = input.replace(/[^\d,.-]/g, '')
  const normalized = clean.includes(',') ? clean.replace(/\./g, '').replace(',', '.') : clean
  return Math.round(Number(normalized) * 100)
}

export const METHOD_LABEL: Record<string, string> = { pix: 'Pix', card: 'Cartão', boleto: 'Boleto' }
/** An OAuth app's fee on a sale (server/services/appfees.ts) */
export const FEE_STATUS: Record<string, string> = { collected: 'Recebida', pending: 'A receber', refunded: 'Devolvida', canceled: 'Cancelada', skipped: 'Não cobrada' }
export const STATUS_LABEL: Record<string, string> = {
  requires_method: 'Aguardando escolha',
  pending: 'Pendente', processing: 'Processando', succeeded: 'Pago', failed: 'Falhou', canceled: 'Cancelado',
  refunded: 'Reembolsado', partially_refunded: 'Reemb. parcial',
}
export const STRATEGY_LABEL: Record<string, string> = {
  lowest_cost: 'A mais barata', priority: 'Minha preferência', availability: 'A mais estável agora', approval: 'A que mais aprova cartão', fixed: 'Sempre nesta ordem',
}
export const STRATEGY_HELP: Record<string, string> = {
  lowest_cost: 'Calcula a taxa de cada conta para o valor da venda e usa a que cobra menos.',
  priority: 'Usa as contas na ordem de preferência que você definiu.',
  availability: 'Usa a conta que está aprovando mais e respondendo mais rápido nos últimos minutos.',
  approval: 'No cartão, usa a conta em que os bancos mais aprovaram os seus clientes nos últimos 30 dias. Pix e boleto vão para a mais barata.',
  fixed: 'Usa exatamente as contas escolhidas, na ordem escolhida.',
}

/** The domain without our own subdomain (dash.meudominio.com.br → meudominio.com.br), from any of our hosts */
export const rootHost = () => location.host.replace(/^(www|dash|checkout|pay|docs|api)\./, '')

/** localhost, IPs and *.vercel.app previews have no subdomains of their own: everything stays on one origin */
export const singleHost = () => { const h = location.hostname; return !h.includes('.') || h.endsWith('localhost') || h.endsWith('.vercel.app') || /^(127\.|\[)/.test(h) }

/** The public site (www.<domain>), where utm.js and the landing live */
export function siteUrl(path = '') {
  return `${singleHost() ? location.origin : `${location.protocol}//www.${rootHost()}`}${path}`
}

/** docs live on their own host: docs.<domain> (override with VITE_DOCS_URL) */
export function docsUrl(path = '') {
  const base = (import.meta.env.VITE_DOCS_URL as string | undefined) || `${location.protocol}//docs.${rootHost()}`
  return `${base.replace(/\/$/, '')}${path}`
}

/** Public API: api.<domain>, routes without the /api prefix (override with VITE_API_URL) */
export function apiUrl(path = '') {
  const base = (import.meta.env.VITE_API_URL as string | undefined) || `${location.protocol}//api.${rootHost()}`
  return `${base.replace(/\/$/, '')}${path}`
}

/** 12345678909 → 123.456.789-09; 14 digits → 12.345.678/0001-90 (formats while typing) */
export function maskDocument(v: string) {
  const d = v.replace(/\D/g, '').slice(0, 14)
  if (d.length <= 11) return d.replace(/(\d{3})(\d)/, '$1.$2').replace(/(\d{3})\.(\d{3})(\d)/, '$1.$2.$3').replace(/\.(\d{3})(\d{1,2})$/, '.$1-$2')
  return d.replace(/(\d{2})(\d)/, '$1.$2').replace(/(\d{2})\.(\d{3})(\d)/, '$1.$2.$3').replace(/\.(\d{3})(\d)/, '.$1/$2').replace(/(\d{4})(\d{1,2})$/, '$1-$2')
}

/** 11912345678 → (11) 91234-5678 */
export function maskPhone(v: string) {
  const d = v.replace(/\D/g, '').replace(/^55(?=\d{10,11}$)/, '').slice(0, 11)
  if (d.length < 3) return d
  const mid = d.length > 10 ? 7 : 6
  return `(${d.slice(0, 2)}) ${d.slice(2, mid)}${d.length > mid ? `-${d.slice(mid)}` : ''}`
}

export const maskZip = (v: string) => v.replace(/\D/g, '').slice(0, 8).replace(/(\d{5})(\d)/, '$1-$2')

export const FREQUENCY_LABEL: Record<string, string> = { weekly: 'Toda semana', monthly: 'Todo mês', quarterly: 'A cada 3 meses', semiannually: 'A cada 6 meses', annually: 'Todo ano' }
export const SUB_STATUS_LABEL: Record<string, string> = { pending: 'Esperando o cliente', active: 'Ativo', canceled: 'Cancelado', refused: 'Recusado', expired: 'Encerrado', past_due: 'Cobrança atrasada' }
export const DISPUTE_STATUS_LABEL: Record<string, string> = { open: 'Aguardando resposta', under_review: 'Em análise', won: 'Ganha', lost: 'Perdida', canceled: 'Cancelada' }

/** CPF or CNPJ with valid check digits (same rule as the server's lib/br.ts), so a typo shows up while typing */
export function isValidDocument(raw: string) {
  const d = raw.replace(/\D/g, '')
  if (d.length !== 11 && d.length !== 14) return false
  if (/^(\d)\1+$/.test(d)) return false
  if (d.length === 11) {
    const check = (len: number) => { let sum = 0; for (let i = 0; i < len; i++) sum += Number(d[i]) * (len + 1 - i); const r = (sum * 10) % 11; return (r === 10 ? 0 : r) === Number(d[len]) }
    return check(9) && check(10)
  }
  const check = (len: number) => {
    const w = len === 12 ? [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2] : [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]
    const r = w.reduce((s, x, i) => s + x * Number(d[i]), 0) % 11
    return (r < 2 ? 0 : 11 - r) === Number(d[len])
  }
  return check(12) && check(13)
}

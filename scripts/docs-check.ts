/*
 * The docs' table "O que cada conta faz" (apps/docs/src/content/connections.md) against what each provider declares
 * in code (server/providers, `capabilities`, `pixAutomatic`, `payouts`, `subaccounts`). A provider added or changed
 * without its line in the docs fails here, so no page ends up naming one provider as if it were the only one.
 *   npm run docs:check
 */
import { readFileSync } from 'node:fs'
import { providers } from '../server/providers/index.js'

const md = readFileSync(new URL('../apps/docs/src/content/connections.md', import.meta.url), 'utf8')
const table = md.slice(md.indexOf('## O que cada conta faz'))
// the first table under the heading only: lines from the first "|" to the first line that is not a row
const all = table.split('\n')
const first = all.findIndex((l) => l.startsWith('|'))
const lines = all.slice(first, first + all.slice(first).findIndex((l) => !l.startsWith('|')))
const head = lines[0].split('|').slice(1, -1).map((s) => s.trim())
const rows = new Map(lines.slice(2).map((l) => {
  const cells = l.split('|').slice(1, -1).map((s) => s.trim())
  return [cells[0].toLowerCase(), Object.fromEntries(head.map((h, i) => [h, cells[i] ?? '']))]
}))
const col = (name: string) => { if (!head.includes(name)) throw new Error(`coluna "${name}" sumiu da tabela`); return name }
const yes = (v: string) => !!v && v !== '—'

const problems: string[] = []
for (const p of Object.values(providers)) {
  if (p.id === 'sandbox') continue
  // the docs may use the short name ("Efí" for "Efí Bank")
  const row = rows.get(p.name.toLowerCase()) ?? [...rows.entries()].find(([n]) => p.name.toLowerCase().startsWith(`${n} `))?.[1]
  if (!row) { problems.push(`${p.name}: sem linha na tabela`); continue }
  const check = (what: string, code: boolean, doc: boolean) => { if (code !== doc) problems.push(`${p.name}: ${what} é ${code ? 'sim' : 'não'} no código e ${doc ? 'sim' : 'não'} na tabela`) }
  check('Pix', p.methods.includes('pix'), yes(row[col('Pix')]))
  check('Boleto', p.methods.includes('boleto'), yes(row[col('Boleto')]))
  check('Cartão', p.methods.includes('card'), yes(row[col('Cartão')]))
  check('Pix Automático', !!p.pixAutomatic, yes(row[col('Pix Automático')]))
  check('Saques pela API', !!p.payouts, yes(row[col('Saques pela API')]))
  check('Subcontas e split', !!p.subaccounts, yes(row[col('Subcontas e split')]))
  check('Página própria', !!p.capabilities?.hostedCheckout, yes(row[col('Página própria')]))
}
for (const name of rows.keys()) if (!Object.values(providers).some((p) => p.name.toLowerCase() === name || p.name.toLowerCase().startsWith(`${name} `))) problems.push(`${name}: na tabela, mas não existe no código`)

if (problems.length) { console.error(`✗ connections.md fora do código:\n- ${problems.join('\n- ')}`); process.exit(1) }
console.log(`✓ tabela "O que cada conta faz" confere com ${Object.keys(providers).length - 1} contas`)

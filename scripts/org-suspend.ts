// Suspends a company (or lifts it): it stops charging, paying out and connecting accounts, and its payment links
// stop accepting payment. It keeps reading, refunding and answering disputes. For fraud or money laundering that the
// team confirmed; the reason is stored and shown to the company in Proteção.
//   npm run org:suspend -- <slug or org id> "<reason>"
//   npm run org:suspend -- <slug or org id> --lift
import { sql } from '../server/lib/db.js'

const [target, arg] = process.argv.slice(2)
if (!target || !arg) {
  console.error('Uso: npm run org:suspend -- <slug ou id> "<motivo>"   |   npm run org:suspend -- <slug ou id> --lift')
  process.exit(1)
}
const [org] = await sql`select id, name, slug, suspended_at from organizations where id = ${target} or slug = ${target}`
if (!org) { console.error(`Empresa não encontrada: ${target}`); process.exit(1) }
if (arg === '--lift') {
  await sql`update organizations set suspended_at = null, suspended_reason = null where id = ${org.id}`
  console.log(`✓ ${org.name} (/${org.slug}) voltou a operar`)
} else {
  await sql`update organizations set suspended_at = now(), suspended_reason = ${arg} where id = ${org.id}`
  console.log(`✓ ${org.name} (/${org.slug}) suspensa: ${arg}`)
}
await sql.end()

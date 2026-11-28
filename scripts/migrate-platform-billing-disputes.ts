import { readFileSync } from 'node:fs'
import { sql } from '../server/lib/db.js'

const id = '20261128_platform_billing_disputes'
const ddl = readFileSync(new URL('../server/db/migrations/20261128-platform-billing-disputes.sql', import.meta.url), 'utf8')

try {
  const applied = await sql.begin(async (tx) => {
    await tx`
      create table if not exists schema_migrations (
        id text primary key,
        applied_at timestamptz not null default now()
      )`
    await tx`select pg_advisory_xact_lock(hashtext('suypay_schema_migrations'))`
    const [existing] = await tx`select 1 from schema_migrations where id = ${id} limit 1`
    if (existing) return false
    await tx.unsafe(ddl)
    await tx`insert into schema_migrations (id) values (${id})`
    return true
  })
  console.log(applied ? `✓ applied ${id}` : `✓ ${id} already applied`)
} finally {
  await sql.end()
}

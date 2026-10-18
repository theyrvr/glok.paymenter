import { readFileSync } from 'node:fs'
import { sql } from '../server/lib/db.js'

const ddl = readFileSync(new URL('../server/db/schema.sql', import.meta.url), 'utf8')
await sql.unsafe(ddl)
const tables = await sql`select table_name from information_schema.tables where table_schema = 'glok' order by 1`
console.log(`✓ migrated — ${tables.length} tables in schema "glok":`, tables.map((t) => t.table_name).join(', '))
await sql.end()

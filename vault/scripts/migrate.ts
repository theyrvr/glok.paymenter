import { readFileSync } from 'node:fs'
import { sql } from '../src/db.js'

await sql.unsafe(readFileSync(new URL('../schema.sql', import.meta.url), 'utf8'))
const tables = await sql`select table_name from information_schema.tables where table_schema = 'vault' order by 1`
console.log(`✓ vault migrated: ${tables.map((t) => t.table_name).join(', ')}`)
await sql.end()

import { readFileSync } from 'node:fs'
import { sql } from '../src/db.js'
import { env } from '../src/env.js'

// schema.sql is written for the schema "vault"; VAULT_SCHEMA (vault_test...) puts the same tables in another one
const ddl = readFileSync(new URL('../schema.sql', import.meta.url), 'utf8')
  .replace('CREATE SCHEMA IF NOT EXISTS vault;', `CREATE SCHEMA IF NOT EXISTS ${env.SCHEMA};`)
  .replace('SET search_path TO vault;', `SET search_path TO ${env.SCHEMA};`)
await sql.unsafe(ddl)
const tables = await sql`select table_name from information_schema.tables where table_schema = ${env.SCHEMA} order by 1`
console.log(`✓ ${env.SCHEMA} migrated: ${tables.map((t) => t.table_name).join(', ')}`)
await sql.end()

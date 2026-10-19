import postgres from 'postgres'
import { env } from '../env.js'

// One pool per serverless instance; small max so many concurrent lambdas don't exhaust Postgres.
export const sql = postgres(env.DATABASE_URL, {
  max: process.env.VERCEL ? 3 : 10,
  idle_timeout: 20,
  connect_timeout: 10,
  connection: { search_path: 'suypay' },
  transform: { undefined: null },
  // dates (no time) stay "YYYY-MM-DD" strings instead of midnight-UTC Date objects
  types: { bigint: postgres.BigInt, date: { to: 1082, from: [1082], serialize: (x: string) => x, parse: (x: string) => x } },
})

// bigint columns come back as BigInt; convert to number at the edge (amounts are cents, well within 2^53).
export function num(v: unknown): number | null {
  if (v === null || v === undefined) return null
  return typeof v === 'bigint' ? Number(v) : Number(v)
}

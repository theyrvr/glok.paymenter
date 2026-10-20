import postgres from 'postgres'
import { env } from './env.js'

export const sql = postgres(env.DATABASE_URL, {
  max: process.env.VERCEL ? 3 : 10,
  idle_timeout: 20,
  connect_timeout: 10,
  connection: { search_path: env.SCHEMA },
  transform: { undefined: null },
})

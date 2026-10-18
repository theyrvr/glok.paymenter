// Vercel Function #1 — REST API (Hono). All /api/* requests are rewritten here by vercel.json.
import { handle } from 'hono/vercel'
import { app } from '../server/app.js'

const handler = handle(app)
export const GET = handler
export const POST = handler
export const PUT = handler
export const PATCH = handler
export const DELETE = handler
export const OPTIONS = handler

// Vercel Function #2 — MCP server (Streamable HTTP). /mcp is rewritten here by vercel.json.
import { handle } from 'hono/vercel'
import { mcp } from '../server/mcp/server.js'

const handler = handle(mcp)
export const GET = handler
export const POST = handler
export const DELETE = handler

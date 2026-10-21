import { env } from '../env.js'

/*
 * A language model through any OpenAI-compatible API (POST /chat/completions). No SDK: one call doesn't justify one.
 * Used for the MED defenses (services/disputes.ts).
 */

export const aiReady = () => !!env.AI

export async function complete(system: string, user: string, opts: { maxTokens?: number } = {}) {
  const ai = env.AI
  if (!ai) throw new Error('AI is not configured')
  const res = await fetch(`${ai.baseUrl}/chat/completions`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${ai.apiKey}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model: ai.model, max_tokens: opts.maxTokens ?? 1200, temperature: 0.2,
      messages: [{ role: 'system', content: system }, { role: 'user', content: user }],
    }),
    signal: AbortSignal.timeout(45000),
  })
  if (!res.ok) throw new Error(`AI ${res.status}: ${(await res.text()).slice(0, 200)}`)
  const body = await res.json() as { choices?: { message?: { content?: string } }[] }
  const text = body.choices?.[0]?.message?.content?.trim()
  if (!text) throw new Error('AI returned no text')
  return { text, model: ai.model }
}

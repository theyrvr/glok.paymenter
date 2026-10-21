import { env } from '../env.js'

/*
 * A language model through any OpenAI-compatible API (POST /chat/completions). No SDK: one call doesn't justify one.
 * Used for the MED defenses (services/disputes.ts).
 */

export const aiReady = () => !!env.AI

export async function complete(system: string, user: string, opts: { maxTokens?: number } = {}) {
  const ai = env.AI
  if (!ai) throw new Error('AI is not configured')
  // room for the model to think before it writes: with 1200 tokens a long defense came back empty (finish: length)
  const res = await fetch(`${ai.baseUrl}/chat/completions`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${ai.apiKey}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model: ai.model, max_tokens: opts.maxTokens ?? 4000, temperature: 0.2,
      messages: [{ role: 'system', content: system }, { role: 'user', content: user }],
    }),
    signal: AbortSignal.timeout(90000),
  })
  if (!res.ok) throw new Error(`AI ${res.status}: ${(await res.text()).slice(0, 200)}`)
  const body = await res.json() as { choices?: { finish_reason?: string; message?: { content?: string | { type?: string; text?: string }[] | null; refusal?: string | null } }[]; error?: { message?: string } }
  const choice = body.choices?.[0]
  // some proxies answer with content parts instead of a string
  const content = choice?.message?.content
  const text = (Array.isArray(content) ? content.map((c) => c?.text ?? '').join('') : content ?? '').trim()
  if (!text) throw new Error(`AI returned no text (${choice?.message?.refusal ? `refusal: ${choice.message.refusal.slice(0, 120)}` : body.error?.message ?? `finish: ${choice?.finish_reason ?? 'none'}`})`)
  return { text, model: ai.model }
}

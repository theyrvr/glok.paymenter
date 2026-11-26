/**
 * Pix callbacks may contain more than one receipt. The Efí and Inter adapters confirm one txid
 * at a time with the provider, so give each receipt to the adapter separately. The caller must
 * authenticate the original, unmodified request body before using these messages.
 *
 * Other providers' payloads, malformed JSON and registration probes are left unchanged: their
 * existing parsers and signature checks must continue to receive the original bytes.
 */
export function splitPixWebhookBody(provider: string, raw: string): string[] {
  if (provider !== 'efi' && provider !== 'inter') return [raw]
  let body: unknown
  try { body = JSON.parse(raw) } catch { return [raw] }
  if (!body || typeof body !== 'object' || Array.isArray(body)) return [raw]
  const pix = (body as { pix?: unknown }).pix
  if (!Array.isArray(pix) || pix.length < 2) return [raw]
  return pix.map((receipt) => JSON.stringify({ ...body, pix: [receipt] }))
}

/** Process every receipt before acknowledging the request; propagate failures for provider retries. */
export async function processWebhookMessages(
  provider: string,
  raw: string,
  process: (message: string) => Promise<'ignored' | 'processed' | 'unmatched'>,
) {
  let processed = false
  let unmatched = false
  for (const message of splitPixWebhookBody(provider, raw)) {
    const result = await process(message)
    if (result !== 'ignored') processed = true
    if (result === 'unmatched') unmatched = true
  }
  return { processed, unmatched }
}

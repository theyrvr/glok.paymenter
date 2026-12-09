/**
 * Turnstile tokens are untrusted until Siteverify confirms the action and host.
 * Missing configuration or an unavailable service must not allow a new login.
 */
export async function verifyTurnstile(token: string, action: string): Promise<boolean> {
  const secret = process.env.TURNSTILE_SECRET_KEY?.trim()
  const hosts = (process.env.TURNSTILE_HOSTNAMES ?? '').split(',').map((host) => host.trim().toLowerCase()).filter(Boolean)
  if (!secret || !hosts.length || !token || token.length > 2048 || !/^[a-zA-Z0-9_-]{1,32}$/.test(action)) return false
  try {
    const response = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ secret, response: token }),
      signal: AbortSignal.timeout(5000),
      redirect: 'error',
    })
    if (!response.ok) return false
    const result = await response.json() as { success?: boolean; hostname?: string; action?: string }
    return result.success === true && typeof result.hostname === 'string'
      && hosts.includes(result.hostname.toLowerCase()) && result.action === action
  } catch {
    return false
  }
}

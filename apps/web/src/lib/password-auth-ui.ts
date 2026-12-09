// Both values are public build-time configuration. The server has its own,
// independent enablement and Turnstile secret.
export const passwordAuthEnabled = import.meta.env.VITE_EMAIL_PASSWORD_AUTH_ENABLED === 'true'
export const turnstileSiteKey = (import.meta.env.VITE_TURNSTILE_SITE_KEY as string | undefined)?.trim() ?? ''

export function safeAuthRedirect(value: string | null): string {
  return value && /^\/(?![\/\\])[^\s]*$/.test(value) ? value : '/app'
}

export function loginPath(redirect: string) {
  return `/login?redirect=${encodeURIComponent(safeAuthRedirect(redirect))}`
}

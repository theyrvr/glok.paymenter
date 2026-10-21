/**
 * The sale sound (public/sounds/venda.mp3, the same file the phone app rings with, mobile/sounds/). Plays for real
 * sales only: a test sale never sounds like money. The live stream and a push with the app open can tell the same
 * sale: it rings once.
 */
const SALE_KINDS = new Set(['payment.succeeded', 'subscription.activated'])
let audio: HTMLAudioElement | null = null
let lastAt = 0

export const isSale = (kind?: string | null, mode?: string | null) => !!kind && SALE_KINDS.has(kind) && mode !== 'test'

export function playSaleSound() {
  if (Date.now() - lastAt < 1500) return
  lastAt = Date.now()
  try {
    audio ??= new Audio('/sounds/venda.mp3')
    audio.currentTime = 0
    // a browser tab nobody has clicked yet may refuse to play: the toast still shows
    void audio.play().catch(() => null)
  } catch { /* no audio here */ }
}

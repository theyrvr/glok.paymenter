/**
 * The sale sound (public/sounds/venda.mp3, the same file the phone app rings with, mobile/sounds/). Test sales ring
 * too: it is how someone hears what a sale will sound like. The live stream and a push with the app open can tell
 * the same sale: it rings once.
 */
// The device test is explicitly sent through the sales channel. In the foreground the app, rather than the OS,
// plays the sound, so it must treat that test as a sale too (server/routes/devices.ts uses kind: 'test').
const SALE_KINDS = new Set(['payment.succeeded', 'subscription.activated', 'test'])
let audio: HTMLAudioElement | null = null
let lastAt = 0

export const isSale = (kind?: string | null) => !!kind && SALE_KINDS.has(kind)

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

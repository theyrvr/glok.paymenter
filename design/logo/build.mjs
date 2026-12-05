// Draws the Sarah logo from the rules in design/LOGO.md and writes every file the product uses.
// Run: node design/logo/build.mjs   (no dependencies)
//
// Grid: x-height 40, stroke 10, curves of radius 15 on the centre line (7.5 in the "s"), gap 8.
// Every letter is a centre line drawn with one stroke width: straight lines and quarter/half circles only.
import { writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const STROKE = 10
const GAP = 8
const X_HEIGHT = 40

const GLYPHS = {
  s: { w: 32, h: X_HEIGHT, d: 'M30 5H13.5A7.5 7.5 0 0 0 13.5 20H18.5A7.5 7.5 0 0 1 18.5 35H2' },
  a: { w: 40, h: X_HEIGHT, d: 'M35 20A15 15 0 1 0 5 20A15 15 0 1 0 35 20M35 0V40' },
  r: { w: 40, h: X_HEIGHT, d: 'M5 40V0M5 20A15 15 0 0 1 35 20' },
  h: { w: 40, h: X_HEIGHT, d: 'M5 0V40M5 30A15 15 0 0 1 35 30V40' },
}

/** Moves a glyph's absolute path right by dx (only M, H, V and A are used) */
const shift = (d, dx) => d.replace(/([MHVA])([^MHVA]*)/g, (_, c, a) => {
  const n = a.trim().split(/[\s,]+/).map(Number)
  if (c === 'M') return `M${n[0] + dx} ${n[1]}`
  if (c === 'H') return `H${n[0] + dx}`
  if (c === 'V') return `V${n[0]}`
  return `A${n[0]} ${n[1]} ${n[2]} ${n[3]} ${n[4]} ${n[5] + dx} ${n[6]}`
})

function word(text) {
  let x = 0
  let h = X_HEIGHT
  const d = [...text].map((ch) => { const g = GLYPHS[ch]; const out = shift(g.d, x); x += g.w + GAP; h = Math.max(h, g.h); return out }).join('')
  return { w: x - GAP, h, d }
}

export const WORDMARK = word('sarah')

// The "s" is two half turns, centred in a tile with radius 24% of its side.
const TILE = 48, SCALE = 0.62
const sw = GLYPHS.s.w * SCALE, sh = X_HEIGHT * SCALE
export const SYMBOL = { tile: TILE, radius: TILE * 0.24, x: (TILE - sw) / 2, y: (TILE - sh) / 2, scale: SCALE, d: GLYPHS.s.d }

const BRAND = '#ff3d7f', INK = '#1a0510'

const wordmarkSvg = (color) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${WORDMARK.w} ${WORDMARK.h}"><path d="${WORDMARK.d}" fill="none" stroke="${color}" stroke-width="${STROKE}"/></svg>\n`
const symbolSvg = (bg, fg) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${TILE} ${TILE}"><rect width="${TILE}" height="${TILE}" rx="${SYMBOL.radius}" fill="${bg}"/><path transform="translate(${SYMBOL.x} ${SYMBOL.y}) scale(${SCALE})" d="${SYMBOL.d}" fill="none" stroke="${fg}" stroke-width="${STROKE}"/></svg>\n`
// Lockup: symbol + wordmark. The tile is 1.25 x-heights tall, centred on the x-height band,
// and sits two strokes away from the "s".
const LOCKUP_TILE = X_HEIGHT * 1.25
const LOCKUP = { tile: LOCKUP_TILE, top: (WORDMARK.h - LOCKUP_TILE) / 2, gap: 20 }
const lockupSvg = (color) => {
  const { tile, top, gap } = LOCKUP, s = tile / TILE
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 ${top} ${tile + gap + WORDMARK.w} ${tile}"><rect y="${top}" width="${tile}" height="${tile}" rx="${SYMBOL.radius * s}" fill="${BRAND}"/><path transform="translate(${SYMBOL.x * s} ${top + SYMBOL.y * s}) scale(${SCALE * s})" d="${SYMBOL.d}" fill="none" stroke="${INK}" stroke-width="${STROKE}"/><path transform="translate(${tile + gap} 0)" d="${WORDMARK.d}" fill="none" stroke="${color}" stroke-width="${STROKE}"/></svg>\n`
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const here = new URL('./', import.meta.url), pub = new URL('../../apps/web/public/', import.meta.url)
  const files = {
    'sarah-wordmark.svg': wordmarkSvg('#140f12'),
    'sarah-wordmark-light.svg': wordmarkSvg('#f7f3f5'),
    'sarah-symbol.svg': symbolSvg(BRAND, INK),
    'sarah-symbol-mono.svg': symbolSvg('#140f12', '#f7f3f5'),
    'sarah-lockup.svg': lockupSvg('#140f12'),
    'sarah-lockup-light.svg': lockupSvg('#f7f3f5'),
  }
  // The brand page downloads these files; older asset URLs serve the current artwork too.
  for (const [name, svg] of Object.entries(files)) {
    for (const filename of [name, name.replace('sarah-', 'suypay-')]) {
      writeFileSync(new URL(filename, here), svg)
      writeFileSync(new URL(`brand/${filename}`, pub), svg)
    }
  }
  writeFileSync(new URL('favicon.svg', pub), symbolSvg(BRAND, INK)) // the docs reuse apps/web/public
  const geometry = { stroke: STROKE, wordmark: WORDMARK, symbol: SYMBOL, lockup: LOCKUP }
  writeFileSync(new URL('sarah.json', here), `${JSON.stringify(geometry, null, 2)}\n`)
}

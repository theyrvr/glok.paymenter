/*
 * Checks an uploaded image by its bytes, never by the name or the type the browser sent: only PNG, JPEG and WebP
 * (no SVG, which is a document that can run scripts; no GIF), still images only, within a size range. Metadata
 * (EXIF with the camera and GPS, XMP, text comments) is removed before the file is stored; the pixels are untouched.
 */

export type CleanImage = { body: Buffer; type: 'image/png' | 'image/jpeg' | 'image/webp'; ext: 'png' | 'jpg' | 'webp'; width: number; height: number }

export class ImageProblem extends Error {}

const MIN = 32
const MAX = 4096

export function cleanImage(input: Buffer): CleanImage {
  const out = input.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) ? png(input)
    : input[0] === 0xff && input[1] === 0xd8 && input[2] === 0xff ? jpeg(input)
    : input.toString('latin1', 0, 4) === 'RIFF' && input.toString('latin1', 8, 12) === 'WEBP' ? webp(input)
    : null
  if (!out) throw new ImageProblem('Use uma imagem PNG, JPG ou WebP.')
  if (out.width < MIN || out.height < MIN) throw new ImageProblem(`A imagem é pequena demais. Use pelo menos ${MIN}×${MIN} pixels.`)
  if (out.width > MAX || out.height > MAX) throw new ImageProblem(`A imagem é grande demais. Use no máximo ${MAX}×${MAX} pixels.`)
  return out
}

const broken = () => new ImageProblem('Não conseguimos ler essa imagem. Exporte de novo como PNG, JPG ou WebP.')

function png(buf: Buffer): CleanImage {
  const keep: Buffer[] = [buf.subarray(0, 8)]
  let width = 0, height = 0
  for (let at = 8; at < buf.length;) {
    if (at + 12 > buf.length) throw broken()
    const len = buf.readUInt32BE(at), type = buf.toString('latin1', at + 4, at + 8), end = at + 12 + len
    if (end > buf.length) throw broken()
    if (type === 'IHDR') { width = buf.readUInt32BE(at + 8); height = buf.readUInt32BE(at + 12) }
    if (type === 'acTL') throw new ImageProblem('Imagens animadas não são aceitas. Use uma imagem parada.')
    if (!['tEXt', 'zTXt', 'iTXt', 'eXIf', 'tIME'].includes(type)) keep.push(buf.subarray(at, end))
    at = end
    if (type === 'IEND') break
  }
  if (!width) throw broken()
  return { body: Buffer.concat(keep), type: 'image/png', ext: 'png', width, height }
}

function jpeg(buf: Buffer): CleanImage {
  const keep: Buffer[] = [buf.subarray(0, 2)]
  let width = 0, height = 0
  for (let at = 2; at < buf.length;) {
    if (buf[at] !== 0xff) throw broken()
    const marker = buf[at + 1]
    if (marker === 0xd9) { keep.push(buf.subarray(at, at + 2)); break }
    if (marker === 0xff) { at++; continue }
    const len = buf.readUInt16BE(at + 2), end = at + 2 + len
    if (end > buf.length) throw broken()
    // start of frame (C0–CF, except the DHT/JPG/DAC tables) carries the size
    if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) { height = buf.readUInt16BE(at + 5); width = buf.readUInt16BE(at + 7) }
    // APP1 (EXIF/XMP), APP3–APP13, APP15 and comments go; APP0 (JFIF), APP2 (color profile) and APP14 (Adobe colors) stay
    const drop = marker === 0xe1 || (marker >= 0xe3 && marker <= 0xed) || marker === 0xef || marker === 0xfe
    if (!drop) keep.push(buf.subarray(at, end))
    if (marker === 0xda) { keep.push(buf.subarray(end)); break } // the image data runs to the end
    at = end
  }
  if (!width) throw broken()
  return { body: Buffer.concat(keep), type: 'image/jpeg', ext: 'jpg', width, height }
}

function webp(buf: Buffer): CleanImage {
  const keep: Buffer[] = []
  let width = 0, height = 0
  for (let at = 12; at + 8 <= buf.length;) {
    const type = buf.toString('latin1', at, at + 4), len = buf.readUInt32LE(at + 4), end = at + 8 + len + (len & 1)
    if (at + 8 + len > buf.length) throw broken()
    const data = buf.subarray(at + 8, at + 8 + len)
    if (type === 'ANIM' || type === 'ANMF') throw new ImageProblem('Imagens animadas não são aceitas. Use uma imagem parada.')
    if (type === 'VP8X') {
      if (data[0] & 0x02) throw new ImageProblem('Imagens animadas não são aceitas. Use uma imagem parada.')
      width = 1 + data.readUIntLE(4, 3); height = 1 + data.readUIntLE(7, 3)
      const chunk = Buffer.from(buf.subarray(at, Math.min(end, buf.length)))
      chunk[8] &= ~0x0c // no EXIF, no XMP: they are dropped below
      keep.push(chunk)
    } else if (type === 'EXIF' || type === 'XMP ') {
      // metadata: dropped
    } else {
      if (type === 'VP8 ' && !width) { width = data.readUInt16LE(6) & 0x3fff; height = data.readUInt16LE(8) & 0x3fff }
      if (type === 'VP8L' && !width) { const bits = data.readUInt32LE(1); width = 1 + (bits & 0x3fff); height = 1 + ((bits >> 14) & 0x3fff) }
      keep.push(buf.subarray(at, Math.min(end, buf.length)))
    }
    at = end
  }
  if (!width) throw broken()
  const chunks = Buffer.concat(keep)
  const head = Buffer.alloc(12)
  head.write('RIFF', 0, 'latin1'); head.writeUInt32LE(chunks.length + 4, 4); head.write('WEBP', 8, 'latin1')
  return { body: Buffer.concat([head, chunks]), type: 'image/webp', ext: 'webp', width, height }
}

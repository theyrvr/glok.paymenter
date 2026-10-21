import { useMemo } from 'react'

/*
 * A boleto's barcode drawn from its 44 digits: Interleaved 2 of 5, the symbology FEBRABAN uses (narrow:wide = 1:3).
 * Pairs of digits: the first draws the bars, the second the spaces between them. Banks' scanners and the apps'
 * cameras read it from the screen. The server always sends the 44 digits (server/lib/boleto.ts).
 */
const ITF = ['nnwwn', 'wnnnw', 'nwnnw', 'wwnnn', 'nnwnw', 'wnwnn', 'nwwnn', 'nnnww', 'wnnwn', 'nwnwn']

export function Barcode({ digits, height = 64 }: { digits: string; height?: number }) {
  const bars = useMemo(() => {
    const d = digits.replace(/\D/g, '')
    if (d.length !== 44) return null
    const out: { x: number; w: number }[] = []
    let x = 0
    const bar = (w: number) => { out.push({ x, w }); x += w }
    const gap = (w: number) => { x += w }
    bar(1); gap(1); bar(1); gap(1) // start
    for (let i = 0; i < d.length; i += 2) {
      const a = ITF[Number(d[i])], b = ITF[Number(d[i + 1])]
      for (let k = 0; k < 5; k++) { bar(a[k] === 'w' ? 3 : 1); gap(b[k] === 'w' ? 3 : 1) }
    }
    bar(3); gap(1); bar(1) // stop
    return { out, width: x }
  }, [digits])
  if (!bars) return null
  return (
    <svg className="barcode" viewBox={`-10 0 ${bars.width + 20} ${height}`} preserveAspectRatio="none" role="img" aria-label="Código de barras do boleto" shapeRendering="crispEdges">
      <rect x={-10} width={bars.width + 20} height={height} fill="#fff" />
      {bars.out.map((b) => <rect key={b.x} x={b.x} width={b.w} height={height} fill="#000" />)}
    </svg>
  )
}

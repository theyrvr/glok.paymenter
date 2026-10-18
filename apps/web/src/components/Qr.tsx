import qrcode from 'qrcode-generator'
import { useMemo } from 'react'

/** Pix "copia e cola" → QR code as SVG. Uses the provider's image when it sends one. */
export function Qr({ value, image, size = 200 }: { value: string; image?: string | null; size?: number }) {
  const path = useMemo(() => {
    if (image) return null
    const q = qrcode(0, 'M')
    q.addData(value)
    q.make()
    const n = q.getModuleCount()
    let d = ''
    for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (q.isDark(r, c)) d += `M${c + 4},${r + 4}h1v1h-1z`
    return { d, n: n + 8 }
  }, [value, image])
  if (image) return <img className="qr-img" src={`data:image/png;base64,${image}`} alt="QR Code Pix" width={size} height={size} />
  return (
    <svg className="qr-img" width={size} height={size} viewBox={`0 0 ${path!.n} ${path!.n}`} role="img" aria-label="QR Code Pix" shapeRendering="crispEdges">
      <rect width="100%" height="100%" fill="#fff" />
      <path d={path!.d} fill="#000" />
    </svg>
  )
}

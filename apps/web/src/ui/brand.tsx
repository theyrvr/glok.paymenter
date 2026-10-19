// Official files from each brand's own site, drawn as a one-color mask in the theme's text color.
// `scale` evens out the optical size: each file has its own proportions and padding.
// `mark` is for brands that only publish a symbol: it is drawn next to the name set in type.
export const PROVIDERS: Record<string, { name: string; logo?: string; mark?: string; ratio?: number; scale?: number; series: number }> = {
  mercadopago: { name: 'Mercado Pago', logo: '/logos/mercadopago-mono.svg', ratio: 92 / 22.5, scale: .95, series: 1 },
  efi: { name: 'Efí Bank', logo: '/logos/efi.svg', ratio: 349.36 / 135.73, scale: 1.05, series: 2 },
  asaas: { name: 'Asaas', logo: '/logos/asaas.svg', ratio: 100 / 17, scale: .62, series: 3 },
  stripe: { name: 'Stripe', logo: '/logos/stripe.svg', ratio: 60 / 25, scale: 1, series: 4 },
  pagarme: { name: 'Pagar.me', logo: '/logos/pagarme.svg', ratio: 1129.27 / 306.1, scale: .8, series: 5 },
  appmax: { name: 'Appmax', logo: '/logos/appmax.svg', ratio: 156 / 28, scale: .7, series: 6 },
  woovi: { name: 'Woovi', logo: '/logos/woovi.svg', ratio: 356 / 107, scale: .78, series: 7 },
  evopay: { name: 'EvoPay', logo: '/logos/evopay.png', ratio: 785 / 179, scale: .86, series: 1 },
  inter: { name: 'Inter', logo: '/logos/inter.svg', ratio: 1720 / 450, scale: .78, series: 2 },
  wyvipay: { name: 'Wyvi Pay', logo: '/logos/wyvipay.png', ratio: 900 / 151, scale: .8, series: 3 },
  clownpay: { name: 'ClownPay', logo: '/logos/clownpay.png', ratio: 2172 / 724, scale: 1.7, series: 4 },
  invictuspay: { name: 'InvictusPay', logo: '/logos/invictuspay.png', ratio: 334 / 72, scale: .78, series: 7 },
  tribopay: { name: 'TriboPay', logo: '/logos/tribopay.svg', ratio: 125 / 35, scale: .9, series: 1 },
  rivoopay: { name: 'RivooPay', logo: '/logos/rivoopay.png', ratio: 238 / 80, scale: .8, series: 2 },
  pagmaster: { name: 'Pagmaster', mark: '/logos/pagmaster.png', ratio: 181 / 120, series: 6 },
  sandbox: { name: 'Conta de teste', series: 5 },
}
/** A drawn logo (or symbol + name) exists, so it can stand in for the name */
export const hasLogo = (p: string | null | undefined) => !!(p && (PROVIDERS[p]?.logo || PROVIDERS[p]?.mark))
export const providerName = (p: string | null | undefined) => (p ? PROVIDERS[p]?.name ?? p : '—')
export const seriesVar = (p: string) => `var(--series-${PROVIDERS[p]?.series ?? 5})`

// "glok" set in Geist Bold, tracked -0.05em, converted to outlines so it renders the same before the font loads
const WORDMARK = { w: 206.2, y: -71, h: 87.20, d: "M30.60 16.20L30.60 16.20Q22.90 16.20 17.75 14.30Q12.60 12.40 9.55 9Q6.50 5.60 5.30 1.20L5.30 1.20L20.70 0.10Q21.50 2.70 23.75 4.20Q26 5.70 30.60 5.70L30.60 5.70Q36 5.70 38.85 3.15Q41.70 0.60 41.70-5L41.70-5L41.70-10.70Q39.80-7 35.60-4.75Q31.40-2.50 26.20-2.50L26.20-2.50Q19.60-2.50 14.50-5.75Q9.40-9 6.55-14.85Q3.70-20.70 3.70-28.60L3.70-28.60Q3.70-36.30 6.55-42.20Q9.40-48.10 14.45-51.45Q19.50-54.80 26-54.80L26-54.80Q31.90-54.80 35.95-52.20Q40-49.60 42.10-45.30L42.10-45.30L42.10-53.60L56.80-53.60L56.80-5.30Q56.80 1.90 53.50 6.65Q50.20 11.40 44.30 13.80Q38.40 16.20 30.60 16.20ZM30.50-13.60L30.50-13.60Q35.70-13.60 38.75-17.60Q41.80-21.60 41.80-28.70L41.80-28.70Q41.80-33.40 40.45-36.80Q39.10-40.20 36.55-42Q34-43.80 30.50-43.80L30.50-43.80Q25.10-43.80 22.10-39.70Q19.10-35.60 19.10-28.70L19.10-28.70Q19.10-21.70 22.20-17.65Q25.30-13.60 30.50-13.60ZM87.90 0L79 0Q72.40 0 68.70-3.30Q65-6.60 65-14L65-14L65-71L80-71L80-15.60Q80-13.20 81.10-12.20Q82.20-11.20 84.30-11.20L84.30-11.20L87.90-11.20L87.90 0ZM115.60 1.20L115.60 1.20Q107.40 1.20 101.30-2.25Q95.20-5.70 91.80-12Q88.40-18.30 88.40-26.80L88.40-26.80Q88.40-35.30 91.80-41.55Q95.20-47.80 101.30-51.30Q107.40-54.80 115.60-54.80L115.60-54.80Q123.80-54.80 129.90-51.30Q136-47.80 139.40-41.55Q142.80-35.30 142.80-26.80L142.80-26.80Q142.80-18.30 139.40-12Q136-5.70 129.90-2.25Q123.80 1.20 115.60 1.20ZM115.60-10.30L115.60-10.30Q121.20-10.30 124.30-14.65Q127.40-19 127.40-26.80L127.40-26.80Q127.40-34.60 124.30-38.95Q121.20-43.30 115.60-43.30L115.60-43.30Q110-43.30 106.90-38.95Q103.80-34.60 103.80-26.80L103.80-26.80Q103.80-19 106.90-14.65Q110-10.30 115.60-10.30ZM163.10 0L148.10 0L148.10-71L163.10-71L163.10-31.60L183-53.60L201-53.60L180.20-31.50L201.60 0L185.20 0L170.50-23L163.10-15.10L163.10 0Z" }

/** The name is the logo. `height` is the cap-to-descender height in px. */
export function Logo({ height = 22 }: { height?: number }) {
  return (
    <svg className="logo" height={height} viewBox={`0 ${WORDMARK.y} ${WORDMARK.w} ${WORDMARK.h}`} role="img" aria-label="Glok">
      <path fill="currentColor" d={WORDMARK.d} />
    </svg>
  )
}

const HEIGHT = { sm: 18, md: 24, lg: 32 }

/** Provider logo in one color (currentColor), no tile. Fixed box per size so lists line up. */
export function ProviderLogo({ provider, size = 'md' }: { provider: string; size?: keyof typeof HEIGHT }) {
  const p = PROVIDERS[provider]
  if (provider === 'sandbox' || !p) return <span className={`plogo plogo-${size} plogo-test`} title={p?.name ?? provider}>{provider === 'sandbox' ? 'teste' : provider}</span>
  if (!p.logo) {
    const m = Math.round(HEIGHT[size] * .62)
    return (
      <span className={`plogo plogo-${size} plogo-word`} role="img" aria-label={p.name} title={p.name}>
        {p.mark && <i aria-hidden style={{ width: Math.round(m * (p.ratio ?? 1)), height: m, WebkitMaskImage: `url(${p.mark})`, maskImage: `url(${p.mark})` }} />}
        {p.name}
      </span>
    )
  }
  const h = Math.round(HEIGHT[size] * (p.scale ?? 1))
  return (
    <span className={`plogo plogo-${size}`} role="img" aria-label={p.name} title={p.name}>
      <i style={{ width: Math.round(h * (p.ratio ?? 3)), height: h, WebkitMaskImage: `url(${p.logo})`, maskImage: `url(${p.logo})` }} />
    </span>
  )
}

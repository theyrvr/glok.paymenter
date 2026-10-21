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
  pagbank: { name: 'PagBank', mark: '/logos/pagbank.svg', ratio: 1, series: 3 },
  abacatepay: { name: 'AbacatePay', mark: '/logos/abacatepay.svg', ratio: 29.1 / 29.4, series: 4 },
  kavropay: { name: 'KavroPay', logo: '/logos/kavropay.png', ratio: 1424 / 290, scale: .8, series: 6 },
  sandbox: { name: 'Conta de teste', series: 5 },
}
/** A drawn logo (or symbol + name) exists, so it can stand in for the name */
export const hasLogo = (p: string | null | undefined) => !!(p && (PROVIDERS[p]?.logo || PROVIDERS[p]?.mark))
export const providerName = (p: string | null | undefined) => (p ? PROVIDERS[p]?.name ?? p : '—')
export const seriesVar = (p: string) => `var(--series-${PROVIDERS[p]?.series ?? 5})`

// The SuyPay logo, drawn as strokes on the grid in design/LOGO.md (x-height 40, stroke 10, curves r15).
// Regenerate with `node design/logo/build.mjs`; these paths are its output, so the logo never waits for a font.
const WORDMARK = { w: 272, h: 60, d: "M30 5H13.5A7.5 7.5 0 0 0 13.5 20H18.5A7.5 7.5 0 0 1 18.5 35H2M45 0V20A15 15 0 0 0 75 20M75 0V40M93 0V20A15 15 0 0 0 123 20M123 0V40A15 15 0 0 1 108 55H96M141 0V60M141 20A15 15 0 1 0 171 20A15 15 0 1 0 141 20M219 20A15 15 0 1 0 189 20A15 15 0 1 0 219 20M219 0V40M237 0V20A15 15 0 0 0 267 20M267 0V40A15 15 0 0 1 252 55H240" }
const S = "M30 5H13.5A7.5 7.5 0 0 0 13.5 20H18.5A7.5 7.5 0 0 1 18.5 35H2"
/** The raw strokes, for the brand page (/marca), which draws the grid and the wrong uses around them */
export const LOGO_PATHS = { wordmark: WORDMARK, s: S }

/** The symbol: the "s" in dark ink on a pink tile (radius 24%). For favicons, avatars and tight spaces. */
export function LogoSymbol({ size = 24 }: { size?: number }) {
  return (
    <svg className="logo-symbol" width={size} height={size} viewBox="0 0 48 48" role="img" aria-label="SuyPay">
      <rect width="48" height="48" rx="11.52" fill="var(--logo-tile, #ff3d7f)" />
      <path transform="translate(14.08 11.6) scale(.62)" d={S} fill="none" stroke="#1a0510" strokeWidth="10" />
    </svg>
  )
}

/**
 * The lockup: symbol + "suypay" in the text color. `height` is the x-height + descender of the name in px;
 * the tile is 1.25 x-heights, centred on the x-height. `symbol={false}` leaves the name alone.
 */
export function Logo({ height = 22, symbol = true }: { height?: number; symbol?: boolean }) {
  const tile = 50, gap = 20, top = symbol ? -5 : 0, x = symbol ? tile + gap : 0
  return (
    <svg className="logo" height={(height * (WORDMARK.h - top)) / WORDMARK.h} viewBox={`0 ${top} ${x + WORDMARK.w} ${WORDMARK.h - top}`} role="img" aria-label="SuyPay">
      {symbol && <>
        <rect y={top} width={tile} height={tile} rx={12} fill="var(--logo-tile, #ff3d7f)" />
        <path transform={`translate(${14.08 * tile / 48} ${top + 11.6 * tile / 48}) scale(${.62 * tile / 48})`} d={S} fill="none" stroke="#1a0510" strokeWidth="10" />
      </>}
      <path transform={`translate(${x} 0)`} d={WORDMARK.d} fill="none" stroke="currentColor" strokeWidth="10" />
    </svg>
  )
}

const HEIGHT = { sm: 18, md: 24, lg: 32 }

// Marketing tools SuyPay sends sales to (Integrações): their symbols, same one-color treatment as the accounts
export const TOOLS: Record<string, { name: string; mark: string; ratio?: number }> = {
  utmify: { name: 'Utmify', mark: '/logos/utmify.svg', ratio: 807 / 763 },
  meta: { name: 'Meta', mark: '/logos/meta.svg' },
  tiktok: { name: 'TikTok', mark: '/logos/tiktok.svg' },
}

export function ToolLogo({ tool, size = 'md' }: { tool: string; size?: keyof typeof HEIGHT }) {
  const t = TOOLS[tool]
  if (!t) return null
  const m = Math.round(HEIGHT[size] * .62)
  return (
    <span className={`plogo plogo-${size} plogo-word`} role="img" aria-label={t.name} title={t.name}>
      <i aria-hidden style={{ width: Math.round(m * (t.ratio ?? 1)), height: m, WebkitMaskImage: `url(${t.mark})`, maskImage: `url(${t.mark})` }} />
      {t.name}
    </span>
  )
}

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

/*
 * Line drawings for the three promises under the hero (Linear draws its principles the same way). Built from the
 * logo's own grid: straight lines and quarter curves, one stroke weight, butt caps. Gray lines, the one path that
 * matters in brand pink. Decorative: aria-hidden, the text next to them says it all.
 */
const G = { fill: 'none', stroke: 'currentColor', strokeWidth: 1.25, strokeLinecap: 'butt' as const }
const P = { ...G, stroke: 'var(--brand)', strokeWidth: 2 }

/** One integration in, many accounts out */
export function ArtOne() {
  const ys = [28, 64, 100, 136]
  return (
    <svg viewBox="0 0 280 164" className="art" aria-hidden>
      <rect x="12" y="62" width="40" height="40" rx="10" {...G} />
      {ys.map((y, i) => (
        <g key={y}>
          <path d={`M52 82H130${y === 82 ? '' : `A15 15 0 0 ${y < 82 ? 0 : 1} 145 ${y < 82 ? 67 : 97}V${y < 82 ? y + 15 : y - 15}A15 15 0 0 ${y < 82 ? 1 : 0} 160 ${y}`}H222`} {...(i === 1 ? P : G)} />
          <rect x="222" y={y - 14} width="46" height="28" rx="8" {...(i === 1 ? P : G)} />
        </g>
      ))}
    </svg>
  )
}

/** The same sale priced on every account; the lowest wins */
export function ArtFee() {
  const hs = [96, 70, 120, 44, 84]
  return (
    <svg viewBox="0 0 280 164" className="art" aria-hidden>
      <path d="M16 148H264" {...G} />
      {hs.map((h, i) => <rect key={i} x={28 + i * 48} y={148 - h} width="32" height={h} rx="6" {...(h === 44 ? P : G)} />)}
      <path d="M160 92V76" {...P} />
      <path d="M154 82l6-6 6 6" {...P} />
    </svg>
  )
}

/** A path that meets a closed account and goes around it */
export function ArtDetour() {
  return (
    <svg viewBox="0 0 280 164" className="art" aria-hidden>
      <path d="M16 82H104" {...P} />
      <path d="M104 82H176" {...G} strokeDasharray="4 6" />
      <circle cx="140" cy="82" r="16" {...G} />
      <path d="M133 75l14 14M147 75l-14 14" {...G} />
      <path d="M104 82A15 15 0 0 0 119 67V46A15 15 0 0 1 134 31H146A15 15 0 0 1 161 46V67A15 15 0 0 0 176 82H264" {...P} />
      <rect x="236" y="68" width="28" height="28" rx="8" {...P} />
    </svg>
  )
}

import { useEffect, type ReactNode } from 'react'
import { I } from '../components/icons'
import { ThemeToggle } from '../components/ThemeToggle'
import { docsUrl, money } from '../lib/format'
import { panelUrl } from '../lib/router'
import { Copy, Logo, LOGO_PATHS, LogoSymbol, ProviderLogo } from '../ui'
import { Rise, Roll, Swap, vars } from '../ui/motion'
import { LEGAL } from './Legal'
import { useTicker } from './landing/sim'
import '../styles/site.css'

/*
 * /marca: the brand book, public. What design/LOGO.md and DESIGN.md say, shown instead of described: the logo on
 * its grid, the colors with their codes, the type, the motion running, how we write, and the wrong uses drawn for
 * real (so nobody has to imagine them). Files to download are the same SVGs design/logo/build.mjs writes.
 */

const FILES = '/brand'

const { wordmark: W, s: S_PATH } = LOGO_PATHS
// "pay" starts at the p's stem: used only to draw the wrong "pay in another color"
const PAY_AT = W.d.indexOf('M141')

/** The bare wordmark strokes, for the figures of this page */
function Word({ stroke = 'currentColor', d = W.d, extra }: { stroke?: string; d?: string; extra?: ReactNode }) {
  return <>{extra}<path d={d} fill="none" stroke={stroke} strokeWidth="10" /></>
}

function Sec({ id, kicker, title, lead, children }: { id: string; kicker: string; title: string; lead?: ReactNode; children: ReactNode }) {
  return (
    <section id={id} className="section bk-sec">
      <div className="site-wrap">
        <header className="sec-head">
          <div><span className="kicker sweep on-view">{kicker}</span><Rise text={title} view /></div>
          {lead && <p>{lead}</p>}
        </header>
        {children}
      </div>
    </section>
  )
}

const DOWNLOADS = [
  { t: 'Assinatura', d: 'Símbolo e nome. Topo do site, do painel, do checkout.', files: [['Fundo escuro', 'suypay-lockup-light.svg'], ['Fundo claro', 'suypay-lockup.svg']] },
  { t: 'Nome', d: 'Rodapés e espaços largos e baixos.', files: [['Fundo escuro', 'suypay-wordmark-light.svg'], ['Fundo claro', 'suypay-wordmark.svg']] },
  { t: 'Símbolo', d: 'Favicon, ícone do app, avatar, menos de 24px.', files: [['Rosa', 'suypay-symbol.svg'], ['Uma cor', 'suypay-symbol-mono.svg']] },
] as const

function Pieces() {
  return (
    <div className="bk-pieces">
      {DOWNLOADS.map((p, i) => (
        <article key={p.t} className="bk-piece">
          <div className="bk-stage">
            {i === 0 ? <Logo height={40} /> : i === 1 ? <Logo height={40} symbol={false} /> : <LogoSymbol size={72} />}
          </div>
          <div className="bk-piece-text">
            <h3>{p.t}</h3>
            <p>{p.d}</p>
            <div className="bk-files">
              {p.files.map(([label, file]) => <a key={file} href={`${FILES}/${file}`} download className="bk-file"><I.download width={15} />{label}<span className="mono">SVG</span></a>)}
            </div>
          </div>
        </article>
      ))}
    </div>
  )
}

/* ── the grid: every unit line, the x-height band, and the centre line the stroke is drawn around ── */
function Grid() {
  const cols = Array.from({ length: 29 }, (_, i) => i * 10 - 5)
  const rows = Array.from({ length: 9 }, (_, i) => i * 10 - 15)
  return (
    <figure className="bk-grid" aria-label="A palavra suypay desenhada sobre uma grade de 10 unidades: altura-x 40, traço 10, descendente 20">
      <svg viewBox="-12 -22 296 100" role="img" aria-hidden>
        {cols.map((x) => <line key={`c${x}`} x1={x} x2={x} y1={-15} y2={68} className="bk-g" />)}
        {rows.map((y) => <line key={`r${y}`} x1={-5} x2={277} y1={y} y2={y} className="bk-g" />)}
        <rect x={-5} y={-5} width={282} height={50} className="bk-band" />
        <line x1={-5} x2={277} y1={-5} y2={-5} className="bk-g-on" />
        <line x1={-5} x2={277} y1={45} y2={45} className="bk-g-on" />
        <line x1={-5} x2={277} y1={65} y2={65} className="bk-g-on bk-dash" />
        <Word />
        <path d={W.d} fill="none" className="bk-centre" />
      </svg>
      <figcaption className="bk-measures">
        <span><b className="num">40</b>altura-x</span>
        <span><b className="num">10</b>traço</span>
        <span><b className="num">15</b>raio das curvas</span>
        <span><b className="num">20</b>descendente</span>
        <span><b className="num">8</b>entre letras</span>
      </figcaption>
    </figure>
  )
}

function Clearspace() {
  return (
    <div className="bk-two">
      <figure className="bk-panel">
        <div className="bk-stage bk-stage-tall">
          <div className="bk-clear"><Logo height={36} /></div>
        </div>
        <figcaption><b>Área de proteção</b>Um quadrado do símbolo em volta de tudo. Nada entra nesse espaço: texto, borda, outra logo.</figcaption>
      </figure>
      <figure className="bk-panel">
        <div className="bk-stage bk-stage-tall bk-sizes">
          <span><Logo height={16} /><small className="mono">16px</small></span>
          <span><LogoSymbol size={16} /><small className="mono">16px</small></span>
          <span><LogoSymbol size={24} /><small className="mono">24px</small></span>
        </div>
        <figcaption><b>Tamanho mínimo</b>O nome a partir de 16px de altura. Abaixo disso, só o símbolo, que lê até em favicon.</figcaption>
      </figure>
    </div>
  )
}

const COLORS = [
  { name: 'Rosa SuyPay', hex: '#ff3d7f', ink: '#1a0510', note: 'A marca no tema escuro. Texto em cima dele é a tinta, nunca branco.' },
  { name: 'Rosa fundo claro', hex: '#d8135c', ink: '#ffffff', note: 'A marca no tema claro, mais fundo, para o texto branco passar.' },
  { name: 'Tinta', hex: '#1a0510', ink: '#f7f3f5', note: 'O “s” do símbolo e o texto sobre o rosa.' },
  { name: 'Grafite', hex: '#0c0b0d', ink: '#f7f3f5', note: 'Fundo do tema escuro, puxado para o rosa.' },
  { name: 'Papel', hex: '#f7f4f2', ink: '#140f12', note: 'Fundo do tema claro.' },
  { name: 'Branco quente', hex: '#f7f3f5', ink: '#140f12', note: 'Texto no escuro e a logo sobre fundo escuro.' },
]

function Colors() {
  return (
    <>
      <div className="bk-colors">
        {COLORS.map((c) => (
          <article key={c.hex} className="bk-color">
            <div className="bk-chip" style={vars({ '--c': c.hex, '--ci': c.ink })}><span>Aa</span></div>
            <div className="bk-color-text">
              <h3>{c.name}</h3>
              <Copy text={c.hex} label={<span className="mono">{c.hex}</span>} />
              <p>{c.note}</p>
            </div>
          </article>
        ))}
      </div>
      <div className="bk-ratio" aria-label="Proporção de cor: quase tudo neutro, o rosa em pouco">
        <i style={vars({ '--w': 62, '--c': 'var(--bg)' })} /><i style={vars({ '--w': 22, '--c': 'var(--surface-2)' })} /><i style={vars({ '--w': 11, '--c': 'var(--text)' })} /><i style={vars({ '--w': 5, '--c': 'var(--brand)' })} />
      </div>
      <p className="bk-note">Quase tudo é neutro. O rosa aparece pouco e marca o que importa: o botão principal, o item escolhido, o marcador que anda. Azul, verde, laranja e violeta são das contas que conectamos; erro é laranja-avermelhado para nunca parecer a marca.</p>
    </>
  )
}

function Type() {
  return (
    <div className="bk-two">
      <figure className="bk-panel bk-type">
        <div className="bk-specimen">Aa</div>
        <figcaption>
          <b>Onest</b>Tudo o que se lê: títulos, textos, números. Pesos 400, 500, 600 e 650 nos títulos grandes, com o espaço entre letras apertado.
          <div className="bk-weights"><span style={{ fontWeight: 400 }}>Regular</span><span style={{ fontWeight: 500 }}>Médio</span><span style={{ fontWeight: 600 }}>Semi</span><span style={{ fontWeight: 650 }}>Forte</span></div>
        </figcaption>
      </figure>
      <figure className="bk-panel bk-type">
        <div className="bk-specimen bk-mono">pay_8f2k</div>
        <figcaption><b>JetBrains Mono</b>Só para o que se copia: ids, chaves, códigos, linha digitável. Em letras pequenas e maiúsculas, para as legendas técnicas das cenas.</figcaption>
      </figure>
    </div>
  )
}

const WORDS = ['Pix', 'Boleto', 'Cartão']
const VALUES = [8990, 42000, 3500, 19900]

function Motion() {
  const [ref, tick] = useTicker<HTMLDivElement>(1800)
  const at = tick % 4
  return (
    <div className="bk-motion" ref={ref}>
      <figure className="bk-panel">
        <div className="bk-stage bk-stage-tall"><b className="bk-big"><Roll value={money(VALUES[tick % VALUES.length])} slots={6} /></b></div>
        <figcaption><b>Números que rolam</b>Um valor que muda gira como um odômetro, dígito por dígito, sem piscar.</figcaption>
      </figure>
      <figure className="bk-panel">
        <div className="bk-stage bk-stage-tall"><b className="bk-big"><Swap k={tick}>{WORDS[tick % WORDS.length]}</Swap></b></div>
        <figcaption><b>Palavras que trocam</b>A antiga sobe e some, a nova sobe de baixo, no mesmo lugar.</figcaption>
      </figure>
      <figure className="bk-panel">
        <div className="bk-stage bk-stage-tall">
          <div className="bk-marker" style={vars({ '--i': at })}>
            <i className="sc-mark" />
            {['efi', 'mercadopago', 'stripe', 'asaas'].map((p, i) => <span key={p} className={i === at ? 'is-on' : ''}><ProviderLogo provider={p} size="sm" /></span>)}
          </div>
        </div>
        <figcaption><b>Um marcador</b>Uma linha rosa só, que desliza até o escolhido. Os lugares nunca mudam.</figcaption>
      </figure>
    </div>
  )
}

const VOICE = [
  { yes: 'A venda foi pelo Asaas e saiu R$ 0,49 mais barata.', no: 'Otimizamos seu roteamento transacional de forma inteligente.', why: 'O que aconteceu, com o número. Sem adjetivo.' },
  { yes: 'O Mercado Pago recusou o cartão. Peça outro cartão ou ofereça Pix.', no: 'Erro 402: card_declined.', why: 'Erro em português, com o que fazer agora.' },
  { yes: 'A SuyPay conecta as suas contas.', no: 'O SuyPay conecta suas contas.', why: 'A marca é feminina: a SuyPay. Em texto, “SuyPay”; a logo é sempre minúscula.' },
  { yes: 'O dinheiro cai direto na sua conta.', no: 'Somos uma solução completa de pagamentos.', why: 'Frase curta, do ponto de vista de quem vende.' },
]

function Voice() {
  return (
    <div className="bk-voice">
      {VOICE.map((v) => (
        <article key={v.yes} className="bk-say">
          <p className="bk-yes"><I.checkCircle width={18} />{v.yes}</p>
          <p className="bk-no"><I.xCircle width={18} />{v.no}</p>
          <small>{v.why}</small>
        </article>
      ))}
    </div>
  )
}

/* ── wrong uses, drawn for real ── */
const DONT: { t: string; art: ReactNode }[] = [
  { t: 'Esticar ou apertar', art: <span style={{ display: 'inline-block', transform: 'scaleX(1.45)' }}><Logo height={26} /></span> },
  { t: 'Girar ou inclinar', art: <span style={{ display: 'inline-block', transform: 'rotate(-9deg) skewX(-8deg)' }}><Logo height={26} /></span> },
  {
    t: 'Gradiente', art: (
      <svg viewBox="-6 -6 284 72" height={34} aria-hidden>
        <defs><linearGradient id="bk-grad" x1="0" x2="1"><stop offset="0" stopColor="#ff3d7f" /><stop offset="1" stopColor="#7a5ae0" /></linearGradient></defs>
        <Word stroke="url(#bk-grad)" />
      </svg>
    ),
  },
  {
    t: 'Contorno', art: (
      <svg viewBox="-8 -8 288 76" height={34} aria-hidden>
        <path d={W.d} fill="none" stroke="currentColor" strokeWidth="12" /><path d={W.d} fill="none" stroke="var(--bg)" strokeWidth="8" />
      </svg>
    ),
  },
  {
    t: '“pay” de outra cor', art: (
      <svg viewBox="-6 -6 284 72" height={34} aria-hidden>
        <Word d={W.d.slice(0, PAY_AT)} /><Word d={W.d.slice(PAY_AT)} stroke="var(--brand)" />
      </svg>
    ),
  },
  { t: 'Sombra ou brilho', art: <span style={{ display: 'inline-block', filter: 'drop-shadow(0 0 10px var(--brand)) drop-shadow(3px 4px 0 rgba(0,0,0,.5))' }}><Logo height={26} /></span> },
  {
    t: 'Símbolo dentro de outra forma', art: (
      <svg viewBox="0 0 64 64" height={52} aria-hidden>
        <circle cx="32" cy="32" r="31" fill="none" stroke="currentColor" strokeWidth="2" />
        <rect x="12" y="12" width="40" height="40" rx="9.6" fill="#ff3d7f" />
        <path transform="translate(23.7 21.7) scale(.52)" d={S_PATH} fill="none" stroke="#1a0510" strokeWidth="10" />
      </svg>
    ),
  },
  { t: 'Digitar em outra fonte', art: <span className="bk-typed"><LogoSymbol size={26} />suypay</span> },
  { t: 'Trocar a cor do símbolo', art: <span style={vars({ '--logo-tile': '#3987e5' })}><Logo height={26} /></span> },
]

function Donts() {
  return (
    <div className="bk-donts">
      {DONT.map((d) => (
        <figure key={d.t} className="bk-dont">
          <div className="bk-dont-art">{d.art}</div>
          <figcaption><I.xCircle width={16} />{d.t}</figcaption>
        </figure>
      ))}
    </div>
  )
}

const ICONS = ['card', 'wallet', 'repeat', 'route', 'shield', 'link', 'qr', 'barcode'] as const

function Details() {
  return (
    <div className="bk-two">
      <figure className="bk-panel">
        <div className="bk-stage bk-stage-tall bk-icons">{ICONS.map((k) => { const Ic = I[k]; return <Ic key={k} width={26} height={26} /> })}</div>
        <figcaption><b>Ícones Solar</b>Traço fino (Linear) em tudo; no item ativo do menu, a versão cheia (Bold Duotone). Nada de ícone de outra família.</figcaption>
      </figure>
      <figure className="bk-panel">
        <div className="bk-stage bk-stage-tall bk-provs">{['mercadopago', 'asaas', 'efi', 'stripe'].map((p) => <ProviderLogo key={p} provider={p} size="md" />)}</div>
        <figcaption><b>Logos das contas</b>Arquivos oficiais, numa cor só (a do texto), sem quadradinho atrás. Elas ficam em segundo plano; a SuyPay, não.</figcaption>
      </figure>
    </div>
  )
}

export function Brand() {
  useEffect(() => { if (!location.hash) window.scrollTo(0, 0) }, [])
  const links = [['#logo', 'Logo'], ['#cor', 'Cor'], ['#tipografia', 'Tipografia'], ['#movimento', 'Movimento'], ['#escrita', 'Escrita'], ['#nao-fazer', 'Não fazer']]
  return (
    <div className="site brandbook">
      <header className="site-nav">
        <div className="site-wrap">
          <a href="/" className="site-logo" aria-label="SuyPay, início"><Logo height={22} /></a>
          <nav className="site-links">{links.map(([href, label]) => <a key={href} href={href}>{label}</a>)}</nav>
          <div className="site-cta"><ThemeToggle /><a href={panelUrl('/')} className="btn btn-primary btn-sm">Abrir painel</a></div>
        </div>
      </header>

      <section className="bk-hero">
        <div className="site-wrap">
          <span className="kicker sweep">Marca</span>
          <Rise as="h1" text="A marca SuyPay." />
          <p className="lead">A logo, as cores, a letra e o jeito de falar. Tudo o que você precisa para usar a SuyPay direito, e o que deixa ela de ser ela.</p>
          <div className="hero-ctas">
            <a href={`${FILES}/suypay-lockup-light.svg`} download className="btn btn-primary btn-lg"><I.download />Baixar a logo</a>
            <a href="#nao-fazer" className="btn btn-secondary btn-lg">O que não fazer</a>
          </div>
        </div>
      </section>

      <Sec id="logo" kicker="Logo" title="Desenhada, não digitada." lead="Três peças. Use a assinatura sempre que couber; o nome sozinho onde o espaço é largo e baixo; o símbolo onde é pequeno.">
        <Pieces />
      </Sec>

      <Sec id="construcao" kicker="Construção" title="Uma grade, um traço." lead={<>Só retas e círculos sobre uma grade de 10. A mesma curva em U faz o u, o y, o p e o a. O “s” são duas meias-voltas: a venda que vai por uma conta e volta pela outra.</>}>
        <Grid />
        <Clearspace />
      </Sec>

      <Sec id="cor" kicker="Cor" title="Um rosa, muito neutro." lead="O símbolo é sempre rosa com o “s” escuro, nos dois temas. É a única peça que não troca de cor; o nome usa a cor do texto.">
        <Colors />
      </Sec>

      <Sec id="tipografia" kicker="Tipografia" title="Onest e uma mono." lead="A logo não depende de fonte. A Onest escreve todo o resto; a JetBrains Mono, só o que se copia.">
        <Type />
      </Sec>

      <Sec id="movimento" kicker="Movimento" title="Três gestos, nada mais." lead="Site, painel e checkout se mexem com o mesmo vocabulário, e sempre sozinhos: ninguém precisa clicar para ver.">
        <Motion />
      </Sec>

      <Sec id="escrita" kicker="Escrita" title="Como a SuyPay fala." lead="Português de quem vende, frase curta, o número no lugar do adjetivo. Sem jargão técnico fora da documentação.">
        <Voice />
      </Sec>

      <Sec id="nao-fazer" kicker="Não fazer" title="O que tira a SuyPay de ser a SuyPay." lead="Se precisar de uma versão que não está aqui, peça. Não improvise sobre a logo.">
        <Donts />
      </Sec>

      <Sec id="detalhes" kicker="Detalhes" title="Ícones e as outras marcas.">
        <Details />
      </Sec>

      <section className="section bk-end">
        <div className="site-wrap">
          <h2>Vai usar a marca num material?</h2>
          <p>Para parceria, imprensa ou uma integração que mostre a SuyPay, escreva para <a className="link" href={`mailto:${LEGAL.brandEmail}`}>{LEGAL.brandEmail}</a>. As marcas das contas que conectamos pertencem aos seus donos.</p>
          <div className="hero-ctas">
            <a href={`${FILES}/suypay-symbol.svg`} download className="btn btn-secondary btn-lg"><I.download />Símbolo</a>
            <a href={docsUrl()} className="btn btn-secondary btn-lg">Documentação</a>
          </div>
        </div>
      </section>

      <footer className="site-foot bk-foot">
        <div className="site-wrap">
          <div className="foot-legal">
            <small>© {new Date().getFullYear()} SuyPay · <a href="/privacidade">Privacidade</a> · <a href="/termos">Termos</a></small>
          </div>
        </div>
      </footer>
    </div>
  )
}

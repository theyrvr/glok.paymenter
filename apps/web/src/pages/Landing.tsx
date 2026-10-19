import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { I } from '../components/icons'
import { ThemeToggle } from '../components/ThemeToggle'
import { docsUrl, money } from '../lib/format'
import { useSession } from '../lib/session'
import { Logo, ProviderLogo, Sheet } from '../ui'
import { FailoverViz, FeeViz, PixAutoViz, ReconcileViz } from './landing/FeatureViz'
import { Numbers } from './landing/Numbers'
import { LiveDemo } from './landing/LiveDemo'
import { ACCOUNTS, feeOf } from './landing/sim'
import '../styles/site.css'

function Savings() {
  const [volume, setVolume] = useState(5_000_000)
  const [mix, setMix] = useState(60)
  // priciest vs. cheapest account per method, on a typical ticket
  const saved = useMemo(() => {
    const ticket = 15000
    const sales = Math.max(1, Math.round(volume / ticket))
    const pix = Math.round(sales * (mix / 100)), card = sales - pix
    const cost = (pick: (xs: number[]) => number) =>
      pix * pick(ACCOUNTS.map((a) => feeOf(a, 'pix', ticket))) + card * pick(ACCOUNTS.map((a) => feeOf(a, 'card', ticket)))
    return cost((xs) => Math.max(...xs)) - cost((xs) => Math.min(...xs))
  }, [volume, mix])
  return (
    <div className="calc">
      <div className="calc-inputs">
        <label className="calc-field">
          <span>Quanto você vende por mês</span>
          <b className="num">{money(volume)}</b>
          <input className="range" type="range" min={500_000} max={50_000_000} step={100_000} value={volume} onChange={(e) => setVolume(Number(e.target.value))} style={{ ['--p' as string]: `${((volume - 500_000) / 49_500_000) * 100}%` }} />
        </label>
        <label className="calc-field">
          <span>Quanto disso é Pix (o resto, cartão)</span>
          <b className="num">{mix}%</b>
          <input className="range" type="range" min={0} max={100} step={5} value={mix} onChange={(e) => setMix(Number(e.target.value))} style={{ ['--p' as string]: `${mix}%` }} />
        </label>
      </div>
      <div className="calc-out">
        <span>Diferença entre a conta mais cara e a mais barata</span>
        <b className="num">{money(saved)}<small> por mês</small></b>
        <p className="num">{money(saved * 12)} por ano.</p>
        <small className="calc-note">Com taxas públicas de cada conta e ticket médio de R$ 150. As suas taxas negociadas podem ser outras.</small>
      </div>
    </div>
  )
}

const BRANDS = ['mercadopago', 'asaas', 'efi', 'stripe', 'pagarme', 'appmax', 'woovi', 'inter', 'wyvipay', 'clownpay', 'evopay', 'tribopay', 'rivoopay', 'invictuspay', 'pagmaster']

const WAYS = [
  { icon: 'card' as const, t: 'Pelo painel', d: 'Escreva o valor e o nome do cliente. Em segundos você tem o Pix, o boleto ou o cartão aprovado.' },
  { icon: 'share' as const, t: 'Por link', d: 'Cada cobrança tem uma página com o QR Code e o boleto. Mande pelo WhatsApp: ela avisa sozinha quando o cliente paga.' },
  { icon: 'code' as const, t: 'Direto do seu site', d: 'Quem cuida do seu site liga a Glok uma vez. Depois disso, trocar ou somar contas não muda nada lá.', docs: true },
]

const FAQ = [
  { q: 'A Glok fica com o meu dinheiro?', a: 'Não. O pagamento cai direto na sua conta (Mercado Pago, Asaas, Efí, Stripe, Appmax ou Woovi). A Glok só decide por qual delas a cobrança passa e acompanha o resultado.' },
  { q: 'Preciso abrir conta nova?', a: 'Não. Você conecta as contas que já tem. Se ainda não tem nenhuma, comece pela conta de teste e conecte a de verdade depois.' },
  { q: 'Tenho que saber programar?', a: 'Não. Você cria a cobrança no painel e manda o link para o cliente pelo WhatsApp ou e-mail. Se tiver um site, quem cuida dele liga a Glok uma vez e pronto.' },
  { q: 'Dá para cobrar mensalidade?', a: 'Dá, com o Pix Automático. O cliente aprova uma vez no app do banco e o valor sai sozinho todo mês, sem boleto e sem lembrete. Funciona com Asaas e Woovi.' },
  { q: 'E se o cliente pedir o dinheiro de volta?', a: 'O aviso chega na Glok com o prazo para responder, seja MED no Pix ou chargeback no cartão. Em algumas contas você já responde por ali mesmo.' },
  { q: 'O que acontece se uma conta sair do ar?', a: 'A cobrança é feita na próxima conta conectada, na mesma hora. Seu cliente paga normalmente.' },
  { q: 'Posso usar com a minha equipe?', a: 'Sim. Convide pessoas por link e escolha o que cada uma pode fazer. Se você atende várias empresas, cada uma fica separada.' },
]

function Faq() {
  const [open, setOpen] = useState<number | null>(null)
  return (
    <div className="faq">
      {FAQ.map((f, i) => (
        <div key={i} className={`faq-item ${open === i ? 'is-open' : ''}`}>
          <button type="button" onClick={() => setOpen(open === i ? null : i)} aria-expanded={open === i}>
            <span>{f.q}</span><span className="faq-ic"><I.plus /></span>
          </button>
          <div className="faq-a"><div><p>{f.a}</p></div></div>
        </div>
      ))}
    </div>
  )
}

const STEPS = [
  { t: 'Conecte suas contas', d: 'As que você já usa: Mercado Pago, Asaas, Efí, Stripe, Appmax ou Woovi. Para experimentar, a conta de teste não pede cadastro.' },
  { t: 'Cobre do jeito que preferir', d: 'Crie a cobrança no painel e mande o link, ou deixe o seu site criar sozinho. Pix, boleto e cartão funcionam igual em qualquer conta.' },
  { t: 'Acompanhe num lugar só', d: 'Vendas, taxas, devoluções e quanto cai em cada conta, sem abrir vários painéis.' },
]

const FEATURES = [
  { t: 'Taxa menor em cada cobrança', d: 'Antes de cobrar, a Glok calcula quanto cada conta cobraria por aquela venda e manda pela mais barata. Se preferir, crie regras: boleto sempre no Asaas, cartão acima de R$ 1.000 no Stripe.', viz: FeeViz },
  { t: 'Nenhuma venda perdida', d: 'Erro, lentidão ou limite de uso fazem a Glok tentar a próxima conta na hora. Depois de três falhas seguidas, a conta fica de fora por um minuto e volta sozinha.', viz: FailoverViz },
  { t: 'Mensalidade sem boleto', d: 'Com o Pix Automático, o cliente aprova uma vez no app do banco e paga sozinho todo mês. Você não manda lembrete, ele não esquece de pagar.', viz: PixAutoViz },
  { t: 'Tudo conferido de madrugada', d: 'A Glok compara cada venda com o que a conta registrou: situação, taxa e valor que vai cair. O que estiver diferente é corrigido e fica anotado.', viz: ReconcileViz },
]

export function Landing() {
  const { status } = useSession()
  const [menu, setMenu] = useState(false)
  const authed = status === 'authenticated'
  const cta = authed ? '/app' : '/login'

  const links = [
    { href: '#como-funciona', label: 'Como funciona' },
    { href: '#recursos', label: 'Recursos' },
    { href: '#cobrar', label: 'Como cobrar' },
    { href: docsUrl(), label: 'Documentação' },
  ]

  return (
    <div className="site">
      <header className="site-nav">
        <div className="site-wrap">
          <a href="/" className="site-logo"><Logo height={22} /></a>
          <nav className="site-links">{links.map((l) => <a key={l.label} href={l.href}>{l.label}</a>)}</nav>
          <div className="site-cta">
            {!authed && <Link to="/login" className="site-login">Entrar</Link>}
            <Link to={cta} className="btn btn-primary btn-sm">{authed ? 'Abrir painel' : 'Criar conta'}</Link>
            <button className="icon-btn site-menu" onClick={() => setMenu(true)} aria-label="Menu"><I.menu /></button>
          </div>
        </div>
      </header>
      <Sheet open={menu} onClose={() => setMenu(false)}>
        <nav className="site-sheet">
          {links.map((l) => <a key={l.label} href={l.href} onClick={() => setMenu(false)}>{l.label}</a>)}
          <div className="row" style={{ justifyContent: 'space-between' }}><span className="muted small">Tema</span><ThemeToggle /></div>
          <Link to={cta} className="btn btn-primary btn-lg btn-block">{authed ? 'Abrir painel' : 'Criar conta'}</Link>
          {!authed && <Link to="/login" className="btn btn-ghost btn-lg btn-block">Entrar</Link>}
        </nav>
      </Sheet>

      <section className="hero">
        <div className="site-wrap">
          <div className="hero-copy">
            <h1>Cada venda pela conta que cobra menos.</h1>
            <div className="hero-side">
              <p className="lead">A Glok liga as contas onde você já recebe. Em cada cobrança, escolhe a que cobra menos. Se uma estiver fora do ar, a venda vai pela próxima.</p>
              <div className="hero-ctas">
                <Link to={cta} className="btn btn-primary btn-lg">{authed ? 'Abrir painel' : 'Criar conta'}</Link>
                <a href={docsUrl('/quickstart')} className="btn btn-secondary btn-lg">Ler a documentação</a>
              </div>
            </div>
          </div>
          <LiveDemo />
          <div className="brands" aria-label="Contas que você pode conectar">
            <span>Conecta com as contas que você já tem</span>
            <div>{BRANDS.map((id) => <ProviderLogo key={id} provider={id} size="lg" />)}</div>
          </div>
        </div>
      </section>

      <section className="section statement">
        <div className="site-wrap">
          <p>A Glok fica entre o seu negócio e as contas onde você recebe. <span>Você cria a cobrança uma vez. Ela escolhe a conta, desvia de quem está fora do ar, avisa quando o dinheiro entra e confere tudo de madrugada.</span></p>
        </div>
      </section>

      <Numbers />

      <section className="section" id="como-funciona">
        <div className="site-wrap">
          <header className="sec-head">
            <span className="kicker">Como funciona</span>
            <h2>Conecte uma vez. A Glok escolhe em cada cobrança.</h2>
          </header>
          <ol className="how">
            {STEPS.map((s, i) => (
              <li key={s.t}>
                <span className="how-n num">0{i + 1}</span>
                <h3>{s.t}</h3>
                <p>{s.d}</p>
              </li>
            ))}
          </ol>
        </div>
      </section>

      <section className="section" id="recursos">
        <div className="site-wrap">
          <header className="sec-head">
            <span className="kicker">Recursos</span>
            <h2>O que acontece depois que você conecta.</h2>
          </header>
          <div className="features">
            {FEATURES.map((f) => (
              <article key={f.t} className="feat">
                <h3>{f.t}</h3>
                <p>{f.d}</p>
                <f.viz />
              </article>
            ))}
          </div>
        </div>
      </section>

      <section className="section">
        <div className="site-wrap">
          <header className="sec-head">
            <span className="kicker">Faça a conta</span>
            <h2>Quanto você paga a mais usando uma conta só.</h2>
          </header>
          <Savings />
        </div>
      </section>

      <section className="section" id="cobrar">
        <div className="site-wrap">
          <header className="sec-head">
            <span className="kicker">Como cobrar</span>
            <h2>Três jeitos de cobrar. Todos passam pela conta mais barata.</h2>
          </header>
          <div className="ways">
            {WAYS.map((w) => {
              const Ic = I[w.icon]
              return (
                <article key={w.t} className="way">
                  <span className="way-ic"><Ic /></span>
                  <h3>{w.t}</h3>
                  <p>{w.d}</p>
                  {w.docs && <a href={docsUrl('/quickstart')} className="link">Ver o guia para o seu site <I.arrow /></a>}
                </article>
              )
            })}
          </div>
        </div>
      </section>

      <section className="section">
        <div className="site-wrap faq-wrap">
          <header className="sec-head"><span className="kicker">Perguntas</span><h2>Antes de começar.</h2></header>
          <Faq />
        </div>
      </section>

      <section className="final">
        <div className="site-wrap final-inner">
          <div>
            <h2>Faça a primeira cobrança de teste agora.</h2>
            <p>Entre com o GitHub. A conta de teste já vem pronta, sem cadastro em lugar nenhum.</p>
          </div>
          <Link to={cta} className="btn btn-primary btn-lg"><I.github width={18} />{authed ? 'Abrir painel' : 'Entrar com GitHub'}</Link>
        </div>
      </section>

      <footer className="site-foot">
        <div className="site-wrap">
          <Logo height={18} />
          <nav>{links.map((l) => <a key={l.label} href={l.href}>{l.label}</a>)}</nav>
          <small>© {new Date().getFullYear()} Glok. As marcas das contas que você conecta pertencem aos seus donos.</small>
        </div>
      </footer>
    </div>
  )
}

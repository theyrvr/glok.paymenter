import { useMemo, useState } from 'react'
import { I } from '../components/icons'
import { ThemeToggle } from '../components/ThemeToggle'
import { AppDownload, useAppOs } from '../components/AppDownload'
import { docsUrl, money } from '../lib/format'
import { panelUrl } from '../lib/router'
import { useSession } from '../lib/session'
import { Logo, ProviderLogo, Rise, Sheet } from '../ui'
import { Faq } from '../components/Faq'
import { PlanColumns } from '../components/Plans'
import type { BillingPlan } from '../lib/plans'
import { Numbers } from './landing/Numbers'
import { FailoverScene, HeroBoard, PixAutoScene, ReconcileScene, RoutingScene } from './landing/Scenes'
import { Tutorial } from './landing/Tutorial'
import { ChapterRail } from './landing/Rail'
import { ACCOUNTS, byId, feeOf } from './landing/sim'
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

const BRANDS = ['mercadopago', 'asaas', 'efi', 'stripe', 'pagarme', 'appmax', 'woovi', 'inter', 'pagbank', 'abacatepay']

const WAYS = [
  { icon: 'card' as const, t: 'Pelo painel', d: 'Escreva o valor e o nome do cliente. Em segundos você tem o Pix, o boleto ou o cartão aprovado.' },
  { icon: 'share' as const, t: 'Por link', d: 'Cada cobrança tem uma página com o QR Code e o boleto. Mande pelo WhatsApp: ela avisa sozinha quando o cliente paga.' },
  { icon: 'code' as const, t: 'Direto do seu site', d: 'Quem cuida do seu site liga a Sarah uma vez. Depois disso, trocar ou somar contas não muda nada lá.', docs: true },
]

const FAQ = [
  { q: 'A Sarah fica com o meu dinheiro?', a: 'Não. O pagamento cai direto na sua conta (Mercado Pago, Asaas, Efí, Stripe, Appmax ou Woovi). A Sarah só decide por qual delas a cobrança passa e acompanha o resultado.' },
  { q: 'Preciso abrir conta nova?', a: 'Não. Você conecta as contas que já tem. Se ainda não tem nenhuma, comece pela conta de teste e conecte a de verdade depois.' },
  { q: 'Tenho que saber programar?', a: 'Não. Você cria a cobrança no painel e manda o link para o cliente pelo WhatsApp ou e-mail. Se tiver um site, quem cuida dele liga a Sarah uma vez e pronto.' },
  { q: 'Dá para cobrar mensalidade?', a: 'Dá, com o Pix Automático. O cliente aprova uma vez no app do banco e o valor sai sozinho todo mês, sem boleto e sem lembrete. Funciona com Asaas e Woovi.' },
  { q: 'E se o cliente pedir o dinheiro de volta?', a: 'O aviso chega na Sarah com o prazo para responder, seja MED no Pix ou chargeback no cartão. Em algumas contas você já responde por ali mesmo.' },
  { q: 'O que acontece se uma conta sair do ar?', a: 'A cobrança é feita na próxima conta conectada, na mesma hora. Seu cliente paga normalmente.' },
  { q: 'Posso usar com a minha equipe?', a: 'Sim. Convide pessoas por link e escolha o que cada uma pode fazer. Se você atende várias empresas, cada uma fica separada.' },
]

/** Three promises under the hero: one big number each (Apple's highlights), a title, two sentences, hairlines between */
const PROMISES = [
  { n: String(BRANDS.length), u: 'contas numa integração só', t: 'Uma integração, todas as contas', d: 'Conecte uma vez e use quantas contas quiser. Trocar ou somar uma conta não muda nada no seu site.' },
  { n: money(feeOf(byId('mercadopago'), 'pix', 8990)), u: `num Pix de R$ 89,90, em vez de ${money(feeOf(byId('asaas'), 'pix', 8990))}`, t: 'A menor taxa em cada venda', d: 'Antes de cobrar, a Sarah calcula quanto cada conta cobraria por aquela venda e manda pela mais barata.' },
  { n: '60 s', u: 'de descanso para a conta que falhou', t: 'Sempre no ar', d: 'Se uma conta falha ou fica lenta, a venda segue pela próxima na hora. Depois de três falhas, a conta descansa e volta sozinha.' },
]

/** Feature chapters: text on one side, the typeset scene of what happens on the other (sides alternate) */
const CHAPTERS = [
  { id: 'regras', k: 'Roteamento', t: 'A conta certa para cada venda.', d: 'Deixe a Sarah escolher a mais barata, ou escreva regras com as suas palavras: boleto sempre no Asaas, cartão acima de R$ 1.000 no Stripe. A primeira regra que combina decide.', fig: RoutingScene },
  { id: 'desvio', k: 'Sem queda', t: 'Uma conta caiu. A venda, não.', d: 'Erro, lentidão ou limite de uso fazem a Sarah tentar a próxima conta no mesmo instante. Depois de três falhas seguidas, a conta descansa um minuto e volta sozinha.', fig: FailoverScene },
  { id: 'pix-automatico', k: 'Pix Automático', t: 'Mensalidade que se paga sozinha.', d: 'O cliente autoriza uma vez no app do banco. Todo mês o valor sai sozinho, sem boleto, sem lembrete e sem esquecimento.', fig: PixAutoScene },
  { id: 'conferencia', k: 'Conferência', t: 'Tudo conferido enquanto você dorme.', d: 'De madrugada, a Sarah compara cada venda com o que a conta registrou: situação, taxa e quanto vai cair. O que estiver diferente é corrigido e fica anotado.', fig: ReconcileScene },
]

/** The chapters on the side rail, in page order (landing/Rail.tsx) */
const RAIL = [
  { id: 'topo', label: 'Início' },
  ...CHAPTERS.map((c) => ({ id: c.id, label: c.k })),
  { id: 'como-funciona', label: 'Como funciona' },
  { id: 'planos', label: 'Planos' },
  { id: 'cobrar', label: 'Como cobrar' },
  { id: 'seguranca', label: 'Segurança' },
  { id: 'perguntas', label: 'Perguntas' },
]

const TRUST = [
  { icon: 'wallet' as const, t: 'O dinheiro não passa por nós', d: 'Cada pagamento cai direto na conta que você conectou. A Sarah decide o caminho e acompanha; nunca segura o seu saldo.' },
  { icon: 'lock' as const, t: 'Chaves guardadas com criptografia', d: 'As credenciais das suas contas ficam cifradas (AES-256) e nunca voltam para a tela depois de salvas.' },
  { icon: 'shield' as const, t: 'Todo aviso é conferido', d: 'Antes de marcar uma venda como paga, a Sarah confere a assinatura do aviso ou pergunta de novo para a conta.' },
  { icon: 'users' as const, t: 'Cada pessoa vê o que deve', d: 'Convide a equipe com cargos: quem cuida do financeiro, quem só acompanha, quem mexe nas chaves.' },
]

/** Section title on the left, one sentence on the right (wide screens). One title per section, kicker in gray. */
function SecHead({ kicker, title, children }: { kicker: string; title: string; children?: React.ReactNode }) {
  return (
    <header className="sec-head">
      <div><span className="kicker sweep on-view">{kicker}</span><Rise text={title} view /></div>
      {children && <p>{children}</p>}
    </header>
  )
}

export function Landing() {
  const { status } = useSession()
  const [menu, setMenu] = useState(false)
  const os = useAppOs()
  const [getApp, setGetApp] = useState(false)
  const authed = status === 'authenticated'
  const cta = panelUrl(authed ? '/' : '/login')
  const ctaLabel = authed ? 'Abrir painel' : 'Criar conta'

  const links = [
    { href: '#como-funciona', label: 'Como funciona' },
    { href: '#planos', label: 'Planos' },
    { href: '#recursos', label: 'Recursos' },
    { href: '#seguranca', label: 'Segurança' },
    { href: '#cobrar', label: 'Como cobrar' },
    { href: docsUrl(), label: 'Documentação' },
  ]
  const planCta = (plan: BillingPlan) => {
    const path = `/settings/billing?plan=${plan}&interval=monthly`
    return {
      href: authed ? panelUrl(path) : panelUrl(`/login?redirect=${encodeURIComponent(`/app${path}`)}`),
      label: authed ? 'Ver no painel' : `Ver ${plan === 'impulso' ? 'Impulso' : plan === 'fluxo' ? 'Fluxo' : 'Escala'}`,
    }
  }

  return (
    <div className="site">
      <header className="site-nav">
        <div className="site-wrap">
          <a href="/" className="site-logo"><Logo height={22} /></a>
          <nav className="site-links">{links.map((l) => <a key={l.label} href={l.href}>{l.label}</a>)}</nav>
          <div className="site-cta">
            {os && <button type="button" className="site-app" onClick={() => setGetApp(true)}><I.download width={16} />Baixar o app</button>}
            {!authed && <a href={panelUrl('/login')} className="site-login">Entrar</a>}
            <a href={cta} className="btn btn-primary btn-sm">{ctaLabel}</a>
            <button className="icon-btn site-menu" onClick={() => setMenu(true)} aria-label="Menu"><I.menu /></button>
          </div>
        </div>
      </header>
      <Sheet open={menu} onClose={() => setMenu(false)}>
        <nav className="site-sheet">
          {links.map((l) => <a key={l.label} href={l.href} onClick={() => setMenu(false)}>{l.label}</a>)}
          <div className="row" style={{ justifyContent: 'space-between' }}><span className="muted small">Tema</span><ThemeToggle /></div>
          <a href={cta} className="btn btn-primary btn-lg btn-block">{ctaLabel}</a>
          {os && <button type="button" className="btn btn-secondary btn-lg btn-block" onClick={() => { setMenu(false); setGetApp(true) }}><I.download width={18} />Baixar o app</button>}
          {!authed && <a href={panelUrl('/login')} className="btn btn-ghost btn-lg btn-block">Entrar</a>}
        </nav>
      </Sheet>
      {os && <AppDownload os={os} open={getApp} onClose={() => setGetApp(false)} />}

      <i className="read-line" aria-hidden="true" />
      <ChapterRail items={RAIL} />
      <section className="hero" id="topo">
        <div className="site-wrap">
          <div className="hero-copy">
            <Rise as="h1" text="Cada venda pela conta que cobra menos." />
            <p className="lead">A Sarah liga as contas onde você já recebe, como Mercado Pago, Asaas e Stripe. Em cada cobrança, escolhe a que cobra menos. Se uma estiver fora do ar, a venda vai pela próxima.</p>
            <div className="hero-ctas">
              <a href={cta} className="btn btn-primary btn-lg">{authed ? 'Abrir painel' : 'Criar conta'}<I.arrow /></a>
              <a href="#como-funciona" className="btn btn-ghost btn-lg">Ver como funciona</a>
            </div>
          </div>
        </div>
        <div className="site-wrap"><HeroBoard /></div>
        <div className="site-wrap">
          <div className="brands" aria-label="Contas que você pode conectar">
            <span>Funciona com {BRANDS.length} contas de pagamento. Use várias ao mesmo tempo.</span>
            <div>{BRANDS.map((id) => <ProviderLogo key={id} provider={id} size="lg" />)}</div>
          </div>
        </div>
      </section>

      <section className="section promises-sec">
        <div className="site-wrap">
          <Rise as="p" className="statement" view text="A Sarah fica entre o seu negócio e as contas onde você recebe. | Você cria a cobrança uma vez; ela escolhe a conta, desvia de quem está fora do ar e confere tudo de madrugada." />
          <div className="promises">
            {PROMISES.map((p) => <article key={p.t} className="reveal"><span className="promise-n num">{p.n}</span><span className="promise-u">{p.u}</span><h3>{p.t}</h3><p>{p.d}</p></article>)}
          </div>
        </div>
      </section>

      <Numbers />

      <div id="recursos">
        {CHAPTERS.map((c) => (
          <section key={c.id} id={c.id} className="section chapter">
            <div className="site-wrap chapter-inner">
              <header className="sec-head sec-head-stack"><div><span className="kicker sweep on-view">{c.k}</span><Rise text={c.t} view /></div><p>{c.d}</p></header>
              <div className="reveal"><c.fig /></div>
            </div>
          </section>
        ))}
      </div>

      <section className="section" id="como-funciona">
        <div className="site-wrap">
          <SecHead kicker="Como funciona" title="Três passos até a primeira venda.">
            Nenhum deles pede para trocar de banco, e o seu site não muda mais depois.
          </SecHead>
          <Tutorial />
        </div>
      </section>

      <section className="section" id="planos">
        <div className="site-wrap">
          <SecHead kicker="Planos" title="Você paga pela Sarah. As contas continuam cobrando as delas.">
            O plano libera os recursos da plataforma. As tarifas de Pix, boleto e cartão continuam sendo as da conta que recebe cada venda.
          </SecHead>
          <p>A contratação de planos está temporariamente indisponível.</p>
          <PlanColumns interval="monthly" ctaFor={planCta} />
          <div className="plan-teaser-foot">
            <p>O valor anual é o mensal multiplicado por doze. Nada de desconto que não existe, nem tarifa de processamento escondida no plano.</p>
            <a href="/precos" className="btn btn-secondary">Comparar planos e recursos<I.arrow /></a>
          </div>
        </div>
      </section>

      <section className="section">
        <div className="site-wrap">
          <SecHead kicker="Faça a conta" title="Quanto você paga a mais usando uma conta só.">
            Arraste e veja a diferença entre a taxa mais cara e a mais barata para o seu volume.
          </SecHead>
          <Savings />
        </div>
      </section>

      <section className="section" id="cobrar">
        <div className="site-wrap">
          <SecHead kicker="Como cobrar" title="Três jeitos de cobrar. Todos passam pela conta mais barata." />
          <div className="ways">
            {WAYS.map((w) => {
              const Ic = I[w.icon]
              return (
                <article key={w.t} className="way reveal">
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

      <section className="section" id="seguranca">
        <div className="site-wrap">
          <SecHead kicker="Segurança" title="Seu dinheiro fica onde sempre esteve.">
            A Sarah escolhe o caminho de cada cobrança. O saldo, os saques e o contrato continuam com as suas contas.
          </SecHead>
          <div className="trust">
            {TRUST.map((t) => {
              const Ic = I[t.icon]
              return <article key={t.t} className="reveal"><Ic /><h3>{t.t}</h3><p>{t.d}</p></article>
            })}
          </div>
        </div>
      </section>

      <section className="section" id="perguntas">
        <div className="site-wrap faq-wrap">
          <header className="sec-head sec-head-stack"><div><span className="kicker sweep on-view">Perguntas</span><Rise text="Antes de começar." view /></div><p>Não achou a sua? A <a className="link" href={docsUrl()}>documentação</a> responde o resto.</p></header>
          <Faq items={FAQ} />
        </div>
      </section>

      <section className="final">
        <div className="site-wrap final-inner">
          <Rise text="Cobre pela conta mais barata. | Comece hoje. A conta de teste mostra o fluxo." view />
          <div className="final-ctas">
            <a href={cta} className="btn btn-primary btn-lg">{authed ? <>Abrir painel<I.arrow /></> : <><I.github width={18} />Entrar com GitHub</>}</a>
            <a href={docsUrl('/quickstart')} className="btn btn-secondary btn-lg">Ler o guia rápido</a>
          </div>
        </div>
      </section>

      <footer className="site-foot">
        <div className="site-wrap">
          <div className="foot-brand">
            <Logo height={20} />
            <p>Pix, boleto e cartão por todas as suas contas, numa só integração.</p>
          </div>
          <nav className="foot-cols" aria-label="Rodapé">
            <div><h4>Produto</h4><a href="#como-funciona">Como funciona</a><a href="#planos">Planos</a><a href="/precos">Comparar planos</a><a href="#recursos">Recursos</a><a href="#cobrar">Como cobrar</a><a href="#seguranca">Segurança</a><a href="/carteira">Carteira</a></div>
            <div><h4>Desenvolvedores</h4><a href={docsUrl()}>Documentação</a><a href={docsUrl('/quickstart')}>Guia rápido</a><a href={docsUrl('/api')}>Referência da API</a><a href={docsUrl('/mcp')}>MCP</a></div>
            <div><h4>Conta</h4><a href={panelUrl('/login')}>Entrar</a><a href={cta}>{ctaLabel}</a></div>
            <div><h4>Empresa</h4><a href="/marca">Marca</a><a href="/privacidade">Privacidade</a><a href="/termos">Termos de uso</a><a href={docsUrl('/security')}>Segurança</a></div>
          </nav>
          <div className="foot-legal">
            <small>© {new Date().getFullYear()} Sarah. As marcas das contas que você conecta pertencem aos seus donos.</small>
            <ThemeToggle />
          </div>
        </div>
      </footer>
    </div>
  )
}

import { useState } from 'react'
import { I } from '../components/icons'
import { Faq, type FaqItem } from '../components/Faq'
import { PlanColumns, PlanComparison } from '../components/Plans'
import { SmallFooter } from '../components/SmallFooter'
import { ThemeToggle } from '../components/ThemeToggle'
import { docsUrl } from '../lib/format'
import { panelUrl } from '../lib/router'
import { useSession } from '../lib/session'
import { Logo, Rise, Segmented, Sheet } from '../ui'
import { BILLING_PLANS, type BillingInterval, type BillingPlan } from '../lib/plans'
import '../styles/site.css'

const FAQ: FaqItem[] = [
  {
    q: 'O que o plano paga?',
    a: 'O plano paga o software da Sarah: painel, API, cobranças, contas conectadas, roteamento e os recursos de cada nível. As tarifas de cada venda continuam sendo as da conta que recebe o pagamento.',
  },
  {
    q: 'As taxas de Pix, boleto e cartão estão incluídas?',
    a: 'Não. Cada conta conectada cobra as próprias tarifas, conforme o contrato que você tem com ela. A Sarah mostra a taxa estimada antes de escolher a conta e registra o líquido que vai cair. O dinheiro não passa pela Sarah.',
  },
  {
    q: 'Qual é a diferença entre mensal e anual?',
    a: 'No mensal, a renovação é a cada mês. No anual, você paga os doze meses de uma vez. O valor anual é exatamente o mensal multiplicado por doze, sem desconto escondido.',
  },
  {
    q: 'Posso trocar de plano depois?',
    a: 'A mudança de plano está temporariamente indisponível. Quando disponível, ela é programada para a próxima renovação.',
  },
  {
    q: 'Como funciona o cancelamento?',
    a: 'Você pode cancelar pelo painel. Nenhuma nova cobrança é criada e o acesso continua até o fim do período já contratado.',
  },
  {
    q: 'Como o plano é cobrado?',
    a: 'A contratação de planos está temporariamente indisponível. As assinaturas existentes são cobradas no cartão; a Sarah não pede os dados do cartão no painel.',
  },
  {
    q: 'Consigo testar antes de assinar?',
    a: 'O modo de teste não movimenta dinheiro e usa os recursos do plano. A contratação de novos planos está temporariamente indisponível.',
  },
  {
    q: 'A Sarah guarda o meu saldo?',
    a: 'Não. Nas contas conectadas, cada pagamento cai direto na conta que você escolheu. A Carteira está temporariamente indisponível e é separada dessas contas.',
  },
]

export function Pricing() {
  const { status } = useSession()
  const authed = status === 'authenticated'
  const [interval, setInterval] = useState<BillingInterval>('monthly')
  const [menu, setMenu] = useState(false)
  const cta = panelUrl(authed ? '/settings/billing' : '/login')
  const ctaLabel = authed ? 'Abrir meu plano' : 'Criar conta'
  const links = [
    { href: '/#como-funciona', label: 'Como funciona' },
    { href: '/precos', label: 'Preços' },
    { href: '/#recursos', label: 'Recursos' },
    { href: '/#seguranca', label: 'Segurança' },
    { href: docsUrl(), label: 'Documentação' },
  ]
  const planCta = (plan: BillingPlan) => {
    const path = `/settings/billing?plan=${plan}&interval=${interval}`
    return {
      href: authed ? panelUrl(path) : panelUrl(`/login?redirect=${encodeURIComponent(`/app${path}`)}`),
      label: authed ? 'Ver no painel' : `Ver ${BILLING_PLANS[plan].name}`,
    }
  }

  return (
    <div className="site pricing">
      <header className="site-nav">
        <div className="site-wrap">
          <a href="/" className="site-logo"><Logo height={22} /></a>
          <nav className="site-links" aria-label="Principal">
            {links.map((link) => <a key={link.label} href={link.href} aria-current={link.href === '/precos' ? 'page' : undefined}>{link.label}</a>)}
          </nav>
          <div className="site-cta">
            {!authed && <a href={panelUrl('/login')} className="site-login">Entrar</a>}
            <a href={cta} className="btn btn-primary btn-sm">{ctaLabel}</a>
            <button className="icon-btn site-menu" onClick={() => setMenu(true)} aria-label="Abrir menu"><I.menu /></button>
          </div>
        </div>
      </header>
      <Sheet open={menu} onClose={() => setMenu(false)} title="Planos">
        <nav className="site-sheet" aria-label="Menu">
          {links.map((link) => <a key={link.label} href={link.href} onClick={() => setMenu(false)}>{link.label}</a>)}
          <div className="row" style={{ justifyContent: 'space-between' }}><span className="muted small">Tema</span><ThemeToggle /></div>
          <a href={cta} className="btn btn-primary btn-lg btn-block" onClick={() => setMenu(false)}>{ctaLabel}</a>
        </nav>
      </Sheet>

      <main>
        <section className="price-hero">
          <div className="site-wrap">
            <span className="kicker sweep">Planos</span>
            <Rise as="h1" text="Um plano para cada fase da operação." />
            <p className="lead">A Sarah cobra pelo software. Cada venda continua caindo na sua conta, com as tarifas que ela já cobra. A contratação de planos está temporariamente indisponível.</p>
            <div className="hero-ctas">
              <a href={cta} className="btn btn-primary btn-lg">{ctaLabel}<I.arrow /></a>
              <a href="#comparar" className="btn btn-ghost btn-lg">Comparar recursos</a>
            </div>
          </div>
        </section>

        <section className="section price-plans-sec" aria-labelledby="planos-title">
          <div className="site-wrap">
            <div className="price-intro">
              <div>
                <span className="kicker">Assinatura</span>
                <h2 id="planos-title">O plano do software, separado do que a conta cobra.</h2>
              </div>
              <div className="price-switch">
                <Segmented
                  value={interval}
                  onChange={setInterval}
                  options={[{ value: 'monthly', label: 'Mensal' }, { value: 'annual', label: 'Anual' }]}
                />
                <p>{interval === 'monthly' ? 'Renovação a cada mês.' : 'Doze meses pagos de uma vez, sem desconto inventado.'}</p>
              </div>
            </div>
            <PlanColumns interval={interval} ctaFor={planCta} />
            <p className="price-note">Os valores acima são do software da Sarah. Pix, boleto e cartão têm as tarifas da conta conectada que receber cada venda. <a href={docsUrl('/how-it-works')} className="link">Entenda o caminho do dinheiro <I.arrow /></a></p>
          </div>
        </section>

        <section className="section" id="comparar" aria-label="Comparação de recursos">
          <div className="site-wrap">
            <header className="sec-head">
              <div><span className="kicker sweep on-view">Comparar</span><Rise text="O que muda de um plano para o outro." view /></div>
              <p>Recursos da plataforma. As contas conectadas, as taxas de processamento e o seu contrato com cada banco continuam iguais.</p>
            </header>
            <PlanComparison />
            <p className="price-note">A lista reflete os recursos liberados pelo sistema hoje. Não há limite de vendas inventado nesta página.</p>
          </div>
        </section>

        <section className="section" id="duvidas" aria-label="Dúvidas sobre os planos">
          <div className="site-wrap faq-wrap">
            <header className="sec-head sec-head-stack">
              <div><span className="kicker sweep on-view">Dúvidas</span><Rise text="Antes de escolher." view /></div>
              <p>O que é do plano, o que é da conta e como a cobrança funciona. A <a className="link" href={docsUrl()}>documentação</a> cobre o resto.</p>
            </header>
            <Faq items={FAQ} />
          </div>
        </section>

        <section className="final">
          <div className="site-wrap final-inner">
            <Rise text="Comece pelo que a sua operação precisa. | Troque de plano quando ela crescer." view />
            <div className="final-ctas">
              <a href={cta} className="btn btn-primary btn-lg">{ctaLabel}<I.arrow /></a>
              <a href={docsUrl('/quickstart')} className="btn btn-secondary btn-lg">Ler o guia rápido</a>
            </div>
          </div>
        </section>
      </main>

      <SmallFooter theme />
    </div>
  )
}

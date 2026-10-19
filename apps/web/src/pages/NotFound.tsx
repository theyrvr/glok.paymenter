import { Component, type ReactNode } from 'react'
import { useLocation } from 'react-router-dom'
import { I } from '../components/icons'
import { docsUrl } from '../lib/format'
import { IS_DASH, Link, panelUrl } from '../lib/router'
import { Button, Logo } from '../ui'

/*
 * Error screens: the address, what happened in one sentence, and where to go next. Same frame for 404 and crashes,
 * so a broken link never looks like a broken product. Rules in design/DESIGN.md ("Páginas de erro").
 */

function ErrorFrame({ code, title, children, actions }: { code: string; title: string; children: ReactNode; actions: ReactNode }) {
  return (
    <div className="err">
      <header className="err-top"><a href="/" aria-label="SuyPay, início"><Logo height={20} /></a></header>
      <main className="err-body">
        <span className="err-code mono">{code}</span>
        <h1>{title}</h1>
        <div className="err-text">{children}</div>
        <div className="err-actions">{actions}</div>
      </main>
    </div>
  )
}

/** Any address that isn't a screen, on the site or on dash.<domain> */
export function NotFound() {
  const { pathname } = useLocation()
  return (
    <ErrorFrame code="404" title="Esta página não existe."
      actions={IS_DASH
        ? <a href="/" className="btn btn-primary btn-lg">Ir para o painel</a>
        : <>
          <a href="/" className="btn btn-primary btn-lg">Ir para o início</a>
          <a href={docsUrl()} className="btn btn-secondary btn-lg">Abrir a documentação</a>
        </>}>
      <p>O endereço <code className="mono">{pathname}</code> não leva a lugar nenhum. Pode ter sido digitado errado ou ter mudado de lugar.</p>
      {!IS_DASH && <p>Procurando o painel? Ele fica em <a className="link" href={panelUrl('/')}>{panelUrl('/').replace(/^https?:\/\//, '')}</a>.</p>}
    </ErrorFrame>
  )
}

/** A screen of the panel that doesn't exist: keeps the menu, so the way back is right there */
export function PanelNotFound() {
  return (
    <div className="err-panel">
      <span className="err-code mono">404</span>
      <h1>Esta tela não existe.</h1>
      <p>O link pode estar quebrado ou ser de uma versão antiga do painel. Use o menu, ou volte para o início.</p>
      <Link to="/app" className="btn btn-secondary">Voltar ao início</Link>
    </div>
  )
}

/** A crash anywhere in the app. A new deploy that removed an old chunk is the common case: reloading fixes it. */
export class ErrorBoundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  state = { error: null as Error | null }
  static getDerivedStateFromError(error: Error) { return { error } }
  componentDidCatch(error: Error) { console.error(error) }
  render() {
    const { error } = this.state
    if (!error) return this.props.children
    const stale = /dynamically imported module|Loading chunk|Failed to fetch/i.test(error.message)
    return (
      <ErrorFrame code={stale ? 'Nova versão' : 'Erro'} title={stale ? 'A SuyPay foi atualizada.' : 'Algo deu errado nesta tela.'}
        actions={<>
          <Button variant="primary" size="lg" icon={<I.refresh />} onClick={() => location.reload()}>Recarregar</Button>
          <a href="/" className="btn btn-secondary btn-lg">{IS_DASH ? 'Ir para o painel' : 'Ir para o início'}</a>
        </>}>
        <p>{stale
          ? 'Esta aba ainda está na versão anterior. Recarregue para continuar de onde parou.'
          : 'Nenhum dado foi perdido: cobranças e contas ficam salvas no servidor. Recarregue a página; se continuar, mande o código abaixo para o suporte.'}</p>
        {!stale && <p><code className="mono err-detail">{error.message.slice(0, 160)}</code></p>}
      </ErrorFrame>
    )
  }
}

import { useState } from 'react'
import { API } from '../lib/api'
import { Navigate, useSearchParams } from 'react-router-dom'
import { I } from '../components/icons'
import { isAppShell, signInWithBrowser } from '../lib/native'
import { siteUrl } from '../lib/format'
import { useSession } from '../lib/session'
import { Logo, Notice } from '../ui'
import { Boot } from '../App'

const ERRORS: Record<string, string> = {
  invalid_state: 'O login expirou antes de terminar. Tente de novo.',
  app_handoff: 'O app não reconheceu este login: ele começou em outro aparelho ou passou tempo demais. Toque em Continuar com GitHub de novo.',
  access_denied: 'Você cancelou no GitHub.',
  app_signin: 'Não deu para voltar do navegador para o app. Tente de novo.',
  signup_on_site: 'Essa conta do GitHub ainda não tem cadastro na SuyPay. Crie a conta pelo site e depois entre aqui.',
}

export function Login() {
  const [params] = useSearchParams()
  const { status } = useSession()
  // only a path on this site, never "//other-site"
  const wanted = params.get('redirect') ?? ''
  const redirect = /^\/(?![\/\\])/.test(wanted) ? wanted : '/app'
  const error = params.get('error')
  const [opening, setOpening] = useState(false)
  const inApp = isAppShell()
  // someone already signed in only passes through here: the loading mark, not the sign-in card for a moment
  if (status === 'loading') return <Boot />
  if (status === 'authenticated') {
    // server routes (the OAuth hand-off) are full page loads, not screens of this app
    if (redirect.startsWith('/api/')) { location.replace(redirect); return null }
    return <Navigate to={redirect} replace />
  }
  return (
    <div className="auth">
      <div className="auth-card">
        <a href="/"><Logo /></a>
        <div>
          <h1>Entre na SuyPay</h1>
          <p>{inApp ? 'Use a conta do GitHub com que você se cadastrou no site da SuyPay.' : 'Use sua conta do GitHub. No primeiro acesso, sua empresa é criada na hora.'}</p>
        </div>
        {error && <Notice tone="bad">{ERRORS[error] ?? 'Não deu para entrar. Tente de novo.'}</Notice>}
        {/* in the app, GitHub opens in the phone's browser (its saved login, its password manager) and comes back */}
        <a className="btn btn-github" data-app-self href={`${API}/auth/github?redirect=${encodeURIComponent(redirect)}`} aria-busy={opening}
          onClick={(e) => { if (!inApp) return; e.preventDefault(); setOpening(true); void signInWithBrowser(API, redirect).finally(() => setTimeout(() => setOpening(false), 1500)) }}>
          <I.github /> Continuar com GitHub
        </a>
        {/* the apps only sign in (server/routes/auth.ts): the account and its company are made on the site */}
        {inApp ? <p className="xs muted" style={{ margin: 0 }}>Ainda não tem conta? <a className="link" href={siteUrl('/')} target="_blank" rel="noreferrer">Cadastre-se pelo site</a></p>
          : <p className="xs muted" style={{ margin: 0 }}>Só pedimos seu nome, foto e e-mail. Nada dos seus repositórios.</p>}
      </div>
    </div>
  )
}

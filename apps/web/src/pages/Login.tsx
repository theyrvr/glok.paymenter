import { Navigate, useSearchParams } from 'react-router-dom'
import { I } from '../components/icons'
import { useSession } from '../lib/session'
import { Logo, Notice } from '../ui'

const ERRORS: Record<string, string> = {
  invalid_state: 'O login demorou demais. Tente de novo.',
  access_denied: 'Você cancelou no GitHub.',
}

export function Login() {
  const [params] = useSearchParams()
  const { status } = useSession()
  const redirect = params.get('redirect') ?? '/app'
  const error = params.get('error')
  if (status === 'authenticated') return <Navigate to={redirect} replace />
  return (
    <div className="auth">
      <div className="auth-card">
        <a href="/"><Logo /></a>
        <div>
          <h1>Entre no Glok</h1>
          <p>Use sua conta do GitHub. No primeiro acesso, sua empresa é criada na hora.</p>
        </div>
        {error && <Notice tone="bad" icon={<I.x />}>{ERRORS[error] ?? 'Não deu para entrar. Tente de novo.'}</Notice>}
        <a className="btn btn-github" href={`/api/auth/github?redirect=${encodeURIComponent(redirect)}`}><I.github /> Continuar com GitHub</a>
        <p className="xs muted" style={{ margin: 0 }}>Só pedimos seu nome, foto e e-mail. Nada dos seus repositórios.</p>
      </div>
    </div>
  )
}

import { useState, type FormEvent } from 'react'
import { Link, Navigate, useSearchParams } from 'react-router-dom'
import { Turnstile } from '../components/Turnstile'
import { api } from '../lib/api'
import { isAppShell } from '../lib/native'
import { loginPath, passwordAuthEnabled, safeAuthRedirect } from '../lib/password-auth-ui'
import { Button, Input, Logo, Notice } from '../ui'

type Action = 'login' | 'register' | 'verify' | 'forgot' | 'reset'
type Page = Exclude<Action, 'login'>

// Capture before rendering and remove the secret from browser history. The
// fragment is never sent to the server or carried into another route.
function takeFragment() {
  const token = new URLSearchParams(location.hash.slice(1)).get('token') ?? ''
  if (location.hash) history.replaceState(history.state, '', location.pathname + location.search)
  return /^[0-9a-f]{64}$/.test(token) ? token : ''
}
let initialTokenPath = typeof location !== 'undefined' ? location.pathname : ''
let initialToken = /^\/login\/(verificar|redefinir)$/.test(initialTokenPath) ? takeFragment() : ''

function AuthInput({ id, label, hint, ...props }: { id: string; label: string; hint?: string } & React.InputHTMLAttributes<HTMLInputElement>) {
  return <div className="field">
    <label className="field-label" htmlFor={id}>{label}</label>
    <Input id={id} {...props} aria-describedby={hint ? `${id}-hint` : undefined} />
    {hint && <span className="field-msg" id={`${id}-hint`}>{hint}</span>}
  </div>
}

export function PasswordLoginForm() {
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [token, setToken] = useState('')
  const [challenge, setChallenge] = useState(0)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [params] = useSearchParams()
  const redirect = safeAuthRedirect(params.get('redirect'))
  const submit = async (event: FormEvent) => {
    event.preventDefault()
    if (!token || busy) return
    setBusy(true); setError('')
    try {
      await api('/auth/email/login', { body: { email, password, turnstile: token } })
      // Refreshing the page also reloads the session before navigating, including
      // server handoffs such as /api/oauth/handoff.
      location.replace(redirect)
    } catch (e) {
      setError((e as Error).message)
      setPassword('')
      setToken(''); setChallenge((n) => n + 1); setBusy(false)
    }
  }
  return <form className="auth-form" onSubmit={submit}>
    <AuthInput id="login-email" label="E-mail" type="email" autoComplete="username" required maxLength={254} value={email} onChange={(e) => setEmail(e.target.value)} />
    <AuthInput id="login-password" label="Senha" type="password" autoComplete="current-password" required maxLength={1024} value={password} onChange={(e) => setPassword(e.target.value)} />
    <Link className="link" to={`/login/esqueci?redirect=${encodeURIComponent(redirect)}`}>Esqueci minha senha</Link>
    <Turnstile key={challenge} action="login" onToken={setToken} />
    {error && <div role="alert"><Notice tone="bad">{error}</Notice></div>}
    <Button type="submit" variant="primary" size="lg" block loading={busy} disabled={!token || busy}>Entrar</Button>
    <p className="small">Ainda não tem conta? <Link className="link" to={`/login/cadastro?redirect=${encodeURIComponent(redirect)}`}>Criar conta</Link></p>
  </form>
}

const titles: Record<Page, string> = {
  register: 'Crie sua conta',
  verify: 'Escolha sua senha',
  forgot: 'Recupere seu acesso',
  reset: 'Escolha outra senha',
}

export function PasswordAuth({ page }: { page: Page }) {
  const [params] = useSearchParams()
  const redirect = safeAuthRedirect(params.get('redirect'))
  const [linkToken] = useState(() => {
    if (page !== 'verify' && page !== 'reset') return ''
    if (location.hash) {
      initialTokenPath = location.pathname
      initialToken = takeFragment()
    }
    return location.pathname === initialTokenPath ? initialToken : ''
  })
  const [email, setEmail] = useState('')
  const [name, setName] = useState('')
  const [password, setPassword] = useState('')
  const [confirmation, setConfirmation] = useState('')
  const [token, setToken] = useState('')
  const [challenge, setChallenge] = useState(0)
  const [busy, setBusy] = useState(false)
  const [done, setDone] = useState(false)
  const [error, setError] = useState('')
  const needsLink = page === 'verify' || page === 'reset'
  const mismatch = needsLink && confirmation.length > 0 && password !== confirmation
  const byteLength = new TextEncoder().encode(password).length
  const invalidPassword = needsLink && (password.length < 12 || byteLength > 1024 || password !== confirmation)

  if (!passwordAuthEnabled || isAppShell()) return <Navigate to={loginPath(redirect)} replace />

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    if (!token || busy || (needsLink && (!linkToken || invalidPassword))) return
    setBusy(true); setError('')
    const body = page === 'register' ? { name, email, turnstile: token }
      : page === 'forgot' ? { email, turnstile: token }
      : { token: linkToken, password, turnstile: token }
    try {
      await api(`/auth/email/${page}`, { body })
      initialToken = ''
      setDone(true); setPassword(''); setConfirmation('')
    } catch (e) {
      setError((e as Error).message)
      setToken(''); setChallenge((n) => n + 1)
    } finally { setBusy(false) }
  }

  return <div className="auth"><div className="auth-card">
    <a href="/"><Logo /></a>
    <h1>{titles[page]}</h1>
    {done ? <>
      <div role="status"><Notice tone="neutral">{page === 'register' || page === 'forgot'
        ? 'Se o endereço puder receber esta solicitação, enviaremos as instruções por e-mail.'
        : 'Senha definida. Entre para continuar.'}</Notice></div>
      <Link className="link" to={loginPath(redirect)}>Voltar para entrar</Link>
    </> : needsLink && !linkToken ? <>
      <Notice tone="bad">Este link não é válido ou já venceu. Peça outro para continuar.</Notice>
      <Link className="link" to={page === 'verify' ? '/login/cadastro' : '/login/esqueci'}>Pedir outro link</Link>
    </> : <form className="auth-form" onSubmit={submit}>
      {page === 'register' && <AuthInput id="register-name" label="Nome" autoComplete="name" required maxLength={100} value={name} onChange={(e) => setName(e.target.value)} />}
      {(page === 'register' || page === 'forgot') && <AuthInput id={`${page}-email`} label="E-mail" type="email" autoComplete="email" required maxLength={254} value={email} onChange={(e) => setEmail(e.target.value)} />}
      {needsLink && <>
        <AuthInput id={`${page}-password`} label="Senha" type="password" autoComplete="new-password" required minLength={12} value={password} onChange={(e) => setPassword(e.target.value)} hint="Use pelo menos 12 caracteres." />
        <AuthInput id={`${page}-confirm`} label="Confirmar senha" type="password" autoComplete="new-password" required value={confirmation} onChange={(e) => setConfirmation(e.target.value)} aria-invalid={mismatch || undefined} hint={mismatch ? 'As senhas não coincidem.' : byteLength > 1024 ? 'A senha é longa demais.' : undefined} />
      </>}
      <Turnstile key={challenge} action={page} onToken={setToken} />
      {error && <div role="alert"><Notice tone="bad">{error}</Notice></div>}
      <Button type="submit" variant="primary" size="lg" block loading={busy} disabled={!token || busy || invalidPassword}>
        {page === 'register' ? 'Continuar' : page === 'forgot' ? 'Enviar instruções' : 'Salvar senha'}
      </Button>
      <Link className="link" to={loginPath(redirect)}>Voltar para entrar</Link>
    </form>}
  </div></div>
}

import { useEffect, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { I } from '../components/icons'
import { API, api } from '../lib/api'
import { roleLabel } from '../lib/perms'
import { useSession } from '../lib/session'
import { Avatar, Button, Logo, Notice, Spinner } from '../ui'
import { isAppShell } from '../lib/native'
import { loginPath, passwordAuthEnabled } from '../lib/password-auth-ui'

export function Invite() {
  const { token } = useParams()
  const s = useSession()
  const nav = useNavigate()
  const [inv, setInv] = useState<any>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  useEffect(() => { api(`/invites/${token}`).then(setInv).catch((e) => setError(e.message)) }, [token])

  const accept = async () => {
    setBusy(true)
    try {
      const r = await api(`/invites/${token}/accept`, { method: 'POST' })
      await s.refresh(); s.setOrg(r.organization.id); nav('/app', { replace: true })
    } catch (e) { setError((e as Error).message); setBusy(false) }
  }

  return (
    <div className="auth">
      <div className="auth-card">
        <a href="/"><Logo /></a>
        {error ? (
          <>
            <div><h1>Convite indisponível</h1><p>{error} Peça um link novo para quem te convidou.</p></div>
            <Button onClick={() => nav('/')}>Ir para o início</Button>
          </>
        ) : !inv || s.status === 'loading' ? <Spinner /> : (
          <>
            <div>
              <h1>Você foi convidado</h1>
              <p>{inv.invited_by ? `${inv.invited_by.name ?? '@' + inv.invited_by.login} chamou você para a equipe.` : 'Você foi chamado para a equipe.'}</p>
            </div>
            <div className="invite-org">
              <Avatar name={inv.organization.name} size={44} />
              <span><b>{inv.organization.name}</b><span className="small muted">Entrar como {roleLabel(inv.role).toLowerCase()}</span></span>
            </div>
            {s.status === 'authenticated' ? (
              <>
                <Button variant="primary" size="lg" block loading={busy} onClick={accept}>Entrar na equipe</Button>
                <Notice tone="neutral" icon={<Avatar src={s.user?.avatar_url} name={s.user?.name ?? s.user?.login} size={18} />}>Entrando como <b>{passwordAuthEnabled && s.user?.login.startsWith('email-') ? s.user.email : `@${s.user?.login}`}</b></Notice>
              </>
            ) : (
              passwordAuthEnabled && !isAppShell()
                ? <a className="btn btn-github" href={loginPath(location.pathname)}>Entrar para aceitar</a>
                : <a className="btn btn-github" href={`${API}/auth/github?redirect=${encodeURIComponent(location.pathname)}`}><I.github /> Entrar com GitHub para aceitar</a>
            )}
          </>
        )}
      </div>
    </div>
  )
}

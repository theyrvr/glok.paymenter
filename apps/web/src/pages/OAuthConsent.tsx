import { useEffect, useState } from 'react'
import { I } from '../components/icons'
import { roleLabel } from '../lib/perms'
import { Avatar, Button, Checkbox, Logo, Notice, Spinner } from '../ui'
import { passwordAuthEnabled } from '../lib/password-auth-ui'

type Info = {
  app: { id: string; name: string; description: string | null; website: string | null; developer: string }
  /** the app's fee on each sale it creates (server/services/appfees.ts) */
  fee: { label: string; fixed: number; percent: number } | null
  scopes: { id: string; title: string; detail: string }[]
  user: { login: string; name: string | null; avatar_url: string | null } | null
  organizations: { id: string; name: string; slug: string; role: string; can_authorize: boolean; granted: { scopes: string[]; modes: string[]; fee: string | null } | null }[]
}

/** Only https addresses the server already checked against the app's registered list are followed */
const go = (url: string) => {
  try {
    const u = new URL(url)
    if (u.protocol === 'https:' || (u.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(u.hostname))) location.assign(u.href)
  } catch { /* stay here */ }
}

const hostOf = (url: string | null) => { try { return url ? new URL(url).host : null } catch { return null } }

/**
 * oauth.<domain>/authorize: a company lets a third-party app in. The page shows who built the app, what it will be
 * able to do, and in which company; only the owner or an admin of that company can say yes.
 */
export function OAuthConsent() {
  const query = location.search
  const [info, setInfo] = useState<Info | null>(null)
  const [error, setError] = useState<{ message: string; redirect?: string } | null>(null)
  const [org, setOrg] = useState<string | null>(null)
  const [modes, setModes] = useState({ test: true, live: true })
  const [busy, setBusy] = useState<'yes' | 'no' | null>(null)

  useEffect(() => {
    fetch(`/api/oauth/authorize${query}`, { credentials: 'same-origin', cache: 'no-store' })
      .then(async (r) => {
        const j = await r.json().catch(() => null)
        if (!r.ok) return setError({ message: j?.error?.message ?? 'Não foi possível abrir este pedido.', redirect: j?.redirect })
        setInfo(j)
        const first = (j as Info).organizations.find((o) => o.can_authorize)
        if (first) setOrg(first.id)
      })
      .catch(() => setError({ message: 'Não foi possível abrir este pedido. Tente de novo.' }))
  }, [query])

  const decide = async (approve: boolean) => {
    setBusy(approve ? 'yes' : 'no')
    const params = Object.fromEntries(new URLSearchParams(query))
    try {
      const r = await fetch('/api/oauth/authorize', {
        method: 'POST', credentials: 'same-origin', cache: 'no-store',
        headers: { 'Content-Type': 'application/json', 'X-Sarah-OAuth': '1', 'X-SuyPay-OAuth': '1' },
        body: JSON.stringify({ ...params, approve, organization_id: org ?? undefined, modes: (['test', 'live'] as const).filter((m) => modes[m]) }),
      })
      const j = await r.json().catch(() => null)
      if (!r.ok || !j?.redirect) throw new Error(j?.error?.message ?? 'Não deu para concluir. Tente de novo.')
      go(j.redirect)
    } catch (e) { setError({ message: (e as Error).message }); setBusy(null) }
  }
  const signOut = async () => {
    await fetch('/api/oauth/logout', { method: 'POST', credentials: 'same-origin' }).catch(() => null)
    location.reload()
  }

  const selected = info?.organizations.find((o) => o.id === org)
  const login = `/api/oauth/login?return=${encodeURIComponent(location.pathname + query)}`

  return (
    <div className="auth">
      <div className="auth-card oauth-card">
        <span className="oauth-logo"><Logo /></span>
        {error ? (
          <>
            <div><h1>Não deu para autorizar</h1><p>{error.message}</p></div>
            {error.redirect && <Button onClick={() => go(error.redirect!)}>Voltar para o app</Button>}
          </>
        ) : !info ? <Spinner /> : (
          <>
            <div>
              <h1>{info.app.name} quer acessar a sua conta</h1>
              <p>Feito por {info.app.developer}{hostOf(info.app.website) && <> · <a className="link" href={info.app.website!} target="_blank" rel="noreferrer noopener">{hostOf(info.app.website)}</a></>}</p>
              {info.app.description && <p className="small">{info.app.description}</p>}
            </div>

            <section className="oauth-scopes" aria-label="O que o app poderá fazer">
              <b className="small">O app poderá</b>
              <ul>{info.scopes.map((s) => <li key={s.id}><I.check width={16} /><span><b>{s.title}</b><span className="xs muted">{s.detail}</span></span></li>)}</ul>
              <span className="xs muted">Ele não vê suas chaves, não mexe nas contas conectadas e não faz saques.</span>
            </section>

            {info.fee && (
              <section className="oauth-scopes oauth-fee" aria-label="Taxa do app">
                <b className="small">Taxa de {info.app.name}</b>
                <p className="small" style={{ margin: 0 }}><b className="strong num">{info.fee.label}</b> de cada venda que o app criar, enviada pela sua conta direto para {info.app.developer}.</p>
                <span className="xs muted">Aparece em cada pagamento, na parte de valores. Vendas que você cria no painel ou pela sua chave não pagam essa taxa.{info.organizations.some((o) => o.granted && o.granted.fee !== info.fee!.label) ? ' Aprovar de novo aceita a taxa acima.' : ''}</span>
              </section>
            )}

            {!info.user ? (
              <a className="btn btn-github" href={login}>{passwordAuthEnabled ? 'Entrar para continuar' : <><I.github /> Entrar com GitHub para continuar</>}</a>
            ) : (
              <>
                <section className="stack" style={{ gap: 8 }} aria-label="Empresa">
                  <b className="small">Em qual empresa</b>
                  {!info.organizations.length && <Notice tone="warn">Você ainda não participa de nenhuma empresa na Sarah.</Notice>}
                  <div className="oauth-orgs" role="radiogroup">
                    {info.organizations.map((o) => (
                      <button key={o.id} type="button" role="radio" aria-checked={org === o.id} disabled={!o.can_authorize} className={`oauth-org ${org === o.id ? 'is-on' : ''}`} onClick={() => setOrg(o.id)}>
                        <Avatar name={o.name} size={28} />
                        <span className="grow"><b>{o.name}</b><small>{o.can_authorize ? `/${o.slug}${o.granted ? ' · já autorizado: aprovar de novo atualiza' : ''}` : `Você é ${roleLabel(o.role).toLowerCase()}: só a dona ou um admin autoriza apps`}</small></span>
                        {org === o.id && <I.check width={16} />}
                      </button>
                    ))}
                  </div>
                </section>
                <section className="stack" style={{ gap: 8 }} aria-label="Modo">
                  <b className="small">Com quais dados</b>
                  <Checkbox checked={modes.live} onChange={(v) => setModes({ ...modes, live: v })}><span>Reais <span className="xs muted">· vendas com dinheiro de verdade</span></span></Checkbox>
                  <Checkbox checked={modes.test} onChange={(v) => setModes({ ...modes, test: v })}><span>Teste <span className="xs muted">· para experimentar sem dinheiro</span></span></Checkbox>
                </section>
                <div className="oauth-actions">
                  <Button variant="ghost" loading={busy === 'no'} disabled={!!busy} onClick={() => decide(false)}>Cancelar</Button>
                  <Button variant="primary" loading={busy === 'yes'} disabled={!!busy || !selected?.can_authorize || (!modes.test && !modes.live)} onClick={() => decide(true)}>Autorizar</Button>
                </div>
                <Notice tone="neutral" icon={<Avatar src={info.user.avatar_url} name={info.user.login} size={18} />}>
                  Entrando como <b>@{info.user.login}</b> · <button type="button" className="link" onClick={signOut}>não é você?</button>
                </Notice>
                <p className="xs muted" style={{ margin: 0 }}>Você pode tirar o acesso quando quiser em Configuração › OAuth.</p>
              </>
            )}
          </>
        )}
      </div>
    </div>
  )
}

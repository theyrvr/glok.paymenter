import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { IS_DASH, orgPath } from '../../lib/router'
import { api } from '../../lib/api'
import { can, roleLabel, ROLES } from '../../lib/perms'
import { useSession } from '../../lib/session'
import { Button, Card, Field, Input, Notice, PageHeader, useConfirm, useToast } from '../../ui'

const slugify = (v: string) => v.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9-]+/g, '-').replace(/-{2,}/g, '-').slice(0, 40)

/** Configuração › Geral: the company's name and its address in the dashboard */
export function Settings() {
  const s = useSession()
  const nav = useNavigate()
  const toast = useToast()
  const confirm = useConfirm()
  const manage = can(s.org?.role, 'org.manage')
  const [name, setName] = useState(s.org?.name ?? '')
  const [slug, setSlug] = useState(s.org?.slug ?? '')
  const [error, setError] = useState<{ param?: string; message: string } | null>(null)
  const [busy, setBusy] = useState(false)
  const sameName = s.orgs.some((o) => o.id !== s.org?.id && o.name.trim().toLowerCase() === name.trim().toLowerCase())

  const save = async () => {
    setBusy(true); setError(null)
    try {
      const o = await api('/v1/orgs/current', { method: 'PATCH', body: { name: name.trim(), ...(slug !== s.org?.slug ? { slug } : {}) } })
      await s.refresh(); toast('Empresa atualizada')
      if (o.slug !== s.org?.slug) nav(orgPath(o.slug, '/settings'), { replace: true })
    } catch (e) { setError({ message: (e as Error).message, param: (e as { param?: string }).param }) } finally { setBusy(false) }
  }
  const leave = async () => {
    if (!(await confirm({ title: `Sair de ${s.org?.name}?`, text: 'Você perde o acesso a esta empresa. Para voltar, alguém precisa te convidar de novo.', confirm: 'Sair da empresa', danger: true }))) return
    try { await api('/v1/orgs/current/leave', { method: 'POST' }); await s.refresh(); nav(IS_DASH ? '/' : '/app', { replace: true }); toast('Você saiu da empresa') }
    catch (e) { toast((e as Error).message, 'bad') }
  }
  const changed = name.trim() !== s.org?.name || slug !== s.org?.slug

  return (
    <>
      <PageHeader title="Configuração" subtitle="Nome e endereço da empresa no painel." />
      <Card title="Empresa">
        <div className="stack">
          <Field label="Nome" hint={sameName ? 'Você já participa de outra empresa com esse nome. O endereço abaixo é o que diferencia as duas.' : undefined} error={error?.param === 'name' ? error.message : undefined}>
            <Input value={name} onChange={(e) => setName(e.target.value)} disabled={!manage} maxLength={80} />
          </Field>
          <Field label="Endereço no painel" hint="Aparece no navegador e nos links que você compartilha com a equipe. Ao mudar, links antigos deixam de abrir esta empresa." error={error?.param === 'slug' ? error.message : undefined}>
            <Input prefix={<span className="mono small muted">{IS_DASH ? `${location.host}/` : '/app/'}</span>} value={slug} onChange={(e) => setSlug(slugify(e.target.value))} disabled={!manage} className="mono" />
          </Field>
          {error && !['name', 'slug'].includes(error.param ?? '') && <Notice tone="bad">{error.message}</Notice>}
          {manage && <div className="row"><Button variant="primary" loading={busy} disabled={!changed || name.trim().length < 2 || slug.length < 3} onClick={save}>Salvar</Button></div>}
        </div>
      </Card>

      <Card title="Seu acesso" subtitle={ROLES.find((r) => r.value === s.org?.role)?.detail}>
        <div className="row wrap" style={{ justifyContent: 'space-between', gap: 12 }}>
          <span className="strong">{roleLabel(s.org?.role)}</span>
          {s.org?.role !== 'owner' && <Button variant="ghost" onClick={leave}>Sair da empresa</Button>}
        </div>
      </Card>
    </>
  )
}

import { useState } from 'react'
import { I } from '../../components/icons'
import { api } from '../../lib/api'
import { date, relative } from '../../lib/format'
import { useSession } from '../../lib/session'
import { useApi } from '../../lib/useApi'
import { Avatar, Badge, Button, Card, Copy, DataList, Dialog, Field, Input, PageHeader, Segmented, useConfirm, useToast } from '../../ui'

const ROLE: Record<string, string> = { owner: 'Dona', admin: 'Admin', member: 'Membro' }

export function Settings() {
  const s = useSession()
  const toast = useToast()
  const confirm = useConfirm()
  const admin = s.org?.role !== 'member'
  const { data: members, reload } = useApi('/v1/orgs/current/members')
  const { data: invites, reload: reloadInvites } = useApi(admin ? '/v1/orgs/current/invites' : null)
  const [name, setName] = useState(s.org?.name ?? '')
  const [inviting, setInviting] = useState(false)

  const rename = async () => { await api('/v1/orgs/current', { method: 'PATCH', body: { name } }); await s.refresh(); toast('Nome atualizado') }
  const remove = async (m: any) => {
    if (!(await confirm({ title: `Remover ${m.name ?? m.login}?`, text: 'A pessoa perde o acesso a esta empresa na hora.', confirm: 'Remover', danger: true }))) return
    await api(`/v1/orgs/current/members/${m.id}`, { method: 'DELETE' }); reload(); toast('Pessoa removida')
  }
  const revoke = async (i: any) => { await api(`/v1/orgs/current/invites/${i.id}`, { method: 'DELETE' }); reloadInvites(); toast('Link cancelado') }

  return (
    <>
      <PageHeader title="Equipe e empresa" />
      <Card title="Empresa">
        <div className="stack">
          <Field label="Nome"><div className="row"><Input value={name} onChange={(e) => setName(e.target.value)} disabled={!admin} />{admin && <Button disabled={name === s.org?.name || name.trim().length < 2} onClick={rename}>Salvar</Button>}</div></Field>
          <span className="xs muted">Seu acesso: {ROLE[s.org?.role ?? 'member']}</span>
        </div>
      </Card>

      <Card title="Pessoas" subtitle={`${members?.data?.length ?? 0} com acesso`} actions={admin && <Button variant="primary" size="sm" icon={<I.link />} onClick={() => setInviting(true)}>Convidar</Button>} flush>
        <DataList rows={members?.data ?? []} rowKey={(m: any) => m.id} columns={[
          { key: 'p', label: 'Pessoa', render: (m: any) => <span className="row" style={{ gap: 10 }}><Avatar src={m.avatar_url} name={m.login} size={32} /><span style={{ minWidth: 0 }}><span className="strong ellipsis" style={{ display: 'block' }}>{m.name ?? m.login}{m.id === s.user?.id && <span className="muted"> (você)</span>}</span><span className="xs muted">@{m.login}</span></span></span>, mobile: 'title' },
          { key: 'r', label: 'Acesso', render: (m: any) => <Badge tone={m.role === 'owner' ? 'brand' : 'neutral'}>{ROLE[m.role]}</Badge>, mobile: 'meta' },
          { key: 'd', label: 'Desde', render: (m: any) => <span className="muted small">{date(m.created_at, false)}</span>, mobile: 'sub' },
          { key: 'x', label: '', render: (m: any) => admin && m.role !== 'owner' && m.id !== s.user?.id && <Button size="sm" variant="ghost" onClick={(e) => { e.stopPropagation(); remove(m) }}>Remover</Button>, align: 'right', mobile: 'sub' },
        ]} />
      </Card>

      {admin && !!invites?.data?.length && (
        <Card title="Links de convite ativos" flush>
          <DataList rows={invites.data} rowKey={(i: any) => i.id} columns={[
            { key: 'r', label: 'Entra como', render: (i: any) => <span className="strong">{ROLE[i.role]}</span>, mobile: 'title' },
            { key: 'x', label: '', render: (i: any) => <Button size="sm" variant="ghost" onClick={() => revoke(i)}>Cancelar</Button>, align: 'right', mobile: 'meta' },
            { key: 'u', label: 'Usos', render: (i: any) => <span className="small">{i.max_uses ? `${i.uses} de ${i.max_uses}` : `${i.uses} · sem limite`}</span>, mobile: 'sub' },
            { key: 'e', label: 'Vale até', render: (i: any) => <span className="muted small">{date(i.expires_at, false)}</span>, mobile: 'sub' },
            { key: 'c', label: 'Criado', render: (i: any) => <span className="muted small">{relative(i.created_at)} por @{i.created_by}</span> },
          ]} />
        </Card>
      )}

      {inviting && <InviteDialog onClose={() => { setInviting(false); reloadInvites() }} />}
    </>
  )
}

function InviteDialog({ onClose }: { onClose: () => void }) {
  const toast = useToast()
  const [role, setRole] = useState<'member' | 'admin'>('member')
  const [days, setDays] = useState(7)
  const [single, setSingle] = useState(true)
  const [link, setLink] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const create = async () => {
    setBusy(true)
    try { const r = await api('/v1/orgs/current/invites', { body: { role, expires_in_days: days, max_uses: single ? 1 : null } }); setLink(r.url) }
    catch (e) { toast((e as Error).message, 'bad') } finally { setBusy(false) }
  }
  const share = async () => {
    if (navigator.share) { try { await navigator.share({ title: 'Convite para a Glok', url: link! }) } catch { /* dismissed */ } }
    else { navigator.clipboard.writeText(link!); toast('Link copiado') }
  }

  return (
    <Dialog open onClose={onClose} title="Convidar para a equipe" description="Crie um link e mande para quem você quiser. A pessoa entra com a conta do GitHub."
      footer={link ? <><Button variant="ghost" onClick={() => setLink(null)}>Criar outro</Button><Button variant="primary" icon={<I.link />} onClick={share}>{'share' in navigator ? 'Compartilhar' : 'Copiar link'}</Button></>
        : <><Button variant="ghost" onClick={onClose}>Cancelar</Button><Button variant="primary" loading={busy} onClick={create}>Criar link</Button></>}>
      {link ? (
        <div className="stack">
          <div className="secret"><span>{link}</span><Copy text={link} /></div>
          <p className="small muted" style={{ margin: 0 }}>Entra como {ROLE[role].toLowerCase()} · vale {days} {days === 1 ? 'dia' : 'dias'} · {single ? 'uma pessoa' : 'quantas pessoas quiser'}</p>
        </div>
      ) : (
        <>
          <Field label="A pessoa entra como" hint={role === 'admin' ? 'Pode conectar contas, mudar regras e convidar pessoas.' : 'Vê tudo e cria cobranças.'}>
            <Segmented block value={role} onChange={setRole} options={[{ value: 'member', label: 'Membro' }, { value: 'admin', label: 'Admin' }]} />
          </Field>
          <Field label="O link vale por"><Segmented block value={days} onChange={setDays} options={[{ value: 1, label: '1 dia' }, { value: 7, label: '7 dias' }, { value: 30, label: '30 dias' }]} /></Field>
          <Field label="Quantas pessoas podem usar"><Segmented block value={single ? 'one' : 'many'} onChange={(v) => setSingle(v === 'one')} options={[{ value: 'one', label: 'Uma pessoa' }, { value: 'many', label: 'Sem limite' }]} /></Field>
        </>
      )}
    </Dialog>
  )
}

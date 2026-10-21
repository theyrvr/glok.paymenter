import { useState } from 'react'
import { I } from '../../components/icons'
import { api } from '../../lib/api'
import { date, relative } from '../../lib/format'
import { can, roleLabel, ROLES, ROLE_PERMS, type Permission, type Role } from '../../lib/perms'
import { useSession } from '../../lib/session'
import { useApi } from '../../lib/useApi'
import { Avatar, Badge, Button, Card, Copy, DataList, Dialog, Field, PageHeader, Segmented, Select, useConfirm, useIsMobile, useToast, SkeletonRows } from '../../ui'

/** What each role can do, as the people deciding read it */
const ABILITIES: { label: string; perm: Permission }[] = [
  { label: 'Ver vendas e clientes', perm: 'payments.read' },
  { label: 'Criar cobranças', perm: 'charges.create' },
  { label: 'Devolver dinheiro', perm: 'payments.refund' },
  { label: 'Responder contestações', perm: 'disputes.respond' },
  { label: 'Ver saques e subcontas', perm: 'payouts.read' },
  { label: 'Fazer saques', perm: 'payouts.create' },
  { label: 'Escolher chaves Pix de saque', perm: 'payouts.settings' },
  { label: 'Conectar contas e mudar regras', perm: 'accounts.manage' },
  { label: 'Chaves de API, webhooks e apps', perm: 'developers.manage' },
  { label: 'Autorizar apps de terceiros', perm: 'apps.authorize' },
  { label: 'Convidar e mudar cargos', perm: 'team.manage' },
]

/** Roles someone can give: only the owner gives "admin", and "owner" moves only by transfer */
const assignable = (me: Role | undefined) => ROLES.filter((r) => r.value !== 'owner' && (r.value !== 'admin' || me === 'owner'))

export function Team() {
  const s = useSession()
  const toast = useToast()
  const confirm = useConfirm()
  const me = s.org?.role as Role | undefined
  const manage = can(me, 'team.manage')
  const { data: members, reload } = useApi('/v1/orgs/current/members')
  const { data: invites, reload: reloadInvites } = useApi(manage ? '/v1/orgs/current/invites' : null)
  const [inviting, setInviting] = useState(false)
  const [matrix, setMatrix] = useState(false)
  const mobile = useIsMobile()

  const touchable = (m: any) => manage && m.id !== s.user?.id && m.role !== 'owner' && (m.role !== 'admin' || me === 'owner')
  const setRole = async (m: any, role: Role) => {
    if (role === m.role) return
    try { await api(`/v1/orgs/current/members/${m.id}`, { method: 'PATCH', body: { role } }); reload(); toast(`${m.name ?? m.login} agora é ${roleLabel(role).toLowerCase()}`) }
    catch (e) { toast((e as Error).message, 'bad') }
  }
  const transfer = async (m: any) => {
    if (!(await confirm({ title: `Passar a empresa para ${m.name ?? m.login}?`, text: 'A pessoa vira dona, com acesso às regras de saque, e você vira admin. Só ela pode desfazer.', confirm: 'Transferir', danger: true }))) return
    try { await api(`/v1/orgs/current/members/${m.id}`, { method: 'PATCH', body: { role: 'owner' } }); await s.refresh(); reload(); toast('Empresa transferida') }
    catch (e) { toast((e as Error).message, 'bad') }
  }
  const remove = async (m: any) => {
    if (!(await confirm({ title: `Remover ${m.name ?? m.login}?`, text: 'A pessoa perde o acesso a esta empresa na hora.', confirm: 'Remover', danger: true }))) return
    try { await api(`/v1/orgs/current/members/${m.id}`, { method: 'DELETE' }); reload(); toast('Pessoa removida') }
    catch (e) { toast((e as Error).message, 'bad') }
  }
  const revoke = async (i: any) => { await api(`/v1/orgs/current/invites/${i.id}`, { method: 'DELETE' }); reloadInvites(); toast('Link cancelado') }

  return (
    <>
      <PageHeader title="Equipe" subtitle="Quem entra nesta empresa e o que cada pessoa pode fazer." actions={manage && <Button variant="primary" icon={<I.link />} onClick={() => setInviting(true)}>Convidar</Button>} />

      <Card title="Pessoas" subtitle={`${members?.data?.length ?? 0} com acesso`} actions={<Button size="sm" variant="ghost" onClick={() => setMatrix(true)}>O que cada cargo faz</Button>} flush>
        {!members ? <SkeletonRows n={3} h={40} /> : <DataList rows={members.data ?? []} rowKey={(m: any) => m.id} columns={[
          { key: 'p', label: 'Pessoa', render: (m: any) => <span className="row" style={{ gap: 10 }}><Avatar src={m.avatar_url} name={m.login} size={32} /><span style={{ minWidth: 0 }}><span className="strong ellipsis" style={{ display: 'block' }}>{m.name ?? m.login}{m.id === s.user?.id && <span className="muted"> (você)</span>}</span><span className="xs muted">@{m.login}</span></span></span>, mobile: 'title' },
          {
            key: 'r', label: 'Cargo', mobile: 'meta',
            render: (m: any) => touchable(m)
              ? <span onClick={(e) => e.stopPropagation()}><Select value={m.role} onChange={(v) => setRole(m, v as Role)} options={assignable(me).map((r) => ({ value: r.value, label: r.label }))} /></span>
              : <Badge tone={m.role === 'owner' ? 'brand' : 'neutral'}>{roleLabel(m.role)}</Badge>,
          },
          { key: 'd', label: 'Desde', render: (m: any) => <span className="muted small">{date(m.created_at, false)}</span>, mobile: 'sub' },
          {
            key: 'x', label: '', align: 'right', mobile: 'sub',
            render: (m: any) => <span className="row" style={{ gap: 4, justifyContent: 'flex-end' }}>
              {me === 'owner' && m.id !== s.user?.id && <Button size="sm" variant="ghost" onClick={(e) => { e.stopPropagation(); transfer(m) }}>Transferir empresa</Button>}
              {touchable(m) && <Button size="sm" variant="danger" onClick={(e) => { e.stopPropagation(); remove(m) }}>Remover</Button>}
            </span>,
          },
        ]} />}
      </Card>

      {manage && !!invites?.data?.length && (
        <Card title="Links de convite ativos" flush>
          <DataList rows={invites.data} rowKey={(i: any) => i.id} columns={[
            { key: 'r', label: 'Entra como', render: (i: any) => <span className="strong">{roleLabel(i.role)}</span>, mobile: 'title' },
            { key: 'u', label: 'Usos', render: (i: any) => <span className="small">{i.max_uses ? `${i.uses} de ${i.max_uses}` : `${i.uses} · sem limite`}</span>, mobile: 'sub' },
            { key: 'e', label: 'Vale até', render: (i: any) => <span className="muted small">{date(i.expires_at, false)}</span>, mobile: 'sub' },
            { key: 'c', label: 'Criado', render: (i: any) => <span className="muted small">{relative(i.created_at)} por @{i.created_by}</span> },
            { key: 'x', label: '', render: (i: any) => <Button size="sm" variant="danger" onClick={() => revoke(i)}>Cancelar</Button>, align: 'right', mobile: 'meta' },
          ]} />
        </Card>
      )}

      {inviting && <InviteDialog me={me} onClose={() => { setInviting(false); reloadInvites() }} />}
      <Dialog open={matrix} onClose={() => setMatrix(false)} title="O que cada cargo faz" description="O servidor confere cada pedido: o que um cargo não pode, ele não faz nem pela API." size="lg">
        {mobile ? <RoleAbilities /> : <div className="perm-table" role="table">
          <div className="perm-row perm-head" role="row"><span role="columnheader" />{ROLES.map((r) => <span key={r.value} role="columnheader">{r.label}</span>)}</div>
          {ABILITIES.map((a) => (
            <div key={a.perm} className="perm-row" role="row">
              <span role="rowheader">{a.label}</span>
              {ROLES.map((r) => <span key={r.value} role="cell" aria-label={ROLE_PERMS[r.value].includes(a.perm) ? 'sim' : 'não'}>{ROLE_PERMS[r.value].includes(a.perm) ? <I.check width={15} className="perm-yes" /> : <span className="perm-no">—</span>}</span>)}
            </div>
          ))}
        </div>}
      </Dialog>
    </>
  )
}

/** On a phone six columns don't fit: one role at a time */
function RoleAbilities() {
  const [role, setRole] = useState<Role>('finance')
  const r = ROLES.find((x) => x.value === role)!
  return (
    <div className="stack" style={{ gap: 12 }}>
      <Select block value={role} onChange={(v) => setRole(v as Role)} options={ROLES.map((x) => ({ value: x.value, label: x.label }))} />
      <p className="small muted" style={{ margin: 0 }}>{r.detail}</p>
      <ul className="perm-list">
        {ABILITIES.map((a) => {
          const yes = ROLE_PERMS[role].includes(a.perm)
          return <li key={a.perm} className={yes ? '' : 'is-no'}>{yes ? <I.check width={15} className="perm-yes" /> : <span className="perm-no">—</span>}<span>{a.label}</span></li>
        })}
      </ul>
    </div>
  )
}

function InviteDialog({ me, onClose }: { me: Role | undefined; onClose: () => void }) {
  const toast = useToast()
  const [role, setRole] = useState<Role>('member')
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
    if (navigator.share) { try { await navigator.share({ title: 'Convite para a SuyPay', url: link! }) } catch { /* dismissed */ } }
    else { navigator.clipboard.writeText(link!); toast('Link copiado') }
  }

  return (
    <Dialog open onClose={onClose} title="Convidar para a equipe" description="Crie um link e mande para quem você quiser. A pessoa entra com a conta do GitHub."
      footer={link ? <><Button variant="ghost" onClick={() => setLink(null)}>Criar outro</Button><Button variant="primary" icon={<I.link />} onClick={share}>{'share' in navigator ? 'Compartilhar' : 'Copiar link'}</Button></>
        : <><Button variant="ghost" onClick={onClose}>Cancelar</Button><Button variant="primary" loading={busy} onClick={create}>Criar link</Button></>}>
      {link ? (
        <div className="stack">
          <div className="secret"><span>{link}</span><Copy text={link} /></div>
          <p className="small muted" style={{ margin: 0 }}>Entra como {roleLabel(role).toLowerCase()} · vale {days} {days === 1 ? 'dia' : 'dias'} · {single ? 'uma pessoa' : 'quantas pessoas quiser'}</p>
        </div>
      ) : (
        <>
          <Field label="A pessoa entra como" hint={ROLES.find((r) => r.value === role)?.detail}>
            <Select block value={role} onChange={(v) => setRole(v as Role)} options={assignable(me).map((r) => ({ value: r.value, label: r.label }))} />
          </Field>
          <Field label="O link vale por"><Segmented block value={days} onChange={setDays} options={[{ value: 1, label: '1 dia' }, { value: 7, label: '7 dias' }, { value: 30, label: '30 dias' }]} /></Field>
          <Field label="Quantas pessoas podem usar"><Segmented block value={single ? 'one' : 'many'} onChange={(v) => setSingle(v === 'one')} options={[{ value: 'one', label: 'Uma pessoa' }, { value: 'many', label: 'Sem limite' }]} /></Field>
        </>
      )}
    </Dialog>
  )
}

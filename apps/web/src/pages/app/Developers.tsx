import { useState } from 'react'
import { I } from '../../components/icons'
import { api } from '../../lib/api'
import { date, docsUrl, relative, apiUrl } from '../../lib/format'
import { can } from '../../lib/perms'
import { useSession } from '../../lib/session'
import { useApi } from '../../lib/useApi'
import { Badge, Button, Card, Copy, DataList, Dialog, Empty, Field, Input, Notice, PageHeader, Segmented, useConfirm, useToast } from '../../ui'

export function Developers() {
  const s = useSession()
  const toast = useToast()
  const confirm = useConfirm()
  const { data, reload } = useApi('/v1/api-keys')
  const [create, setCreate] = useState(false)
  const [name, setName] = useState('')
  const [scope, setScope] = useState<'charges' | 'full'>('charges')
  const [created, setCreated] = useState<any>(null)
  const admin = can(s.org?.role, 'developers.manage')
  const keys = (data?.data ?? []).filter((k: any) => k.mode === s.mode && !k.revoked_at)
  const origin = apiUrl()

  const mint = async () => {
    const k = await api('/v1/api-keys', { body: { name, mode: s.mode, scope } })
    setCreated(k); setCreate(false); setName(''); setScope('charges'); reload()
  }
  const revoke = async (k: any) => {
    if (!(await confirm({ title: `Revogar “${k.name}”?`, text: 'Tudo que usa essa chave para de funcionar na hora.', confirm: 'Revogar', danger: true }))) return
    await api(`/v1/api-keys/${k.id}`, { method: 'DELETE' }); reload(); toast('Chave revogada')
  }

  return (
    <>
      <PageHeader title="Chaves e MCP" subtitle="Ligue a SuyPay no seu sistema ou num assistente de IA." actions={admin && <Button variant="primary" icon={<I.plus />} onClick={() => setCreate(true)}>Criar chave</Button>} />

      {created && (
        <Notice tone="ok" action={<Button size="sm" variant="ghost" onClick={() => setCreated(null)}>Pronto</Button>}>
          <b>Copie agora: ela não aparece de novo.</b>
          <div className="secret" style={{ marginTop: 10 }}><span>{created.secret}</span><Copy text={created.secret} /></div>
        </Notice>
      )}

      <Card title={`Chaves ${s.mode === 'test' ? 'de teste' : 'reais'}`} flush>
        {!keys.length ? <Empty icon={<I.code />} title="Nenhuma chave" text="Crie uma para o seu sistema (ou um assistente de IA) criar cobranças." action={admin && <Button variant="primary" onClick={() => setCreate(true)}>Criar chave</Button>} /> : (
          <DataList rows={keys} rowKey={(k: any) => k.id} columns={[
            { key: 'n', label: 'Nome', render: (k: any) => <span className="strong">{k.name}</span>, mobile: 'title' },
            { key: 's', label: 'Acesso', render: (k: any) => k.scope === 'charges' ? <Badge tone="info">Só cobranças</Badge> : <Badge>Completa</Badge>, mobile: 'sub' },
            { key: 'x', label: '', render: (k: any) => admin && <Button size="sm" variant="ghost" onClick={(e) => { e.stopPropagation(); revoke(k) }}>Revogar</Button>, align: 'right', mobile: 'meta' },
            { key: 'k', label: 'Chave', render: (k: any) => <span className="mono small">{k.prefix}</span>, mobile: 'sub' },
            { key: 'u', label: 'Último uso', render: (k: any) => <span className="muted small">{k.last_used_at ? relative(k.last_used_at) : 'nunca usada'}</span>, mobile: 'sub' },
            { key: 'c', label: 'Criada', render: (k: any) => <span className="muted small">{date(k.created_at, false)}</span> },
          ]} />
        )}
      </Card>

      {/* Only what is specific to this account: the addresses. How to connect each client lives in the docs */}
      <Card title="Endereços" subtitle="Use com a chave acima, no cabeçalho Authorization: Bearer.">
        <div className="stack">
          <Field label="API"><div className="secret"><span>{origin}/v1</span><Copy text={`${origin}/v1`} /></div></Field>
          <Field label="MCP, para assistentes de IA"><div className="secret"><span>{origin}/mcp</span><Copy text={`${origin}/mcp`} /></div></Field>
          <div className="row wrap" style={{ gap: 20 }}>
            <a className="link small" href={docsUrl('/quickstart')} target="_blank" rel="noreferrer">Guia de 5 minutos <I.arrow /></a>
            <a className="link small" href={docsUrl('/mcp')} target="_blank" rel="noreferrer">Como conectar um assistente <I.arrow /></a>
            <a className="link small" href={docsUrl('/bots')} target="_blank" rel="noreferrer">Usar num bot de vendas (Discord) <I.arrow /></a>
            <a className="link small" href={docsUrl('/oauth')} target="_blank" rel="noreferrer">Seu bot em várias empresas (OAuth) <I.arrow /></a>
          </div>
        </div>
      </Card>

      <Dialog open={create} onClose={() => setCreate(false)} title="Nova chave" description={s.mode === 'test' ? 'Chave de teste: não movimenta dinheiro.' : 'Chave real: cria cobranças com dinheiro de verdade.'} size="sm"
        footer={<><Button variant="ghost" onClick={() => setCreate(false)}>Cancelar</Button><Button variant="primary" disabled={!name.trim()} onClick={mint}>Criar</Button></>}>
        <Field label="Onde você vai usar?"><Input value={name} onChange={(e) => setName(e.target.value)} placeholder="Ex.: bot do Discord, site da loja, ERP" autoFocus onKeyDown={(e) => e.key === 'Enter' && name.trim() && mint()} /></Field>
        <Field label="O que ela pode fazer" hint={scope === 'charges'
          ? 'Cria cobranças e vê só as que ela mesma criou. Não devolve dinheiro, não saca, não vê seus clientes. Use em bots, plugins e sistemas de terceiros. Em Webhooks, dá para mandar a cada bot só os avisos das cobranças dele.'
          : 'Tudo pela API: devoluções, contas, regras, webhooks e saques (se ligados em Saques). Use só no seu próprio servidor.'}>
          <Segmented block size="sm" value={scope} onChange={setScope} options={[{ value: 'charges', label: 'Só cobranças' }, { value: 'full', label: 'Completa' }]} />
        </Field>
        {s.mode === 'live' && <Badge tone="warn">Guarde num lugar seguro</Badge>}
      </Dialog>
    </>
  )
}

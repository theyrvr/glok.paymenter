import { useState } from 'react'
import { I } from '../../components/icons'
import { api } from '../../lib/api'
import { date, docsUrl, relative } from '../../lib/format'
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
  const [created, setCreated] = useState<any>(null)
  const [client, setClient] = useState<'claude' | 'code' | 'json'>('claude')
  const admin = s.org?.role !== 'member'
  const keys = (data?.data ?? []).filter((k: any) => k.mode === s.mode && !k.revoked_at)
  const origin = location.origin
  const keyHint = created?.secret ?? `glk_${s.mode}_…`

  const mint = async () => {
    const k = await api('/v1/api-keys', { body: { name, mode: s.mode } })
    setCreated(k); setCreate(false); setName(''); reload()
  }
  const revoke = async (k: any) => {
    if (!(await confirm({ title: `Revogar “${k.name}”?`, text: 'Tudo que usa essa chave para de funcionar na hora.', confirm: 'Revogar', danger: true }))) return
    await api(`/v1/api-keys/${k.id}`, { method: 'DELETE' }); reload(); toast('Chave revogada')
  }

  const snippets = {
    claude: `Claude → Configurações → Conectores → Adicionar\n\nURL:    ${origin}/mcp\nHeader: Authorization: Bearer ${keyHint}`,
    code: `claude mcp add --transport http glok ${origin}/mcp \\\n  --header "Authorization: Bearer ${keyHint}"`,
    json: JSON.stringify({ mcpServers: { glok: { type: 'http', url: `${origin}/mcp`, headers: { Authorization: `Bearer ${keyHint}` } } } }, null, 2),
  }

  return (
    <>
      <PageHeader title="Chaves e MCP" subtitle="Ligue o Glok no seu sistema ou num assistente de IA." actions={admin && <Button variant="primary" icon={<I.plus />} onClick={() => setCreate(true)}>Criar chave</Button>} />

      {created && (
        <Notice tone="ok" icon={<I.check />} action={<Button size="sm" variant="ghost" onClick={() => setCreated(null)}>Pronto</Button>}>
          <b>Copie agora: ela não aparece de novo.</b>
          <div className="secret" style={{ marginTop: 10 }}><span>{created.secret}</span><Copy text={created.secret} /></div>
        </Notice>
      )}

      <Card title={`Chaves ${s.mode === 'test' ? 'de teste' : 'reais'}`} flush>
        {!keys.length ? <Empty icon={<I.code />} title="Nenhuma chave" text="Crie uma para o seu sistema (ou um assistente de IA) criar cobranças." action={admin && <Button variant="primary" onClick={() => setCreate(true)}>Criar chave</Button>} /> : (
          <DataList rows={keys} rowKey={(k: any) => k.id} columns={[
            { key: 'n', label: 'Nome', render: (k: any) => <span className="strong">{k.name}</span>, mobile: 'title' },
            { key: 'x', label: '', render: (k: any) => admin && <Button size="sm" variant="ghost" onClick={(e) => { e.stopPropagation(); revoke(k) }}>Revogar</Button>, align: 'right', mobile: 'meta' },
            { key: 'k', label: 'Chave', render: (k: any) => <span className="mono small">{k.prefix}</span>, mobile: 'sub' },
            { key: 'u', label: 'Último uso', render: (k: any) => <span className="muted small">{k.last_used_at ? relative(k.last_used_at) : 'nunca usada'}</span>, mobile: 'sub' },
            { key: 'c', label: 'Criada', render: (k: any) => <span className="muted small">{date(k.created_at, false)}</span> },
          ]} />
        )}
      </Card>

      <div className="grid grid-2">
        <Card title={<span className="row" style={{ gap: 8 }}><I.sparkle width={16} />Use num assistente de IA</span>} subtitle="Funciona com qualquer cliente MCP. Peça em português: “cria um Pix de R$ 50 para a Ana” ou “quanto vendi essa semana?”">
          <div className="stack">
            <div className="secret"><span>{origin}/mcp</span><Copy text={`${origin}/mcp`} /></div>
            <Segmented size="sm" value={client} onChange={setClient} options={[{ value: 'claude', label: 'Claude' }, { value: 'code', label: 'Claude Code' }, { value: 'json', label: 'Outros (JSON)' }]} />
            <pre className="code">{snippets[client]}</pre>
            <div className="tools">{['criar cobrança', 'ver pagamento', 'listar pagamentos', 'devolver', 'contas', 'testar rota', 'resumo', 'conferir'].map((t) => <span key={t}>{t}</span>)}</div>
          </div>
        </Card>
        <Card title="Use pela API" subtitle="Uma chamada cria Pix, boleto ou cartão.">
          <div className="stack">
            <pre className="code">{`curl ${origin}/api/v1/payments \\
  -H "Authorization: Bearer ${keyHint}" \\
  -H "Content-Type: application/json" \\
  -d '{ "method": "pix", "amount": 1990,
        "customer": { "name": "Maria" } }'`}</pre>
            <a className="link small" href={docsUrl('/quickstart')} target="_blank" rel="noreferrer">Guia de 5 minutos <I.arrow /></a>
          </div>
        </Card>
      </div>

      <Dialog open={create} onClose={() => setCreate(false)} title="Nova chave" description={s.mode === 'test' ? 'Chave de teste: não movimenta dinheiro.' : 'Chave real: pode criar cobranças e devolver dinheiro.'} size="sm"
        footer={<><Button variant="ghost" onClick={() => setCreate(false)}>Cancelar</Button><Button variant="primary" disabled={!name.trim()} onClick={mint}>Criar</Button></>}>
        <Field label="Onde você vai usar?"><Input value={name} onChange={(e) => setName(e.target.value)} placeholder="Ex.: site da loja, ERP" autoFocus onKeyDown={(e) => e.key === 'Enter' && name.trim() && mint()} /></Field>
        {s.mode === 'live' && <Badge tone="warn">Guarde num lugar seguro</Badge>}
      </Dialog>
    </>
  )
}

import { useEffect, useState } from 'react'
import { Link } from '../../lib/router'
import { Amount } from '../../components/bits'
import { I } from '../../components/icons'
import { api } from '../../lib/api'
import { date, money } from '../../lib/format'
import { can } from '../../lib/perms'
import { useSession } from '../../lib/session'
import { useApi } from '../../lib/useApi'
import { Badge, Button, Card, DataList, Dialog, Empty, Field, Input, MoneyInput, Notice, PageHeader, Segmented, Switch, useConfirm, useToast, Skeleton, SkeletonRows } from '../../ui'

/*
 * Proteção: the company's own limits and blocklist, and the sales SuyPay flagged (server/services/risk.ts).
 * Card-testing protection is always on and is only explained here.
 */

type Settings = { max_amount?: number; payer_daily_count?: number; payer_daily_amount?: number; block_high_risk?: boolean }
const KIND = { document: 'CPF/CNPJ', email: 'E-mail', ip: 'IP' } as const
type Kind = keyof typeof KIND

/** Same text as the server (services/risk.ts FLAG_TEXT), for the payment page */
export const RISK_FLAG: Record<string, string> = {
  payer_velocity: 'O mesmo comprador tentou muitas cobranças nas últimas 24 horas.',
  shared_ip: 'O mesmo endereço de internet pagou por muitos compradores diferentes hoje.',
  many_cards: 'O mesmo comprador tentou vários cartões diferentes hoje.',
  unusual_amount: 'O valor está muito acima do que a empresa costuma vender.',
}

export const RISK_LEVEL: Record<string, { label: string; tone: 'warn' | 'bad' }> = {
  elevated: { label: 'Atenção', tone: 'warn' },
  high: { label: 'Risco alto', tone: 'bad' },
}

function Limits({ initial, manage }: { initial: Settings; manage: boolean }) {
  const toast = useToast()
  const [v, setV] = useState<Settings>(initial)
  const [busy, setBusy] = useState(false)
  useEffect(() => setV(initial), [initial])
  const changed = JSON.stringify(v) !== JSON.stringify(initial)
  const set = (k: keyof Settings, on: boolean, value: number) => setV((x) => ({ ...x, [k]: on ? value : undefined }))

  const save = async () => {
    setBusy(true)
    try {
      await api('/v1/risk/settings', { method: 'PATCH', body: { max_amount: v.max_amount ?? null, payer_daily_count: v.payer_daily_count ?? null, payer_daily_amount: v.payer_daily_amount ?? null, block_high_risk: !!v.block_high_risk } })
      toast('Proteção atualizada')
    } catch (e) { toast((e as Error).message, 'bad') } finally { setBusy(false) }
  }

  const row = (k: 'max_amount' | 'payer_daily_amount' | 'payer_daily_count', title: string, hint: string, fallback: number) => (
    <div className="prot-row">
      <div className="grow"><b>{title}</b><span className="muted small">{hint}</span></div>
      <div className="prot-ctl">
        {v[k] != null && (k === 'payer_daily_count'
          ? <Input type="number" min={1} max={1000} value={v[k]} disabled={!manage} onChange={(e) => set(k, true, Math.max(1, Math.min(1000, Number(e.target.value) || 1)))} suffix="por dia" />
          : manage ? <MoneyInput value={v[k]!} onChange={(c) => set(k, true, c)} label={title} /> : <span className="num strong">{money(v[k]!)}</span>)}
        <Switch checked={v[k] != null} disabled={!manage} onChange={(on) => set(k, on, fallback)} label={title} />
      </div>
    </div>
  )

  return (
    <Card title="Limites da empresa" subtitle="Valem para o painel, a API e os links de pagamento. Uma venda acima do limite não chega a nenhuma conta e fica como recusada, com o motivo.">
      <div className="prot-rows">
        {row('max_amount', 'Valor máximo por cobrança', 'Cobranças maiores que isso são recusadas na hora de criar.', 500000)}
        {row('payer_daily_amount', 'Valor máximo por comprador, por dia', 'Soma de tudo o que o mesmo CPF/CNPJ (ou e-mail) tentou pagar em 24 horas.', 1000000)}
        {row('payer_daily_count', 'Cobranças por comprador, por dia', 'Quantas vezes o mesmo comprador pode tentar pagar em 24 horas.', 10)}
        <div className="prot-row">
          <div className="grow"><b>Recusar vendas de risco alto</b><span className="muted small">Quando dois ou mais sinais aparecem juntos (veja abaixo). Desligado, a venda segue e só fica marcada.</span></div>
          <div className="prot-ctl"><Switch checked={!!v.block_high_risk} disabled={!manage} onChange={(on) => setV((x) => ({ ...x, block_high_risk: on }))} label="Recusar vendas de risco alto" /></div>
        </div>
      </div>
      {manage && <div className="row" style={{ marginTop: 16 }}><Button variant="primary" loading={busy} disabled={!changed} onClick={save}>Salvar</Button></div>}
    </Card>
  )
}

function Blocklist() {
  const toast = useToast()
  const confirm = useConfirm()
  const { data, reload } = useApi('/v1/risk/blocks')
  const [open, setOpen] = useState(false)
  const [kind, setKind] = useState<Kind>('document')
  const [value, setValue] = useState('')
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const add = async () => {
    setBusy(true); setError(null)
    try {
      await api('/v1/risk/blocks', { body: { kind, value, note: note.trim() || undefined } })
      setOpen(false); setValue(''); setNote(''); reload(); toast('Adicionado à lista de bloqueio')
    } catch (e) { setError((e as Error).message) } finally { setBusy(false) }
  }
  const remove = async (b: any) => {
    if (!(await confirm({ title: 'Tirar da lista de bloqueio?', text: `${KIND[b.kind as Kind]} ${b.hint} volta a poder pagar.`, confirm: 'Tirar da lista' }))) return
    try { await api(`/v1/risk/blocks/${b.id}`, { method: 'DELETE' }); reload(); toast('Removido da lista') } catch (e) { toast((e as Error).message, 'bad') }
  }

  return (
    <Card title="Lista de bloqueio" subtitle="Quem está aqui não paga nenhuma cobrança desta empresa. A SuyPay guarda só uma impressão cifrada do valor, nunca o CPF ou o e-mail em si."
      actions={<Button size="sm" icon={<I.plus />} onClick={() => setOpen(true)}>Bloquear</Button>} flush>
      {!data ? <SkeletonRows n={2} /> : !data.data?.length ? <Empty icon={<I.shield />} title="Ninguém bloqueado" text="Bloqueie um CPF/CNPJ, e-mail ou IP depois de uma fraude ou contestação." /> : (
        <DataList rows={data.data} rowKey={(b: any) => b.id} columns={[
          { key: 'v', label: 'Bloqueado', render: (b: any) => <span><span className="muted small">{KIND[b.kind as Kind]}</span> <span className="mono">{b.hint}</span></span>, mobile: 'title' },
          { key: 'n', label: 'Motivo', render: (b: any) => b.note ?? <span className="muted">—</span>, mobile: 'sub' },
          { key: 'd', label: 'Desde', render: (b: any) => <span className="small muted">{date(b.created_at, false)}{b.created_by ? ` · @${b.created_by}` : ''}</span> },
          { key: 'x', label: '', render: (b: any) => <Button size="sm" variant="danger" onClick={(e) => { e.stopPropagation(); void remove(b) }}>Tirar</Button>, align: 'right', mobile: 'meta' },
        ]} />
      )}
      <Dialog open={open} onClose={() => setOpen(false)} title="Bloquear comprador" size="sm"
        footer={<><Button variant="ghost" onClick={() => setOpen(false)}>Cancelar</Button><Button variant="primary" loading={busy} disabled={value.trim().length < 3} onClick={add}>Bloquear</Button></>}>
        <div className="stack">
          <Segmented block value={kind} onChange={(k) => { setKind(k); setError(null) }} options={(Object.keys(KIND) as Kind[]).map((k) => ({ value: k, label: KIND[k] }))} />
          <Field label={KIND[kind]} error={error}>
            <Input value={value} onChange={(e) => setValue(e.target.value)} autoFocus className={kind === 'email' ? '' : 'mono'}
              placeholder={kind === 'document' ? '000.000.000-00' : kind === 'email' ? 'nome@exemplo.com' : '203.0.113.7'} inputMode={kind === 'document' ? 'numeric' : kind === 'email' ? 'email' : 'text'} />
          </Field>
          <Field label="Motivo" optional><Input value={note} onChange={(e) => setNote(e.target.value)} maxLength={200} placeholder="Ex.: contestação por fraude em 12/10" /></Field>
        </div>
      </Dialog>
    </Card>
  )
}

export function Protection() {
  const s = useSession()
  const { data } = useApi('/v1/risk')
  const manage = can(s.org?.role, 'org.manage')
  return (
    <>
      <PageHeader title="Proteção" subtitle="Contra fraude e lavagem de dinheiro. O dinheiro não passa pela SuyPay, mas ela vê o que nenhuma conta sozinha vê: o mesmo comprador, cartão ou rede em todas as suas contas." />

      {data?.suspended && <Notice tone="bad" icon={<I.alert />}>Esta empresa está suspensa na SuyPay{data.suspended.reason ? `: ${data.suspended.reason}` : ''}. Ela não cria cobranças nem saques até a suspensão ser revista. Devoluções e contestações continuam. Fale com o suporte.</Notice>}

      <div className="stats">
        <div className="stat"><span className="stat-label">Vendas marcadas</span><span className="stat-value">{data ? data.flagged.length : <Skeleton h="1.2em" w={48} />}</span><span className="stat-sub">últimos 30 dias</span></div>
        <div className="stat"><span className="stat-label">Vendas barradas</span><span className="stat-value">{data ? data.blocked_30d : <Skeleton h="1.2em" w={48} />}</span><span className="stat-sub">pelas regras desta página</span></div>
      </div>

      {data ? <Limits initial={data.settings} manage={manage} /> : <Skeleton h={180} r={16} />}
      {manage && <Blocklist />}

      <Card title="Vendas marcadas" subtitle="A venda seguiu, mas algo chamou atenção. Confira antes de enviar o produto." flush>
        {!data ? <SkeletonRows /> : !data.flagged?.length ? <Empty icon={<I.checkCircle />} title="Nada fora do comum" text="Nos últimos 30 dias nenhuma venda mostrou sinal de fraude." /> : (
          <DataList rows={data.flagged} rowKey={(p: any) => p.id} columns={[
            { key: 'who', label: 'Venda', render: (p: any) => <Link className="link" to={`/app/payments/${p.id}`}>{p.customer?.name ?? p.id}</Link>, mobile: 'title' },
            { key: 'lvl', label: 'Risco', render: (p: any) => <Badge tone={RISK_LEVEL[p.risk.level]?.tone ?? 'warn'} dot>{RISK_LEVEL[p.risk.level]?.label ?? p.risk.level}</Badge>, mobile: 'meta' },
            { key: 'why', label: 'Por quê', render: (p: any) => <span className="small prot-why">{p.risk.flags.map((f: string) => data.flags[f] ?? f).join(' ')}</span>, mobile: 'sub' },
            { key: 'amt', label: 'Valor', render: (p: any) => <Amount cents={p.amount} />, align: 'right' },
            { key: 'd', label: 'Quando', render: (p: any) => <span className="small muted">{date(p.created_at)}</span> },
          ]} />
        )}
      </Card>

      <Card title="Sempre ligado" subtitle="Nas vendas reais, sem configurar nada.">
        <ul className="prot-always">
          <li><I.card /><span><b>Teste de cartões</b>Depois de 5 cartões recusados do mesmo IP em uma hora, 5 do mesmo comprador no dia ou 3 no mesmo link, o cartão para de ser aceito ali.</span></li>
          <li><I.users /><span><b>Sinais de lavagem e fraude</b>O mesmo comprador pagando muitas vezes no dia, um IP pagando por muitos compradores, um comprador tentando vários cartões, ou um valor 10 vezes acima do que você costuma vender: a venda fica marcada aqui e na cobrança.</span></li>
          <li><I.shield /><span><b>Suspensão</b>Uso para fraude ou lavagem confirmado pela SuyPay suspende a empresa: ela para de cobrar e sacar, e as autoridades são informadas quando a lei exige.</span></li>
        </ul>
      </Card>
    </>
  )
}

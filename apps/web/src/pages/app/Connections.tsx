import { useEffect, useRef, useState, type PointerEvent } from 'react'
import { useSearchParams } from 'react-router-dom'
import { I } from '../../components/icons'
import { api } from '../../lib/api'
import { METHOD_LABEL, money, pct } from '../../lib/format'
import { can } from '../../lib/perms'
import { useSession } from '../../lib/session'
import { useApi } from '../../lib/useApi'
import { Badge, Button, Checkbox, Chips, Copy, Dialog, Empty, Field, Input, Menu, MoneyInput, Notice, PageHeader, ProviderLogo, PROVIDERS, hasLogo, providerName, Segmented, Skeleton, Switch, Textarea, Select, useConfirm, useToast } from '../../ui'

const BLURB: Record<string, string> = {
  mercadopago: 'Pix, cartão e boleto.',
  asaas: 'Pix, boleto e cartão com taxa fixa baixa.',
  efi: 'Pix, boleto e cartão.',
  stripe: 'Cartão, Pix e boleto.',
  appmax: 'Cartão, Pix e boleto, com antifraude incluído.',
  woovi: 'Pix com taxa baixa, Pix Automático e MED.',
  inter: 'Pix imediato com certificado da conta Inter.',
  pagbank: 'Pix, boleto e cartão salvo no cofre, com teste no sandbox.',
  abacatepay: 'Pix com cadastro rápido, taxa fixa baixa e modo de teste.',
  sandbox: 'Para testar tudo sem cadastro e sem dinheiro de verdade.',
}

// Where the merchant pastes the notification address for gateways that require manual setup.
const WEBHOOK_HELP: Record<string, string> = {
  asaas: 'No Asaas: Integrações › Webhooks › Adicionar.',
  pagarme: 'Na Pagar.me: Configurações › Webhooks › Criar webhook, com este endereço.',
  stripe: 'No Stripe: Desenvolvedores › Webhooks › Adicionar destino.',
  appmax: 'Na Appmax: API › Webhooks. Escolha a loja.',
  abacatepay: 'Na AbacatePay: Integrações › Webhooks › Criar, versão 2, com os eventos transparent.*. Cole o secret em Editar › Chaves.',
  woovi: 'Na Woovi: API/Plugins › Novo webhook. Crie um webhook por evento com este mesmo endereço.',
  efi: 'A SuyPay cadastra os avisos Pix da Efí quando o receptor mTLS está configurado. Os avisos COBV usam o mesmo webhook Pix.',
  inter: 'A SuyPay cadastra o webhook Pix no Inter ao conectar e confere o cadastro nesta tela.',
}

/** Short tags for what an account can do beyond Pix, boleto and card */
function capTags(c: any, a: any) {
  if (!c) return []
  const recurring = !c.pix_automatic ? 'Sem Pix Automático'
    : !a.methods.includes('pix') ? 'Pix Automático pausado'
      : a.pix_automatic_status === 'available' ? 'Pix Automático'
        : a.pix_automatic_status === 'unavailable' ? 'Pix Automático não liberado' : 'Pix Automático a confirmar'
  const disputes = c.dispute_evidence ? 'Contestações: responde pela SuyPay' : c.disputes ? 'Contestações: aviso na SuyPay' : c.disputes_note ? 'Contestações no painel da conta' : null
  const subs = c.subaccounts ? (c.split?.whole ? 'Subcontas (venda inteira)' : c.split ? 'Subcontas e split' : 'Subcontas') : null
  return [recurring, c.pix_due_date && 'Pix com vencimento', disputes, c.max_installments > 1 && `Até ${c.max_installments}x`, c.payouts && 'Saques pela API', subs].filter(Boolean) as string[]
}

function health(h: any): { tone: string; label: string } {
  if (!h || h.ok + h.fail === 0) return { tone: 'var(--text-4)', label: 'Sem vendas recentes' }
  if (h.circuitOpen) return { tone: 'var(--bad)', label: 'Pausada: falhou várias vezes seguidas' }
  if (h.successRate < 0.9) return { tone: 'var(--warn)', label: `Instável · ${pct(h.successRate)} de sucesso` }
  return { tone: 'var(--ok)', label: `Funcionando · ${pct(h.successRate)}` }
}

function feeLabel(f: any) {
  if (!f) return '—'
  const base = `${String(f.pct).replace('.', ',')}%${f.fixed ? ` + ${money(f.fixed)}` : ''}`
  const limits = [f.min != null && `mín. ${money(f.min)}`, f.max != null && `máx. ${money(f.max)}`].filter(Boolean)
  const count = Object.keys(f.installments ?? {}).length
  return [base, ...limits, f.free_monthly != null && `${f.free_monthly} Pix grátis/mês`, f.with_due && 'taxa própria com vencimento', count > 0 && `${count} taxa${count > 1 ? 's' : ''} de parcelas`].filter(Boolean).join(' · ')
}

const MIN_SOURCE: Record<string, string> = {
  provider: 'valor mínimo do provedor', account: 'valor mínimo da sua conta', installment: 'mínimo por parcela', fee: 'abaixo disso a taxa consome a venda inteira',
}

/** "a partir de R$ 5,00": the smallest charge this account takes for the method, worked out by the API */
function minimumLabel(m: any) {
  if (!m) return null
  return m.amount == null ? 'a taxa consome qualquer valor' : m.amount > 1 ? `a partir de ${money(m.amount)}` : null
}

/** Same rule as the API (services/routing.ts minimumAmount), for the preview while the fees are typed */
function previewMinimum(f: any, providerMinimum: number | undefined) {
  const fee = (amount: number) => Math.min(f?.max ?? Infinity, Math.max(f?.min ?? 0, Math.round(amount * Number(f?.pct ?? 0) / 100) + Number(f?.fixed ?? 0)))
  const leaves = (amount: number) => amount - fee(amount) >= 1
  const NEVER = 10_000_000_000
  let floor = 1
  if (!leaves(1)) {
    if (!leaves(NEVER)) return { amount: null, source: 'fee' }
    let lo = 1, hi = NEVER
    while (hi - lo > 1) { const mid = Math.floor((lo + hi) / 2); if (leaves(mid)) hi = mid; else lo = mid }
    floor = hi
  }
  const base = f?.minimum_amount != null ? { amount: f.minimum_amount, source: 'account' } : { amount: providerMinimum ?? 1, source: 'provider' }
  return floor > base.amount ? { amount: floor, source: 'fee' } : base
}

/** Fees read from the provider replace the rates, never what only the merchant knows (contract minimum, allowance, due-date rate) */
function mergeFetched(current: any, fetched: any) {
  const out = { ...current }
  for (const [m, f] of Object.entries<any>(fetched ?? {})) {
    const keep = Object.fromEntries(['minimum_amount', 'free_monthly', 'with_due'].filter((k) => current?.[m]?.[k] != null).map((k) => [k, current[m][k]]))
    out[m] = { ...f, ...keep }
  }
  return out
}

/** What a change left uncovered (API `warnings`), or the default message */
const doneMessage = (result: any, fallback: string) => result?.warnings?.length ? `${fallback}. Atenção: ${result.warnings.join(' ')}` : fallback

/** The smallest amount the company can charge per method, and from where a failure still has another account */
function Coverage({ version }: { version: unknown }) {
  const { data } = useApi('/v1/routing/minimums', [version])
  const rows = Object.entries<any>(data?.methods ?? {}).filter(([, c]) => c.accounts.length)
  if (!rows.length) return null
  return (
    <div className="card conn-coverage">
      <b>Valores que você consegue cobrar</b>
      <span className="small muted">A SuyPay só envia a venda para contas que aceitam o valor. Conta com valor mínimo maior fica de fora, sem esperar o erro.</span>
      <div className="fees">
        {rows.map(([m, c]) => (
          <div key={m} className="fee-row"><span>{METHOD_LABEL[m]}</span><span>{c.minimum == null ? 'nenhuma conta aceita: confira as taxas'
            : `a partir de ${money(c.minimum)}${c.failover_from == null ? ' · uma conta só, sem reserva' : c.failover_from > c.minimum ? ` · com conta reserva a partir de ${money(c.failover_from)}` : ''}`}</span></div>
        ))}
      </div>
    </div>
  )
}

function moved(ids: string[], from: string, to: string) {
  const next = [...ids]
  const fromIndex = next.indexOf(from)
  const toIndex = next.indexOf(to)
  if (fromIndex < 0 || toIndex < 0 || fromIndex === toIndex) return ids
  next.splice(fromIndex, 1)
  next.splice(toIndex, 0, from)
  return next
}

export function Connections() {
  const s = useSession()
  const toast = useToast()
  const [params, setParams] = useSearchParams()
  const { data: catalog } = useApi('/v1/providers')
  const { data, reload } = useApi('/v1/provider-accounts')
  const [connect, setConnect] = useState(false)
  const [edit, setEdit] = useState<any>(null)
  const [order, setOrder] = useState<string[]>([])
  const [dragging, setDragging] = useState<string | null>(null)
  const [over, setOver] = useState<string | null>(null)
  const [revealed, setRevealed] = useState<string | null>(null)
  const revealTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const touchStart = useRef<{ x: number; y: number } | null>(null)
  const drag = useRef<{ id: string; x: number; y: number; active: boolean } | null>(null)
  const ordering = useRef(false)
  useEffect(() => { if (params.get('connect')) { setConnect(true); params.delete('connect'); setParams(params, { replace: true }) } }, [params, setParams])

  const env = s.mode === 'live' ? 'production' : 'sandbox'
  const accounts = (data?.data ?? []).filter((a: any) => a.environment === env).sort((a: any, b: any) => {
    const ai = order.indexOf(a.id), bi = order.indexOf(b.id)
    return ai < 0 || bi < 0 ? a.priority - b.priority : ai - bi
  })
  const admin = can(s.org?.role, 'accounts.manage')

  useEffect(() => { setOrder((data?.data ?? []).filter((a: any) => a.environment === env).map((a: any) => a.id)) }, [data, env])

  const reorder = async (from: string, to: string) => {
    if (ordering.current) return
    const current = accounts.map((a: any) => a.id)
    const next = moved(current, from, to)
    if (next === current) return
    ordering.current = true
    setOrder(next)
    try {
      await api('/v1/provider-accounts/order', { method: 'PUT', body: { environment: env, ids: next } })
      toast('Preferência atualizada')
      reload()
    } catch (e) { setOrder(current); toast((e as Error).message) }
    finally { ordering.current = false }
  }

  const pointerStart = (e: PointerEvent<HTMLButtonElement>, id: string) => {
    if (e.button !== 0) return
    stopRevealTimer()
    setRevealed(id)
    drag.current = { id, x: e.clientX, y: e.clientY, active: false }
    e.currentTarget.setPointerCapture(e.pointerId)
  }
  const pointerMove = (e: PointerEvent<HTMLButtonElement>) => {
    const d = drag.current
    if (!d) return
    if (!d.active && Math.hypot(e.clientX - d.x, e.clientY - d.y) < 5) return
    d.active = true
    setDragging(d.id)
    setOver(document.elementFromPoint(e.clientX, e.clientY)?.closest('[data-account-id]')?.getAttribute('data-account-id') ?? null)
  }
  const pointerEnd = (e: PointerEvent<HTMLButtonElement>) => {
    const d = drag.current
    drag.current = null
    setDragging(null)
    setOver(null)
    if (e.pointerType === 'mouse') setRevealed(null)
    if (!d?.active) return
    const target = document.elementFromPoint(e.clientX, e.clientY)?.closest('[data-account-id]')?.getAttribute('data-account-id')
    if (target) void reorder(d.id, target)
  }
  const pointerCancel = () => { drag.current = null; setDragging(null); setOver(null) }
  const stopRevealTimer = () => { if (revealTimer.current) clearTimeout(revealTimer.current); revealTimer.current = null }
  useEffect(() => () => stopRevealTimer(), []) // eslint-disable-line react-hooks/exhaustive-deps

  const toggle = async (a: any, enabled: boolean) => {
    const result = await api(`/v1/provider-accounts/${a.id}`, { method: 'PATCH', body: { enabled } })
    reload(); toast(doneMessage(result, enabled ? `${a.label} voltou a receber` : `${a.label} pausada`))
  }

  return (
    <>
      <PageHeader title="Contas conectadas" subtitle={s.mode === 'live' ? 'As contas onde o seu dinheiro cai. Com mais de uma, a SuyPay escolhe a melhor para cada venda.' : 'Contas usadas no modo de teste.'}
        actions={admin && <Button variant="primary" icon={<I.plus />} onClick={() => setConnect(true)}>Conectar conta</Button>} />

      {!data ? <div className="conn-grid">{[1, 2, 3].map((i) => <Skeleton key={i} h={220} r={18} />)}</div>
        : accounts.length === 0 ? (
          <div className="card"><Empty icon={<I.wallet />} title="Nenhuma conta conectada" text={s.mode === 'test' ? 'Comece pela conta de teste: não precisa de cadastro.' : 'Conecte a conta onde você quer receber.'} action={admin && <Button variant="primary" onClick={() => setConnect(true)}>Conectar conta</Button>} /></div>
        ) : (
          <div>
            <Coverage version={data} />
            {admin && accounts.length > 1 && <p className="small muted conn-order-help">Arraste pela alça para mudar a preferência. No celular, toque e segure a conta para mostrá-la.</p>}
          <div className="conn-grid">
            {accounts.map((a: any, index: number) => {
              const h = health(a.health)
              const tags = capTags(catalog?.data?.find((c: any) => c.id === a.provider)?.capabilities, a)
              // the logo is the provider's name; a title only when the merchant named the account something else
              const own = a.label !== providerName(a.provider) && !(a.provider === 'sandbox' && a.label === 'Conta de teste')
              return (
                <article key={a.id} data-account-id={a.id} className={`conn ${admin && accounts.length > 1 ? 'has-handle' : ''} ${revealed === a.id ? 'is-handle-revealed' : ''} ${a.enabled ? '' : 'is-off'} ${dragging === a.id ? 'is-dragging' : ''} ${over === a.id && dragging !== a.id ? 'is-over' : ''}`}
                  onTouchStart={(e) => { if (!admin || accounts.length < 2) return; stopRevealTimer(); touchStart.current = { x: e.touches[0].clientX, y: e.touches[0].clientY }; revealTimer.current = setTimeout(() => setRevealed(a.id), 350) }}
                  onTouchMove={(e) => { if (touchStart.current && Math.hypot(e.touches[0].clientX - touchStart.current.x, e.touches[0].clientY - touchStart.current.y) > 8) stopRevealTimer() }}
                  onTouchEnd={() => { stopRevealTimer(); touchStart.current = null; revealTimer.current = setTimeout(() => { if (!drag.current) setRevealed((current) => current === a.id ? null : current) }, 2200) }}
                  onTouchCancel={stopRevealTimer}>
                  {admin && accounts.length > 1 && <button type="button" className="conn-drag" aria-label={`Arrastar ${a.label} para mudar a preferência. Use as setas para mover.`} onFocus={() => setRevealed(a.id)} onBlur={() => { if (!drag.current) setRevealed(null) }} onPointerDown={(e) => pointerStart(e, a.id)} onPointerMove={pointerMove} onPointerUp={pointerEnd} onPointerCancel={pointerCancel} onKeyDown={(e) => { if (e.key === 'ArrowUp' && index > 0) { e.preventDefault(); void reorder(a.id, accounts[index - 1].id) } else if (e.key === 'ArrowDown' && index < accounts.length - 1) { e.preventDefault(); void reorder(a.id, accounts[index + 1].id) } }}>⋮<br />⋮</button>}
                  <div className="conn-top">
                    {hasLogo(a.provider) ? <ProviderLogo provider={a.provider} size="md" /> : <b>{a.label}</b>}
                    {admin && <div className="conn-actions">
                      <Menu trigger={({ onClick, ref }) => <button ref={ref} className="icon-btn" onClick={onClick} aria-label="Opções"><I.more /></button>} items={[
                        { label: 'Editar', icon: <I.gear />, onSelect: () => setEdit(a) },
                        ...(a.webhook_url ? [{ label: 'Copiar endereço de avisos', icon: <I.link />, onSelect: () => { navigator.clipboard.writeText(a.webhook_url); toast('Endereço copiado') } }] : []),
                      ]} />
                      <Switch checked={a.enabled} onChange={(v) => toggle(a, v)} label={a.enabled ? 'Recebendo' : 'Pausada'} />
                    </div>}
                  </div>
                  <div className="conn-head">
                    {own && hasLogo(a.provider) && <b className="ellipsis">{a.label}</b>}
                    <span className="health" style={{ color: h.tone }}><i style={{ background: h.tone }} /><span style={{ color: 'var(--text-2)' }}>{a.enabled ? h.label : 'Pausada: não recebe vendas novas'}</span></span>
                  </div>
                  {tags.length > 0 && <div className="row wrap" style={{ gap: 6 }}>{tags.map((t) => <Badge key={t} tone="neutral">{t}</Badge>)}</div>}
                  <div className="fees">
                    {a.methods.map((m: string) => (
                      <div key={m} className="fee-row"><span>{METHOD_LABEL[m]}</span><span title={a.minimum_amounts?.[m] ? MIN_SOURCE[a.minimum_amounts[m].source] : undefined}>{[feeLabel(a.fees?.[m]), minimumLabel(a.minimum_amounts?.[m])].filter(Boolean).join(' · ')}</span></div>
                    ))}
                  </div>
                </article>
              )
            })}
          </div>
          </div>
        )}

      {accounts.length === 1 && <Notice tone="brand">Conecte uma segunda conta: se uma sair do ar, a venda passa pela outra, e cada venda vai para quem cobra menos.</Notice>}

      {connect && <ConnectDialog catalog={catalog?.data ?? []} env={env} onClose={() => setConnect(false)} onDone={(label) => { setConnect(false); reload(); toast(`${label} conectada`) }} />}
      {edit && <EditDialog account={edit} catalog={catalog?.data ?? []} onClose={() => setEdit(null)} onDone={(msg) => { setEdit(null); reload(); toast(msg) }} />}
    </>
  )
}

function FeesEditor({ methods, fees, maxInstallments, onChange, provider, minimums = {} }: { methods: string[]; fees: any; maxInstallments: number; onChange: (f: any) => void; provider?: string; minimums?: Record<string, number> }) {
  const change = (method: string, key: string, value: number | null | undefined) => onChange({ ...fees, [method]: { ...fees[method], [key]: value } })
  const changeInstallment = (count: string, value: { pct: number; fixed: number } | null) => {
    const installments = { ...fees.card?.installments }
    if (value) installments[count] = value
    else delete installments[count]
    onChange({ ...fees, card: { ...fees.card, installments } })
  }
  const installmentRates = fees.card?.installments ?? {}
  const configured = Object.keys(installmentRates).map(Number).filter((n) => n >= 2 && n <= maxInstallments).sort((a, b) => a - b)
  const available = Array.from({ length: Math.max(0, maxInstallments - 1) }, (_, i) => i + 2).filter((n) => !installmentRates[n])
  return (
    <div className="field">
      <span className="field-label">Suas taxas</span>
      <div className="fee-edit">
        {methods.map((m) => (
          <div key={m} className="fee-method">
            <span className="field-label">{METHOD_LABEL[m]}{m === 'card' && maxInstallments > 1 ? ' · 1x' : ''}</span>
            <div className="fee-edit-row">
              <div className="fee-input-label">Percentual<Input aria-label={`Percentual de ${METHOD_LABEL[m]}`} inputMode="decimal" suffix="%" value={String(fees[m]?.pct ?? 0).replace('.', ',')} onChange={(e) => change(m, 'pct', Number(e.target.value.replace(',', '.').replace(/[^\d.]/g, '')) || 0)} /></div>
              <div className="fee-input-label">Valor fixo<Input aria-label={`Valor fixo de ${METHOD_LABEL[m]}`} inputMode="numeric" prefix="R$" value={((fees[m]?.fixed ?? 0) / 100).toFixed(2).replace('.', ',')} onChange={(e) => change(m, 'fixed', Number(e.target.value.replace(/\D/g, '') || 0))} /></div>
            </div>
            <div className="fee-edit-row">
              <div className="fee-limit"><Checkbox checked={fees[m]?.min != null} onChange={(on) => change(m, 'min', on ? 0 : null)}>Usar taxa mínima</Checkbox>{fees[m]?.min != null && <MoneyInput label={`Taxa mínima de ${METHOD_LABEL[m]}`} value={fees[m].min} onChange={(v) => change(m, 'min', v)} />}</div>
              <div className="fee-limit"><Checkbox checked={fees[m]?.max != null} onChange={(on) => change(m, 'max', on ? (fees[m]?.min ?? 0) : null)}>Usar taxa máxima</Checkbox>{fees[m]?.max != null && <MoneyInput label={`Taxa máxima de ${METHOD_LABEL[m]}`} value={fees[m].max} onChange={(v) => change(m, 'max', v)} />}</div>
            </div>
            {(() => {
              const min = previewMinimum(fees[m], minimums[m])
              return <div className="fee-limit">
                <Checkbox checked={fees[m]?.minimum_amount != null} onChange={(on) => change(m, 'minimum_amount', on ? minimums[m] ?? 100 : undefined)}>Minha conta tem outro valor mínimo de cobrança</Checkbox>
                {fees[m]?.minimum_amount != null && <MoneyInput label={`Valor mínimo de cobrança por ${METHOD_LABEL[m]}`} value={fees[m].minimum_amount} onChange={(v) => change(m, 'minimum_amount', Math.max(1, v))} />}
                <span className="field-msg">{min.amount == null ? `Com essas taxas, a taxa consome qualquer valor: a SuyPay não envia ${METHOD_LABEL[m]} para esta conta.`
                  : min.amount > 1 ? `Recebe ${METHOD_LABEL[m]} a partir de ${money(min.amount)} (${MIN_SOURCE[min.source]}). Valores menores vão para outra conta.`
                    : `Sem valor mínimo conhecido para ${METHOD_LABEL[m]}.`}</span>
              </div>
            })()}
            {m === 'pix' && <details className="conn-details conn-installments"><summary>Tipos de QR Pix e franquia mensal</summary>
              <p className="field-msg">A taxa principal vale para QR imediato. Pix Automático usa a taxa principal sem franquia. A franquia conta recebimentos confirmados neste mês pela SuyPay; recebimentos feitos fora daqui precisam ser conferidos no provedor.</p>
              {provider === 'inter' && <Select value={String(fees.pix?.free_monthly ?? '')} onChange={(value) => change('pix', 'free_monthly', value === '' ? undefined : Number(value))} label="Plano Inter" options={[
                { value: '', label: 'Sem franquia configurada' }, { value: '30', label: 'Digital · 30' }, { value: '60', label: 'PJ Pro · 60' }, { value: '100', label: 'Enterprise, Middle, Corporate ou Win · 100' },
              ]} />}
              <div className="fee-input-label">Recebimentos grátis por mês<Input aria-label="Recebimentos Pix grátis por mês" inputMode="numeric" value={String(fees.pix?.free_monthly ?? '')} onChange={(e) => change('pix', 'free_monthly', e.target.value === '' ? undefined : Number(e.target.value.replace(/\D/g, '')))} /></div>
              <Checkbox checked={!!fees.pix?.with_due} onChange={(on) => onChange({ ...fees, pix: { ...fees.pix, with_due: on ? { pct: fees.pix?.pct ?? 0, fixed: fees.pix?.fixed ?? 0 } : undefined } })}>Usar taxa própria para QR com vencimento</Checkbox>
              {fees.pix?.with_due && <div className="fee-edit-row">
                <div className="fee-input-label">Percentual com vencimento<Input aria-label="Percentual Pix com vencimento" inputMode="decimal" suffix="%" value={String(fees.pix.with_due.pct).replace('.', ',')} onChange={(e) => onChange({ ...fees, pix: { ...fees.pix, with_due: { ...fees.pix.with_due, pct: Number(e.target.value.replace(',', '.').replace(/[^\d.]/g, '')) || 0 } } })} /></div>
                <div className="fee-input-label">Valor fixo com vencimento<MoneyInput label="Valor fixo Pix com vencimento" value={fees.pix.with_due.fixed} onChange={(fixed) => onChange({ ...fees, pix: { ...fees.pix, with_due: { ...fees.pix.with_due, fixed } } })} /></div>
                <div className="fee-input-label">Mínimo com vencimento<MoneyInput label="Mínimo Pix com vencimento" value={fees.pix.with_due.min ?? 0} onChange={(min) => onChange({ ...fees, pix: { ...fees.pix, with_due: { ...fees.pix.with_due, min } } })} /></div>
                <div className="fee-input-label">Máximo com vencimento<MoneyInput label="Máximo Pix com vencimento" value={fees.pix.with_due.max ?? 0} onChange={(max) => onChange({ ...fees, pix: { ...fees.pix, with_due: { ...fees.pix.with_due, max } } })} /></div>
              </div>}
            </details>}
            {m === 'card' && maxInstallments > 1 && <details className="conn-details conn-installments"><summary>Taxas por parcela ({configured.length} configuradas)</summary>
              <p className="field-msg">Cada parcela sem taxa própria usa a taxa de 1x. O mínimo e o máximo acima também valem para ela.</p>
              {configured.map((count) => <div className="conn-installment" key={count}>
                <Checkbox checked onChange={() => changeInstallment(String(count), null)}>{count}x</Checkbox>
                <div className="fee-edit-row">
                  <div className="fee-input-label">Percentual<Input aria-label={`Percentual para ${count} parcelas`} inputMode="decimal" suffix="%" value={String(installmentRates[count].pct).replace('.', ',')} onChange={(e) => changeInstallment(String(count), { ...installmentRates[count], pct: Number(e.target.value.replace(',', '.').replace(/[^\d.]/g, '')) || 0 })} /></div>
                  <div className="fee-input-label">Valor fixo<MoneyInput label={`Valor fixo para ${count} parcelas`} value={installmentRates[count].fixed} onChange={(fixed) => changeInstallment(String(count), { ...installmentRates[count], fixed })} /></div>
                </div>
              </div>)}
              {available.length > 0 && <Select value={null} onChange={(count) => changeInstallment(count, { pct: fees.card?.pct ?? 0, fixed: fees.card?.fixed ?? 0 })} placeholder="Adicionar taxa de parcela" label="Adicionar taxa de parcela" options={available.map((count) => ({ value: String(count), label: `${count}x` }))} />}
            </details>}
          </div>
        ))}
      </div>
      <span className="field-msg">A SuyPay calcula o percentual mais o valor fixo e respeita o mínimo e o máximo, quando informados.</span>
    </div>
  )
}

/** SuyPay's page has no customization: whoever wants their own brand on it uses the account's page, set up there */
function CheckoutField({ name, value, onChange }: { name: string; value: string; onChange: (v: string) => void }) {
  return (
    <Field label="Página de pagamento" hint={value === 'provider'
      ? `O link de Pix e boleto abre a página de pagamento da conta ${name}, com a marca que você configurar no painel dela. Para cartão, a SuyPay mostra a situação e a confirmação bancária quando necessária.`
      : 'O link abre a página da SuyPay com Pix, boleto ou a situação do cartão. Para cartão, gere o token antes de criar a cobrança.'}>
      <Segmented value={value} onChange={onChange} options={[{ value: 'suypay', label: 'Da SuyPay' }, { value: 'provider', label: 'Da própria conta' }]} />
    </Field>
  )
}

const PIX_AUTO_OPTIONS = [
  { value: 'unknown', label: 'Ainda não sei' },
  { value: 'available', label: 'Liberado' },
  { value: 'unavailable', label: 'Não liberado' },
]

function PixAutomaticField({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  return <Field label="Pix Automático nesta conta" hint="Alguns provedores oferecem o recurso só para contas autorizadas. Confira no painel da conta. Se ainda não souber, a SuyPay tenta e atualiza esta situação quando receber uma resposta clara.">
    <Select block value={value} onChange={onChange} options={PIX_AUTO_OPTIONS} />
  </Field>
}

function Credentials({ fields, value, onChange, editing, interFiles }: { fields: any[]; value: Record<string, string>; onChange: (v: Record<string, string>) => void; editing?: boolean; interFiles?: boolean }) {
  const toast = useToast()
  return (
    <>
      {fields.map((f) => (
        <Field key={f.key} label={f.label} optional={f.optional} hint={[f.help, editing && 'Deixe vazio para manter o atual.'].filter(Boolean).join(' ')}>
          {f.multiline
            ? <div className="stack"><Textarea value={value[f.key] ?? ''} onChange={(e) => onChange({ ...value, [f.key]: e.target.value.trim() })} />
              {interFiles && (f.key === 'certificate' || f.key === 'private_key') && <label className="btn btn-secondary btn-sm credential-file">Enviar arquivo {f.key === 'certificate' ? '.crt' : '.key'}
                <input type="file" accept={f.key === 'certificate' ? '.crt,.pem' : '.key,.pem'} onChange={async (e) => {
                  const file = e.target.files?.[0]
                  if (!file) return
                  try {
                    if (file.size > 65536) { toast('Arquivo PEM grande demais', 'bad'); return }
                    const pem = (await file.text()).trim()
                    const marker = f.key === 'certificate' ? /-----BEGIN CERTIFICATE-----/ : /-----BEGIN (?:RSA )?PRIVATE KEY-----/
                    if (!marker.test(pem)) { toast('O arquivo não contém um PEM válido', 'bad'); return }
                    onChange({ ...value, [f.key]: pem })
                  } catch { toast('Não foi possível ler o arquivo', 'bad') }
                  finally { e.target.value = '' }
                }} />
              </label>}
            </div>
            : <Input className="mono" type={f.secret ? 'password' : 'text'} autoComplete="off" placeholder={editing ? '••••••••' : undefined} value={value[f.key] ?? ''} onChange={(e) => onChange({ ...value, [f.key]: e.target.value.trim() })} />}
        </Field>
      ))}
    </>
  )
}

function WebhookEvents({ groups }: { groups: { feature: string; events: string[]; setup?: string }[] }) {
  const toast = useToast()
  if (!groups.length) return null
  return <div className="webhook-events">
    <span className="field-label">Eventos para ativar</span>
    <p className="field-msg">Configure os grupos que usar. A falta de eventos de um grupo não interrompe os demais; os recursos desse grupo podem ficar sem atualização.</p>
    {groups.map((group) => <div className="webhook-event-group" key={group.feature}>
      <b>{group.feature}</b>
      {group.setup && <span className="field-msg">{group.setup}</span>}
      {group.events.length > 0 && <div className="webhook-event-codes">{group.events.map((event) => <button type="button" className="webhook-event-code" key={event} aria-label={`Copiar evento ${event}`} title="Copiar evento" onClick={async () => { try { await navigator.clipboard.writeText(event); toast('Evento copiado') } catch { toast('Não foi possível copiar o evento', 'bad') } }}>{event}</button>)}</div>}
    </div>)}
  </div>
}

function FeeLookupButton({ available, ready, loading, onClick }: { available: boolean; ready: boolean; loading: boolean; onClick: () => void }) {
  return <Button className="fee-lookup-btn" loading={loading} disabled={!available || !ready} onClick={onClick}>
    <span>Buscar taxas da conta</span>
    {(!available || !ready) && <small>{!ready ? 'Configure primeiro' : 'Consulta indisponível neste provedor'}</small>}
  </Button>
}

function ConnectDialog({ catalog, env, onClose, onDone }: { catalog: any[]; env: string; onClose: () => void; onDone: (label: string) => void }) {
  const [provider, setProvider] = useState<string | null>(null)
  const p = catalog.find((c) => c.id === provider)
  const [label, setLabel] = useState('')
  const [creds, setCreds] = useState<Record<string, string>>({})
  const [fees, setFees] = useState<any>({})
  const [checkout, setCheckout] = useState('suypay')
  const [pixAutomaticStatus, setPixAutomaticStatus] = useState('unknown')
  const [busy, setBusy] = useState(false)
  const [fetchingFees, setFetchingFees] = useState(false)
  const [feeNotes, setFeeNotes] = useState<string[]>([])
  const [manualFeesOpen, setManualFeesOpen] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const readyForFees = !!p?.credential_fields.every((f: any) => f.optional || !!creds[f.key]?.trim())
  useEffect(() => { if (p) { setFees(p.default_fees); setLabel(p.id === 'sandbox' ? 'Conta de teste' : p.name); setCreds({}); setCheckout('suypay'); setPixAutomaticStatus(p.capabilities?.pix_automatic_always ? 'available' : 'unknown'); setError(null); setFeeNotes([]); setManualFeesOpen(p.id === 'inter') } }, [provider]) // eslint-disable-line

  const fetchFees = async () => {
    if (!p) return
    setFetchingFees(true); setError(null)
    try {
      const result = await api(`/v1/providers/${p.id}/fees/preview`, { body: { environment: env, credentials: creds } })
      setFees((current: any) => mergeFetched(current, result.fees))
      setFeeNotes(['Taxas encontradas. Confira os valores antes de conectar.', ...(result.notes ?? [])])
      setManualFeesOpen(true)
    } catch (e) { setError((e as Error).message) } finally { setFetchingFees(false) }
  }

  const options = catalog.filter((c) => (c.environments ?? ['sandbox', 'production']).includes(env) && (env === 'sandbox' || c.id !== 'sandbox')).sort((a, b) => (a.id === 'sandbox' ? -1 : b.id === 'sandbox' ? 1 : 0))
  const submit = async () => {
    setBusy(true); setError(null)
    try { await api('/v1/provider-accounts', { body: { provider, label, environment: env, credentials: creds, fees, checkout, pix_automatic_status: pixAutomaticStatus } }); onDone(label) }
    catch (e) { setError((e as Error).message) } finally { setBusy(false) }
  }

  return (
    <Dialog open onClose={onClose} size="lg" title={p ? `Conectar ${p.id === 'sandbox' ? 'conta de teste' : p.name}` : 'Conectar conta'}
      description={p ? (p.id === 'sandbox' ? 'Pronta para usar, sem cadastro.' : 'Cole as chaves de acesso da sua conta. Elas ficam guardadas com criptografia.') : 'Escolha onde você quer receber.'}
      footer={p && <><Button variant="ghost" icon={<I.back />} onClick={() => setProvider(null)}>Voltar</Button><Button variant="primary" loading={busy} disabled={fetchingFees} onClick={submit}>Conectar</Button></>}>
      {!p ? (
        <div className="pick-grid">
          {options.map((c) => (
            <button key={c.id} type="button" className="pick" onClick={() => setProvider(c.id)}>
              {hasLogo(c.id) ? <ProviderLogo provider={c.id} size="md" /> : <b>{c.id === 'sandbox' ? 'Conta de teste' : c.name}</b>}
              <span><p>{BLURB[c.id] ?? c.methods.map((m: string) => METHOD_LABEL[m]).join(', ')}</p></span>
            </button>
          ))}
        </div>
      ) : (
        <>
          {error && <Notice tone="bad">{error}</Notice>}
          <section className="conn-form-section"><div className="conn-form-intro"><b>1. Identifique e conecte</b><span>Use um nome fácil de reconhecer e cole as chaves do painel {p.name}.</span></div>
            <Field label="Nome da conta"><Input value={label} onChange={(e) => setLabel(e.target.value)} /></Field>
            <Credentials fields={p.credential_fields} value={creds} onChange={setCreds} interFiles={p.id === 'inter'} />
          </section>
          <section className="conn-form-section"><div className="conn-form-intro"><b>2. Confira as taxas</b><span>A SuyPay usa esses valores para escolher a conta mais barata.</span></div>
            <div className="fee-actions"><FeeLookupButton available={!!p.fee_lookup} ready={readyForFees} loading={fetchingFees} onClick={fetchFees} /><Button variant="secondary" className="fee-manual-btn" onClick={() => setManualFeesOpen((open) => !open)} aria-expanded={manualFeesOpen}>{manualFeesOpen ? 'Ocultar taxas' : 'Preencher manualmente'}</Button></div>
            <span className="field-msg">Os valores iniciais são estimativas. Confira os do seu contrato antes de conectar.</span>
            {feeNotes.map((note) => <Notice key={note} tone="info">{note}</Notice>)}
            {manualFeesOpen && <FeesEditor methods={p.methods} fees={fees} maxInstallments={p.capabilities?.max_installments ?? 1} onChange={setFees} provider={p.id} minimums={p.capabilities?.minimum_amount} />}
          </section>
          {(p.capabilities?.hosted_checkout || WEBHOOK_HELP[p.id] || (p.capabilities?.pix_automatic && !p.capabilities?.pix_automatic_always)) && <section className="conn-form-section"><div className="conn-form-intro"><b>3. Finalize a conta</b><span>Confira os recursos desta conta antes de usar.</span></div>
            {p.capabilities?.hosted_checkout && <CheckoutField name={p.name} value={checkout} onChange={setCheckout} />}
            {p.capabilities?.pix_automatic && !p.capabilities?.pix_automatic_always && <PixAutomaticField value={pixAutomaticStatus} onChange={setPixAutomaticStatus} />}
            {WEBHOOK_HELP[p.id] && <p className="field-msg">{p.id === 'inter'
              ? 'A SuyPay usa o certificado desta conta para acessar a API do Inter. Com o receptor mTLS da instalação, também cadastra os avisos Pix automaticamente.'
              : p.id === 'efi'
                ? 'O certificado .p12 desta conta autentica as chamadas à API Pix da Efí. Os callbacks de Pix exigem também o receptor mTLS da instalação.'
                : 'Depois de conectar, abra esta conta para copiar o endereço de avisos e ver os eventos necessários.'}</p>}
          </section>}
        </>
      )}
    </Dialog>
  )
}

function EditDialog({ account, catalog, onClose, onDone }: { account: any; catalog: any[]; onClose: () => void; onDone: (msg: string) => void }) {
  const p = catalog.find((c) => c.id === account.provider)
  const confirm = useConfirm()
  const [label, setLabel] = useState(account.label)
  const [fees, setFees] = useState(account.fees)
  const [methods, setMethods] = useState<string[]>(account.methods)
  const [checkout, setCheckout] = useState<string>(account.checkout ?? 'suypay')
  const [pixAutomaticStatus, setPixAutomaticStatus] = useState<string>(account.pix_automatic_status ?? 'unknown')
  const [creds, setCreds] = useState<Record<string, string>>({})
  const [showCreds, setShowCreds] = useState(false)
  const [busy, setBusy] = useState<string | null>(null)
  const [msg, setMsg] = useState<{ tone: 'ok' | 'bad'; text: string } | null>(null)
  const [feeNotes, setFeeNotes] = useState<string[]>([])
  const [webhookStatus, setWebhookStatus] = useState<'checking' | 'ok' | 'missing' | 'error' | 'polling'>(account.webhook_mode === 'polling' ? 'polling' : 'checking')
  const webhookSynced = useRef(false)

  useEffect(() => {
    if (!['inter', 'efi'].includes(account.provider) || account.provider === 'efi' && !account.methods?.includes('pix')) return
    let active = true
    api(`/v1/provider-accounts/${account.id}/webhook/status`).then((result) => {
      if (active && !webhookSynced.current) setWebhookStatus(result.mode === 'polling' ? 'polling' : result.ok ? 'ok' : 'missing')
    }).catch(() => { if (active && !webhookSynced.current) setWebhookStatus('error') })
    return () => { active = false }
  }, [account.id, account.provider])

  const fetchFees = async () => {
    setBusy('fees'); setMsg(null)
    try {
      const result = await api(`/v1/provider-accounts/${account.id}/fees/preview`, { body: {} })
      setFees((current: any) => mergeFetched(current, result.fees))
      setFeeNotes(result.notes ?? [])
      setMsg({ tone: 'ok', text: 'Taxas preenchidas. Confira e salve para aplicar.' })
    } catch (e) { setMsg({ tone: 'bad', text: (e as Error).message }) } finally { setBusy(null) }
  }

  const save = async () => {
    setBusy('save')
    try {
      const result = await api(`/v1/provider-accounts/${account.id}`, { method: 'PATCH', body: { label, fees, methods, checkout: p?.capabilities?.hosted_checkout ? checkout : undefined, pix_automatic_status: p?.capabilities?.pix_automatic && !p.capabilities?.pix_automatic_always ? pixAutomaticStatus : undefined, credentials: Object.values(creds).some(Boolean) ? creds : undefined } })
      onDone(doneMessage(result, 'Alterações salvas'))
    } catch (e) { setMsg({ tone: 'bad', text: (e as Error).message }) } finally { setBusy(null) }
  }
  const test = async () => {
    setBusy('test')
    const r = await api(`/v1/provider-accounts/${account.id}/verify`, { method: 'POST' })
    setMsg(r.ok ? { tone: 'ok', text: `Conexão funcionando (respondeu em ${r.latency_ms} ms)` } : { tone: 'bad', text: r.error })
    setBusy(null)
  }
  const syncWebhook = async () => {
    setBusy('webhook'); setMsg(null)
    try {
      await api(`/v1/provider-accounts/${account.id}/webhook/sync`, { method: 'POST' })
      webhookSynced.current = true
      setWebhookStatus('ok')
      setMsg({ tone: 'ok', text: `Webhook Pix cadastrado no ${providerName(account.provider)}.` })
    } catch (e) { setMsg({ tone: 'bad', text: (e as Error).message }) } finally { setBusy(null) }
  }
  const remove = async () => {
    if (!(await confirm({ title: `Desconectar ${account.label}?`, text: 'As vendas antigas continuam no histórico. Novas vendas não passam mais por ela.', confirm: 'Desconectar', danger: true }))) return
    const result = await api(`/v1/provider-accounts/${account.id}`, { method: 'DELETE' })
    onDone(doneMessage(result, `${account.label} desconectada`))
  }

  return (
    <Dialog open onClose={onClose} size="lg" title={account.label} description={providerName(account.provider)}
      footer={<><Button variant="danger" onClick={remove} style={{ marginRight: 'auto' }}>Desconectar</Button><Button loading={busy === 'test'} onClick={test}>Testar</Button><Button variant="primary" loading={busy === 'save'} disabled={busy === 'fees'} onClick={save}>Salvar</Button></>}>
      {msg && <Notice tone={msg.tone}>{msg.text}</Notice>}
      <section className="conn-form-section"><div className="conn-form-intro"><b>Conta</b><span>Nome e formas de pagamento aceitas.</span></div>
        <Field label="Nome"><Input value={label} onChange={(e) => setLabel(e.target.value)} /></Field>
        <Field label="Aceita"><Chips value={methods} onChange={(v) => v.length && setMethods(v)} options={(p?.methods ?? []).map((m: string) => ({ value: m, label: METHOD_LABEL[m] }))} /></Field>
      </section>
      <section className="conn-form-section"><div className="conn-form-intro"><b>Taxas</b><span>Busque os valores da sua conta ou preencha manualmente.</span></div>
        <FeeLookupButton available={!!p?.fee_lookup} ready loading={busy === 'fees'} onClick={fetchFees} />
        {feeNotes.map((note) => <Notice key={note} tone="info">{note}</Notice>)}
        <details className="conn-details"><summary>Ver ou alterar taxas manualmente</summary><FeesEditor methods={methods} fees={fees} maxInstallments={p?.capabilities?.max_installments ?? 1} onChange={setFees} provider={p?.id} minimums={p?.capabilities?.minimum_amount} /></details>
      </section>
      <section className="conn-form-section"><div className="conn-form-intro"><b>Pagamento e avisos</b><span>{['inter', 'efi'].includes(account.provider) && account.webhook_mode === 'polling'
        ? `A SuyPay consulta o Pix no ${providerName(account.provider)} até que o receptor mTLS esteja configurado.`
        : ['inter', 'efi'].includes(account.provider) ? `A SuyPay cadastra e confere os avisos Pix no ${providerName(account.provider)}.`
          : 'Copie o endereço abaixo para receber atualizações da conta.'}</span></div>
        {p?.capabilities?.hosted_checkout && <CheckoutField name={p.name} value={checkout} onChange={setCheckout} />}
        {p?.capabilities?.pix_automatic && !p.capabilities?.pix_automatic_always && <PixAutomaticField value={pixAutomaticStatus} onChange={setPixAutomaticStatus} />}
        {!p?.capabilities?.pix_automatic && <p className="field-msg">Esta conta não oferece Pix Automático.</p>}
        {account.webhook_url && <Field label="Endereço de avisos" hint={WEBHOOK_HELP[account.provider] ?? 'Essa conta recebe o endereço junto com cada cobrança. Não precisa configurar nada.'}>
          <div className="secret"><span>{account.webhook_url}</span><Copy text={account.webhook_url} /></div>
        </Field>}
        {['inter', 'efi'].includes(account.provider) && (account.provider !== 'efi' || account.methods?.includes('pix')) && <>
          {webhookStatus === 'polling' && <Notice tone="warn">Os pagamentos Pix são confirmados por consulta ao banco quando a página de pagamento ou a cobrança é consultada; a conciliação automática roda diariamente. Sem o receptor mTLS, a confirmação pode demorar.</Notice>}
          {webhookStatus === 'checking' && <p className="field-msg">Conferindo o cadastro no {providerName(account.provider)}…</p>}
          {webhookStatus === 'ok' && <Notice tone="ok">Avisos Pix cadastrados no {providerName(account.provider)} para esta conta.</Notice>}
          {webhookStatus === 'missing' && <Notice tone="warn">O {providerName(account.provider)} não tem este endereço cadastrado para a chave Pix. Cadastre novamente para receber os avisos.</Notice>}
          {webhookStatus === 'error' && <Notice tone="warn">Não foi possível conferir o cadastro no {providerName(account.provider)} agora. Você pode tentar novamente.</Notice>}
          {webhookStatus !== 'polling' && <Button loading={busy === 'webhook'} disabled={busy !== null && busy !== 'webhook'} onClick={syncWebhook}>Cadastrar novamente no {providerName(account.provider)}</Button>}
        </>}
        {(p?.webhook_events?.length ?? 0) > 0 && <details className="conn-details"><summary>Quais eventos configurar?</summary><WebhookEvents groups={p?.webhook_events ?? []} /></details>}
      </section>
      <details className="conn-details" open={showCreds} onToggle={(e) => setShowCreds(e.currentTarget.open)}><summary>Trocar chaves de acesso</summary><Credentials fields={p?.credential_fields ?? []} value={creds} onChange={setCreds} editing interFiles={account.provider === 'inter'} /></details>
    </Dialog>
  )
}

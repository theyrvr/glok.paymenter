import { useEffect, useState } from 'react'
import { useParams } from 'react-router-dom'
import { Link } from '../../lib/router'
import { AsaasDisclosure } from '../../components/AsaasDisclosure'
import { Method, Via } from '../../components/bits'
import { I } from '../../components/icons'
import { Qr } from '../../components/Qr'
import { api } from '../../lib/api'
import { date, DISPUTE_STATUS_LABEL, FEE_STATUS, METHOD_LABEL, money } from '../../lib/format'
import { useCan } from '../../lib/perms'
import { useApi } from '../../lib/useApi'
import { Badge, Button, Card, Copy, Dialog, Field, MoneyInput, Notice, RollNumber, Skeleton, Status, useConfirm, useToast, SkeletonDetail } from '../../ui'
import { RISK_FLAG, RISK_LEVEL } from './Protection'
import { DeliveryCard } from './Proofs'

const EVENT: Record<string, { label: string; tone: string; icon: keyof typeof I }> = {
  'payment.created': { label: 'Cobrança criada', tone: 'brand', icon: 'plus' },
  'payment.processing': { label: 'Em análise', tone: '', icon: 'refresh' },
  'payment.succeeded': { label: 'Pagamento recebido', tone: 'ok', icon: 'check' },
  'payment.failed': { label: 'Não foi aprovado', tone: 'bad', icon: 'x' },
  'payment.attempt_failed': { label: 'Tentativa recusada, link reaberto', tone: 'warn', icon: 'x' },
  'payment.canceled': { label: 'Cancelada', tone: '', icon: 'x' },
  'payment.refunded': { label: 'Devolvido ao cliente', tone: '', icon: 'back' },
  'payment.partially_refunded': { label: 'Devolução parcial', tone: '', icon: 'back' },
  'refund.created': { label: 'Devolução registrada', tone: '', icon: 'back' },
  'refund.updated': { label: 'Devolução atualizada', tone: '', icon: 'back' },
  'dispute.created': { label: 'Cliente contestou', tone: 'bad', icon: 'alert' },
  'dispute.updated': { label: 'Contestação atualizada', tone: '', icon: 'alert' },
  'dispute.closed': { label: 'Contestação encerrada', tone: '', icon: 'check' },
}

const REFUND: Record<string, { label: string; tone: 'ok' | 'bad' | 'neutral' }> = {
  pending: { label: 'Em andamento', tone: 'neutral' }, succeeded: { label: 'Devolvido', tone: 'ok' }, failed: { label: 'Recusada', tone: 'bad' },
}

export function PaymentDetail() {
  const { id } = useParams()
  const toast = useToast()
  const confirm = useConfirm()
  const [watch, setWatch] = useState(true)
  // while the customer can still pay, check often so "Pago" shows up without reloading the page
  const { data: p, reload, error } = useApi(`/v1/payments/${id}`, [], { every: watch ? 8000 : 30_000 })
  const { data: catalog } = useApi('/v1/providers')
  const { data: subs } = useApi(p?.splits?.length ? '/v1/subaccounts?limit=100' : null, [p?.splits?.length])
  const subName = (sid: string) => subs?.data?.find((x: any) => x.id === sid)?.name ?? sid
  // subaccounts' parts and the fee of the app that created it (when it was charged): both leave the company's net
  const splitTotal = (p?.splits ?? []).reduce((t: number, x: any) => t + x.amount, 0) + (p?.application_fee && p.application_fee.status !== 'skipped' ? p.application_fee.amount : 0)
  const providerCapabilities = catalog?.data?.find((c: any) => c.id === p?.provider)?.capabilities
  const canSimulate = !!providerCapabilities?.simulate_payment && (!p?.pix_due_date || !!providerCapabilities?.pix_due_date_simulation)
  useEffect(() => { if (p) setWatch(['requires_method', 'pending', 'processing'].includes(p.status)) }, [p?.status]) // eslint-disable-line
  const can = useCan()
  const [busy, setBusy] = useState<string | null>(null)
  const [refund, setRefund] = useState<number | null>(null)

  const act = async (name: string, path: string, body: unknown, ok: string) => {
    setBusy(name)
    try { await api(path, { method: 'POST', body }); await reload(); toast(ok) }
    catch (e) { toast((e as Error).message, 'bad') }
    finally { setBusy(null) }
  }

  if (error) return <Notice tone="bad">{error.message}</Notice>
  if (!p) return <SkeletonDetail />

  const na = p.next_action
  const walletBaas = p.wallet_baas?.provider === 'asaas' ? p.wallet_baas : null
  const remaining = p.amount - p.amount_refunded
  const canRefund = can('payments.refund') && ['succeeded', 'partially_refunded'].includes(p.status)
  const canCancel = can('charges.create') && (p.status === 'requires_method' || (['pending', 'processing'].includes(p.status) && !!p.provider_payment_id))
  const cancel = async () => {
    const what = p.method === 'pix' ? 'O QR code' : p.method === 'boleto' ? 'O boleto' : 'O link'
    if (!(await confirm({ title: 'Cancelar esta cobrança?', text: `${what} para de funcionar e o cliente não consegue mais pagar. Não dá para desfazer.`, confirm: 'Cancelar cobrança', cancel: 'Voltar', danger: true }))) return
    await act('cancel', `/v1/payments/${p.id}/cancel`, {}, 'Cobrança cancelada')
  }
  const winner = p.attempts.find((a: any) => a.status === 'succeeded')
  const openPaymentPage = (value: string) => {
    try {
      const url = new URL(value)
      if (url.protocol !== 'https:' && !(url.protocol === 'http:' && ['localhost', 'checkout.localhost', 'pay.localhost'].includes(url.hostname))) throw new Error('invalid url')
      window.open(url.href, '_blank', 'noopener,noreferrer')
    } catch { toast('O endereço do pagamento é inválido. Peça um novo link.', 'bad') }
  }

  return (
    <>
      <Link to="/app/payments" className="back"><I.back />Pagamentos</Link>
      <div className="pay-hero">
        <div className="row wrap" style={{ gap: 12 }}><span className="pay-amount"><RollNumber value={p.amount} format={money} /></span><Status status={p.status} /></div>
        <div className="pay-meta">
          <Method method={p.method} only={p.payment_methods} />
          <span>{p.customer?.name}</span>
          <span>{date(p.created_at)}</span>
          <Copy text={p.id} label={p.id} />
        </div>
        <div className="btn-row">
          {p.mode === 'test' && canSimulate && can('charges.create') && p.status === 'pending' && <Button variant="primary" icon={<I.check />} loading={busy === 'sim'} onClick={() => act('sim', `/v1/payments/${p.id}/simulate`, {}, 'Pagamento recebido (teste)')}>Simular pagamento</Button>}
          {p.mode === 'test' && p.provider === 'sandbox' && p.status === 'succeeded' && !p.disputes?.length && <Button icon={<I.alert />} loading={busy === 'dsp'} onClick={() => act('dsp', `/v1/payments/${p.id}/simulate-dispute`, {}, p.method === 'pix' ? 'MED aberto (teste)' : 'Chargeback aberto (teste)')}>Simular contestação</Button>}
          {p.provider_payment_id && <Button icon={<I.refresh />} loading={busy === 'sync'} onClick={() => act('sync', `/v1/payments/${p.id}/sync`, {}, 'Situação atualizada')}>Atualizar</Button>}
          {['succeeded', 'partially_refunded', 'refunded'].includes(p.status) && p.payment_url && <Button icon={<I.receipt />} onClick={() => openPaymentPage(p.payment_url)}>Comprovante</Button>}
          {canRefund && <Button variant="danger" icon={<I.back />} onClick={() => setRefund(remaining)}>Devolver</Button>}
          {canCancel && <Button variant="danger" icon={<I.x />} loading={busy === 'cancel'} onClick={cancel}>Cancelar cobrança</Button>}
        </div>
      </div>

      {walletBaas && <AsaasDisclosure sealUrl={walletBaas.seal_url}>Cobrança processada pelo Asaas na Carteira.</AsaasDisclosure>}
      {p.failure_reason && <Notice tone={p.status === 'requires_method' ? 'warn' : 'bad'} action={p.failure_code === 'risk_blocked' ? <Link className="link small" to="/app/protection">Proteção <I.arrow /></Link> : undefined}><b>{p.status === 'requires_method' ? 'Última tentativa recusada (o link continua aberto):' : 'Por que não passou:'}</b> {p.failure_reason}</Notice>}
      {p.risk && p.risk.level !== 'normal' && p.failure_code !== 'risk_blocked' && (
        <Notice tone={RISK_LEVEL[p.risk.level]?.tone ?? 'warn'} action={<Link className="link small" to="/app/protection">Proteção <I.arrow /></Link>}>
          <b>{RISK_LEVEL[p.risk.level]?.label ?? 'Atenção'}:</b> {p.risk.flags.map((f: string) => RISK_FLAG[f] ?? f).join(' ')} Confira antes de enviar o produto.
        </Notice>
      )}
      {p.disputes?.filter((d: any) => ['open', 'under_review'].includes(d.status)).map((d: any) => (
        <Notice key={d.id} tone="warn" action={<Link to={`/app/disputes?open=${d.id}`} className="btn btn-secondary btn-sm">Responder</Link>}>
          <b>{d.kind === 'med' ? 'O cliente pediu o dinheiro de volta pelo MED do Pix.' : 'O cliente contestou a compra no cartão.'}</b> {DISPUTE_STATUS_LABEL[d.status]}{d.due_at ? `, responda até ${date(d.due_at)}` : ''}.
        </Notice>
      ))}
      {p.subscription_id && <Notice tone="info" action={<Link to={`/app/subscriptions/${p.subscription_id}`} className="btn btn-secondary btn-sm">Ver</Link>}>Cobrança de uma assinatura.</Notice>}

      <div className="grid grid-main">
        <div className="stack">
          {p.payment_url && <Card title="Link de pagamento" subtitle={p.status === 'requires_method' ? (p.payment_methods?.length === 1 ? `Envie este link. O cliente paga por ${(METHOD_LABEL[p.payment_methods[0]] ?? p.payment_methods[0]).toLowerCase()} nessa página.` : 'Envie este link. O cliente escolhe como pagar, e a forma aparece aqui.') : p.method ? `Forma escolhida: ${METHOD_LABEL[p.method] ?? p.method}` : 'Página para acompanhar a cobrança'}>
            <div className="stack" style={{ gap: 12 }}>
              <div className="payload payment-url" aria-label="Link de pagamento">{p.payment_url}</div>
              <div className="btn-row">
                <ShareLink url={p.payment_url} />
                <Button variant="secondary" iconRight={<I.external />} onClick={() => openPaymentPage(p.payment_url)}>Abrir página</Button>
              </div>
            </div>
          </Card>}
          {na?.type === 'pix_qr' && p.status === 'pending' && (
            <Card title="Pix para o cliente pagar" subtitle={na.due_date || p.pix_due_date ? `Vencimento em ${date(na.due_date ?? p.pix_due_date, false)}` : na.expires_at ? `Vale até ${date(na.expires_at)}` : undefined}>
              <div className="qr">
                <Qr value={na.qr_code} image={na.qr_code_base64} />
                <div className="stack grow" style={{ gap: 10, width: '100%', minWidth: 0 }}>
                  <div className="payload">{na.qr_code}</div>
                  <div className="row wrap">
                    <Button icon={<I.copy />} onClick={() => { navigator.clipboard.writeText(na.qr_code); toast('Código Pix copiado') }}>Copiar Pix copia e cola</Button>
                  </div>
                </div>
              </div>
            </Card>
          )}
          {na?.type === 'boleto' && p.status === 'pending' && (
            <Card title="Boleto" subtitle={na.due_date ? `Vence em ${date(na.due_date, false)}` : undefined}>
              <div className="stack" style={{ gap: 10 }}>
                <div className="payload" style={{ fontSize: 14 }}>{na.digitable_line ?? na.barcode}</div>
                <div className="row wrap">
                  <Button icon={<I.copy />} onClick={() => { navigator.clipboard.writeText(na.digitable_line ?? na.barcode ?? ''); toast('Linha digitável copiada') }}>Copiar código</Button>
                  {na.url && <Button variant="ghost" iconRight={<I.external />} onClick={() => open(na.url, '_blank')}>Abrir boleto</Button>}
                </div>
              </div>
            </Card>
          )}
          {na?.type === 'redirect' && <Notice tone="info" action={<Button size="sm" onClick={() => open(na.url, '_blank')}>Abrir</Button>}>O banco do cliente pediu uma confirmação extra do cartão.</Notice>}

          {['succeeded', 'partially_refunded'].includes(p.status) && (can('charges.create') || can('disputes.respond')) && <DeliveryCard payment={p} onSaved={reload} />}
          <Card title="Valores">
            <dl className="kv">
              <div><dt>Valor da venda</dt><dd className="num">{money(p.amount)}</dd></div>
              <div><dt>{walletBaas ? 'Tarifa do Asaas' : 'Taxa'}</dt><dd className="num">− {money(p.fee)}</dd></div>
              {p.amount_refunded > 0 && <div><dt>Devolvido</dt><dd className="num">− {money(p.amount_refunded)}</dd></div>}
              {p.splits?.map((x: any) => <div key={x.subaccount_id}><dt><Link to="/app/subaccounts" className="link">Para {subName(x.subaccount_id)}</Link></dt><dd className="num">− {money(x.amount)}</dd></div>)}
              {p.application_fee && <div><dt>Taxa de {p.application_fee.app_name}<div className="xs muted">{p.application_fee.status === 'skipped' ? 'Não cobrada: a conta desta venda não divide com o app' : 'App que criou a cobrança, pelo que a empresa aceitou'}</div></dt><dd className="num">{p.application_fee.status === 'skipped' ? <Badge dot>{FEE_STATUS.skipped}</Badge> : `− ${money(p.application_fee.amount)}`}</dd></div>}
              <div><dt className="strong">Você recebe</dt><dd className="num strong" style={{ fontSize: 'var(--fs-lg)' }}>{money(p.net != null ? p.net - p.amount_refunded - splitTotal : null)}</dd></div>
            </dl>
          </Card>

          {p.refunds?.length > 0 && (
            <Card title="Devoluções" subtitle={p.refunds.some((r: any) => r.source === 'provider') ? 'Inclui devoluções feitas direto no painel da conta' : undefined}>
              <dl className="kv">
                {p.refunds.map((r: any) => (
                  <div key={r.id}>
                    <dt>{date(r.created_at)}<div className="xs muted">{r.source === 'provider' ? 'Pelo painel da conta' : r.reason || 'Pela Sarah'}</div></dt>
                    <dd className="row" style={{ gap: 8, justifyContent: 'flex-end' }}><span className="num">{money(r.amount)}</span><Badge tone={REFUND[r.status]?.tone ?? 'neutral'} dot>{REFUND[r.status]?.label ?? r.status}</Badge></dd>
                  </div>
                ))}
              </dl>
            </Card>
          )}

          <Card title="Por onde passou" subtitle={p.attempts.some((a: any) => a.status === 'skipped') ? 'Contas que não aceitam os dados desta venda foram puladas' : p.attempts.length > 1 ? 'Uma conta falhou e a Sarah tentou a próxima automaticamente' : 'A conta escolhida para esta venda'}>
            {p.attempts.length ? (
              <div className="attempts">
                {p.attempts.map((a: any, i: number) => (
                  <div key={a.id} className={`attempt ${a.status === 'succeeded' ? 'is-win' : ''}`}>
                    <span className="attempt-n">{i + 1}</span>
                    <span className="grow"><Via provider={a.provider} />{a.error && <div className="xs muted" style={{ marginTop: 4 }}>{a.error}</div>}</span>
                    {a.status === 'succeeded' ? <Badge tone="ok" dot>Aceitou</Badge> : a.status === 'skipped' ? <Badge tone="neutral" dot>Pulada</Badge> : <Badge tone="bad" dot>Falhou</Badge>}
                  </div>
                ))}
              </div>
            ) : p.status === 'requires_method' ? <p className="muted small" style={{ margin: 0 }}>A conta será escolhida depois que o cliente definir como pagar.</p> : <p className="muted small" style={{ margin: 0 }}>Nenhuma conta conectada aceitou {p.method === 'pix' ? 'Pix' : p.method === 'card' ? 'cartão' : 'boleto'}. <Link to="/app/connections" className="link">Conectar conta</Link></p>}
          </Card>
        </div>

        <div className="stack">
          <Card title="Cliente">
            <dl className="kv">
              <div><dt>Nome</dt><dd>{p.customer?.name}</dd></div>
              <div><dt>E-mail</dt><dd>{p.customer?.email ?? '—'}</dd></div>
              <div><dt>Documento</dt><dd className="mono">{p.customer?.document ?? '—'}</dd></div>
              {p.customer?.phone && <div><dt>Celular</dt><dd>{p.customer.phone}</dd></div>}
            </dl>
          </Card>
          <Card title="Histórico">
            {!p.events.length ? <p className="muted small" style={{ margin: 0 }}>Os passos desta cobrança aparecem aqui: criada, paga, devolvida.</p> : <ul className="timeline">
              {p.events.map((e: any) => {
                const m = EVENT[e.type] ?? { label: e.type, tone: '', icon: 'sparkle' as const }
                const Ic = I[m.icon]
                return <li key={e.id}><span className={`tl-dot ${m.tone}`}><Ic /></span><span><b>{m.label}</b><small>{date(e.created_at)}</small></span></li>
              })}
            </ul>}
          </Card>
          <Card title="Detalhes">
            <dl className="kv">
              <div><dt>Recebido por</dt><dd><Via provider={winner?.provider ?? p.provider} /></dd></div>
              <div><dt>Forma de pagamento</dt><dd><Method method={p.method} only={p.payment_methods} /></dd></div>
              <div><dt>Código na conta</dt><dd>{p.provider_payment_id ? <Copy text={p.provider_payment_id} label={p.provider_payment_id} /> : '—'}</dd></div>
              {p.end_to_end_id && <div><dt>Pix (E2E)</dt><dd><Copy text={p.end_to_end_id} label={p.end_to_end_id} /></dd></div>}
              {p.failure_code && <div><dt>Código do erro</dt><dd className="mono">{p.failure_code}</dd></div>}
              <div><dt>Modo</dt><dd>{p.mode === 'test' ? 'Teste' : 'Real'}</dd></div>
            </dl>
          </Card>
          {Object.keys(p.metadata ?? {}).length > 0 && (
            <Card title="Informações extras" subtitle="O metadata que veio com a cobrança">
              <dl className="kv">{Object.entries(p.metadata).map(([k, v]) => <div key={k}><dt className="mono">{k}</dt><dd>{String(v)}</dd></div>)}</dl>
            </Card>
          )}
        </div>
      </div>

      <Dialog open={refund !== null} onClose={() => setRefund(null)} title="Devolver dinheiro" description={`Você pode devolver até ${money(remaining)}.`} size="sm"
        footer={<><Button variant="ghost" onClick={() => setRefund(null)}>Cancelar</Button><Button variant="danger" loading={busy === 'refund'} disabled={!refund || refund > remaining} onClick={async () => { await act('refund', `/v1/payments/${p.id}/refund`, { amount: refund }, 'Devolução enviada'); setRefund(null) }}>Devolver {money(refund)}</Button></>}>
        {walletBaas && <AsaasDisclosure sealUrl={walletBaas.seal_url}>A devolução é processada pelo Asaas.</AsaasDisclosure>}
        <Field label="Quanto devolver"><MoneyInput size="lg" value={refund ?? 0} onChange={setRefund} /></Field>
        {p.mode === 'live' && <Notice tone="warn">O dinheiro volta para o cliente de verdade.</Notice>}
      </Dialog>
    </>
  )
}

/** The public page the customer opens: QR code, boleto and live status. */
export function ShareLink({ url }: { url: string }) {
  const toast = useToast()
  const share = async () => {
    if (navigator.share) { try { await navigator.share({ title: 'Pagamento', url }); return } catch { /* cancelled */ } }
    try { await navigator.clipboard.writeText(url); toast('Link de pagamento copiado') }
    catch { toast('Não foi possível copiar o link. Selecione o endereço acima.', 'bad') }
  }
  return <Button variant="secondary" icon={<I.share />} onClick={share}>Compartilhar link</Button>
}

import { useEffect, useState } from 'react'
import { I } from '../../components/icons'
import { api } from '../../lib/api'
import { docsUrl, relative } from '../../lib/format'
import { currentDeviceId, DEVICE_CHANGED, enableNotifications, isNativeApp, syncThisDevice } from '../../lib/native'
import { useApi } from '../../lib/useApi'
import { useSession } from '../../lib/session'
import { Badge, Button, Card, Checkbox, Empty, Notice, SkeletonRows, Switch, useConfirm, useToast } from '../../ui'

const EVENT_LABEL: Record<string, string> = {
  'payment.succeeded': 'Venda aprovada',
  'payment.refunded': 'Devolução feita (inteira ou parcial)',
  'risk.blocked': 'Cobrança barrada pela Proteção',
  'dispute.created': 'Nova contestação (MED ou chargeback)',
  'dispute.closed': 'Contestação ganha, perdida ou encerrada',
  'payout.paid': 'Saque pago',
  'payout.failed': 'Saque não concluído',
  'subscription.activated': 'Nova assinatura',
  'subscription.past_due': 'Assinatura atrasada no cartão',
  'subscription.canceled': 'Assinatura cancelada',
}
/** The list in groups, so ten switches read as three short lists */
const GROUPS: [string, string[]][] = [
  ['Vendas', ['payment.succeeded', 'payment.refunded', 'risk.blocked']],
  ['Contestações', ['dispute.created', 'dispute.closed']],
  ['Saques', ['payout.paid', 'payout.failed']],
  ['Assinaturas', ['subscription.activated', 'subscription.past_due', 'subscription.canceled']],
]

/**
 * Configuração › Geral: the phones where this person has the SuyPay app, and what each one is told. Per person,
 * not per company: each one in the team picks their own notifications.
 */
export function PhonesCard() {
  const s = useSession()
  const toast = useToast()
  const confirm = useConfirm()
  const { data, reload } = useApi<{ data: any[]; events: string[] }>('/v1/me/devices', [], { every: 0 })
  const [busy, setBusy] = useState<string | null>(null)
  const native = isNativeApp()
  const [here, setHere] = useState(currentDeviceId)
  // a phone that already allows notifications is registered again on opening (after signing out and back in, the
  // app asks nothing, and this screen said "not on"): the button only shows once that check is over
  const [checked, setChecked] = useState(!native)
  useEffect(() => {
    if (!native) return
    const changed = () => { setHere(currentDeviceId()); reload() }
    addEventListener(DEVICE_CHANGED, changed)
    void syncThisDevice().finally(() => setChecked(true))
    return () => removeEventListener(DEVICE_CHANGED, changed)
  }, []) // eslint-disable-line react-hooks/exhaustive-deps
  const off = native && checked && !!data && !data.data.some((d) => d.id === here)

  const save = async (d: any, patch: Record<string, unknown>) => {
    setBusy(d.id)
    try { await api(`/v1/me/devices/${d.id}`, { method: 'PATCH', body: patch }); reload() }
    catch (e) { toast((e as Error).message, 'bad') } finally { setBusy(null) }
  }
  const test = async (d: any) => {
    setBusy(`t:${d.id}`)
    try {
      const r = await api<{ result: string }>(`/v1/me/devices/${d.id}/test`, { method: 'POST' })
      toast(r.result === 'sent' ? 'Notificação enviada. Confira o celular.' : r.result === 'gone' ? 'Esse celular não recebe mais: abra o app de novo para religar.' : 'Não deu para enviar agora. Tente de novo.', r.result === 'sent' ? 'ok' : 'bad')
      if (r.result === 'gone') reload()
    } catch (e) { toast((e as Error).message, 'bad') } finally { setBusy(null) }
  }
  const remove = async (d: any) => {
    if (!(await confirm({ title: 'Parar as notificações neste celular?', text: 'Ele volta a receber quando você abrir o app e permitir de novo.', confirm: 'Parar', danger: true }))) return
    await api(`/v1/me/devices/${d.id}`, { method: 'DELETE' }).catch(() => null)
    reload()
  }
  const turnOn = async () => {
    setBusy('on')
    try {
      const r = await enableNotifications()
      if (r === 'granted') toast('Notificações ligadas')
      else toast('O celular não permitiu. Libere as notificações da SuyPay nos ajustes do celular.', 'bad')
    } finally { setBusy(null) }
  }

  return (
    <Card title="Notificações no celular" subtitle="Cada venda aprovada aparece no seu celular na hora, pelo app da SuyPay. Só para você: cada pessoa da equipe escolhe as dela."
      actions={off ? <Button size="sm" variant="primary" loading={busy === 'on'} onClick={turnOn}>Ligar neste celular</Button> : undefined}>
      {!data || !checked ? <SkeletonRows n={2} h={56} /> : !data.data.length ? (
        <Empty icon={<I.bell />} title={native ? 'Este celular ainda não recebe' : 'Nenhum celular'}
          text={native ? 'Toque em “Ligar neste celular” e permita as notificações.' : 'Instale o app da SuyPay no Android ou no iPhone, entre com a sua conta e permita as notificações.'}
          action={!native && <a className="btn btn-secondary btn-md" href={docsUrl('/app')} target="_blank" rel="noreferrer"><span className="btn-label">Como instalar</span></a>} />
      ) : (
        <div className="stack phones">
          {data.data.map((d) => (
            <section key={d.id} className="phone">
              <header className="row wrap" style={{ gap: 8, justifyContent: 'space-between' }}>
                <span className="row" style={{ gap: 10 }}>
                  <span className="phone-ic"><I.phone /></span>
                  <span><b className="strong">{d.name || (d.platform === 'ios' ? 'iPhone' : 'Android')}</b>{d.id === here && <Badge tone="brand">Este</Badge>}<small className="xs muted" style={{ display: 'block' }}>Ativo {relative(d.last_seen_at)}</small></span>
                </span>
                <span className="row" style={{ gap: 4 }}>
                  <Button size="sm" variant="ghost" loading={busy === `t:${d.id}`} onClick={() => test(d)}>Enviar teste</Button>
                  <Button size="sm" variant="ghost" onClick={() => remove(d)}>Parar</Button>
                </span>
              </header>
              {GROUPS.map(([title, evs]) => {
                const shown = evs.filter((ev) => data.events.includes(ev))
                return shown.length ? (
                  <div key={title} className="phone-group">
                    <div className="nav-h">{title}</div>
                    <div className="phone-events">
                      {shown.map((ev) => (
                        <Checkbox key={ev} checked={d.prefs.events.includes(ev)} disabled={busy === d.id}
                          onChange={(on) => save(d, { prefs: { ...d.prefs, events: on ? [...d.prefs.events, ev] : d.prefs.events.filter((x: string) => x !== ev) } })}>{EVENT_LABEL[ev] ?? ev}</Checkbox>
                      ))}
                    </div>
                  </div>
                ) : null
              })}
              <div className="row wrap" style={{ gap: 12, justifyContent: 'space-between' }}>
                <span className="small">Avisar também do modo de teste<small className="xs muted" style={{ display: 'block' }}>Chegam com “Teste” no começo, num canal só delas no celular</small></span>
                <Switch checked={!!d.prefs.test} disabled={busy === d.id} label="Avisar também do modo de teste" onChange={(v) => save(d, { prefs: { ...d.prefs, test: v } })} />
              </div>
              {s.orgs.length > 1 && <div className="row wrap" style={{ gap: 12, justifyContent: 'space-between' }}>
                <span className="small">Avisar das vendas de {s.org?.name}</span>
                <Switch checked={!d.muted_orgs.includes(s.org?.id)} disabled={busy === d.id} label={`Avisar das vendas de ${s.org?.name}`}
                  onChange={(v) => save(d, { muted_orgs: v ? d.muted_orgs.filter((o: string) => o !== s.org?.id) : [...d.muted_orgs, s.org?.id] })} />
              </div>}
            </section>
          ))}
          {off && <Notice tone="info">Este celular ainda não está na lista. Toque em “Ligar neste celular”.</Notice>}
        </div>
      )}
    </Card>
  )
}

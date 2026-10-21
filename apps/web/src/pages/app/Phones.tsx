import { useEffect, useState } from 'react'
import { I } from '../../components/icons'
import { api } from '../../lib/api'
import { docsUrl, relative } from '../../lib/format'
import { currentDeviceId, DEVICE_CHANGED, desktopNotificationsOff, enableNotifications, isDesktopApp, isNativeApp, registerThisComputer, stopThisComputer, syncThisDevice, type DeviceState } from '../../lib/native'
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
 * Configuração › Geral: the phones and computers where this person has the SuyPay app, and what each one is told.
 * Per person, not per company: each one in the team picks their own notifications.
 */
export function PhonesCard() {
  const s = useSession()
  const toast = useToast()
  const confirm = useConfirm()
  const { data, reload, setData } = useApi<{ data: any[]; events: string[] }>('/v1/me/devices', [], { every: 0 })
  const [busy, setBusy] = useState<string | null>(null)
  const computer = isDesktopApp()
  const native = isNativeApp() || computer
  const thisOne = computer ? 'neste computador' : 'neste celular'
  const [here, setHere] = useState(currentDeviceId)
  // a phone that already allows notifications is registered again on opening (after signing out and back in, the
  // app asks nothing, and this screen said "not on"): the button only shows once that check is over
  const [state, setState] = useState<DeviceState | null>(native ? null : 'on')
  useEffect(() => {
    if (!native) return
    const changed = () => { setHere(currentDeviceId()); reload() }
    addEventListener(DEVICE_CHANGED, changed)
    void (computer ? (desktopNotificationsOff() ? Promise.resolve<DeviceState>('prompt') : registerThisComputer()) : syncThisDevice()).then(setState)
    return () => removeEventListener(DEVICE_CHANGED, changed)
  }, []) // eslint-disable-line react-hooks/exhaustive-deps
  const checked = state !== null
  const off = native && checked && !!data && !data.data.some((d) => d.id === here)

  // the list changes at once and the server follows: each switch builds on what is on screen, so quick taps on
  // several of them never undo each other
  const save = async (d: any, patch: Record<string, unknown>) => {
    setData((cur) => cur && { ...cur, data: cur.data.map((x) => (x.id === d.id ? { ...x, ...patch } : x)) })
    try { await api(`/v1/me/devices/${d.id}`, { method: 'PATCH', body: patch }) }
    catch (e) { toast((e as Error).message, 'bad'); reload() }
  }
  const test = async (d: any) => {
    setBusy(`t:${d.id}`)
    try {
      const r = await api<{ result: string }>(`/v1/me/devices/${d.id}/test`, { method: 'POST' })
      const pc = d.platform === 'desktop'
      toast(r.result === 'sent' ? `Notificação enviada. Confira ${pc ? 'o computador' : 'o celular'}.`
        : r.result === 'offline' ? 'O app desse computador está fechado agora: o aviso aparece quando ele abrir, se for na próxima hora.'
        : r.result === 'gone' ? 'Esse celular não recebe mais: abra o app de novo para religar.' : 'Não deu para enviar agora. Tente de novo.', r.result === 'sent' ? 'ok' : r.result === 'offline' ? 'info' : 'bad')
      if (r.result === 'gone') reload()
    } catch (e) { toast((e as Error).message, 'bad') } finally { setBusy(null) }
  }
  const remove = async (d: any) => {
    const pc = d.platform === 'desktop'
    if (!(await confirm({ title: pc ? 'Parar as notificações neste computador?' : 'Parar as notificações neste celular?', text: pc ? 'Ele volta a receber quando alguém tocar em “Ligar neste computador” no app dele.' : 'Ele volta a receber quando você abrir o app e permitir de novo.', confirm: 'Parar', danger: true }))) return
    await api(`/v1/me/devices/${d.id}`, { method: 'DELETE' }).catch(() => null)
    if (computer && d.id === here) { stopThisComputer(); setState('prompt') }
    reload()
  }
  const turnOn = async () => {
    setBusy('on')
    try {
      const r = computer ? await registerThisComputer(true) : await enableNotifications()
      setState(r)
      if (r === 'on') toast(`Notificações ligadas ${thisOne}`)
      else if (r === 'offline') toast(`Não deu para registrar ${computer ? 'o computador' : 'o celular'} agora. Confira a internet e tente de novo.`, 'bad')
    } finally { setBusy(null) }
  }
  // what went wrong, in place, instead of a button that seems to do nothing
  const why = !off ? null
    : state === 'unavailable' ? <Notice tone="warn">Esta versão do app saiu sem o serviço de notificações. Instale a versão nova (o aviso aparece ao abrir o app, ou baixe em suypay.com) e toque em “Ligar neste celular” de novo.</Notice>
    : state === 'denied' ? <Notice tone="warn">O celular está bloqueando as notificações da SuyPay. Abra Ajustes › Apps › SuyPay › Notificações, permita, e toque em “Ligar neste celular”.</Notice>
    : <Notice tone="info">{computer ? 'Este computador' : 'Este celular'} ainda não está na lista. {computer ? 'Clique' : 'Toque'} em “Ligar {thisOne}”.</Notice>

  return (
    <Card title="Notificações" subtitle="Cada venda aprovada aparece na hora no seu celular ou computador, pelos apps da SuyPay. Só para você: cada pessoa da equipe escolhe as dela."
      actions={off ? <Button size="sm" variant="primary" loading={busy === 'on'} onClick={turnOn}>Ligar {thisOne}</Button> : undefined}>
      {!data || !checked ? <SkeletonRows n={2} h={56} /> : !data.data.length ? (<div className="stack">
        {(state === 'unavailable' || state === 'denied') && why}
        <Empty icon={<I.bell />} title={native ? `${computer ? 'Este computador' : 'Este celular'} ainda não recebe` : 'Nenhum aparelho'}
          text={native ? (computer ? 'Clique em “Ligar neste computador”.' : 'Toque em “Ligar neste celular” e permita as notificações.') : 'Instale o app da SuyPay no Android, no iPhone, no Windows ou no Linux, entre com a sua conta e permita as notificações.'}
          action={!native && <a className="btn btn-secondary btn-md" href={docsUrl('/app')} target="_blank" rel="noreferrer"><span className="btn-label">Como instalar</span></a>} />
      </div>) : (
        <div className="stack phones">
          {data.data.map((d) => (
            <section key={d.id} className="phone">
              <header className="row wrap" style={{ gap: 8, justifyContent: 'space-between' }}>
                <span className="row" style={{ gap: 10 }}>
                  <span className="phone-ic">{d.platform === 'desktop' ? <I.monitor /> : <I.phone />}</span>
                  <span><b className="strong">{d.name || (d.platform === 'ios' ? 'iPhone' : d.platform === 'desktop' ? 'Computador' : 'Android')}</b>{d.id === here && <Badge tone="brand">Este</Badge>}<small className="xs muted" style={{ display: 'block' }}>Ativo {relative(d.last_seen_at)}</small></span>
                </span>
                <span className="row" style={{ gap: 4 }}>
                  <Button size="sm" variant="ghost" loading={busy === `t:${d.id}`} onClick={() => test(d)}>Enviar teste</Button>
                  <Button size="sm" variant="danger" onClick={() => remove(d)}>Parar</Button>
                </span>
              </header>
              {GROUPS.map(([title, evs]) => {
                const shown = evs.filter((ev) => data.events.includes(ev))
                return shown.length ? (
                  <div key={title} className="phone-group">
                    <div className="nav-h">{title}</div>
                    <div className="phone-events">
                      {shown.map((ev) => (
                        <Checkbox key={ev} checked={d.prefs.events.includes(ev)}
                          onChange={(on) => save(d, { prefs: { ...d.prefs, events: on ? [...d.prefs.events, ev] : d.prefs.events.filter((x: string) => x !== ev) } })}>{EVENT_LABEL[ev] ?? ev}</Checkbox>
                      ))}
                    </div>
                  </div>
                ) : null
              })}
              <div className="row wrap" style={{ gap: 12, justifyContent: 'space-between' }}>
                <span className="small">Avisar também do modo de teste<small className="xs muted" style={{ display: 'block' }}>Chegam com “Teste” no começo{d.platform === 'desktop' ? '' : ', num canal só delas no celular'}</small></span>
                <Switch checked={!!d.prefs.test} label="Avisar também do modo de teste" onChange={(v) => save(d, { prefs: { ...d.prefs, test: v } })} />
              </div>
              {s.orgs.length > 1 && <div className="row wrap" style={{ gap: 12, justifyContent: 'space-between' }}>
                <span className="small">Avisar das vendas de {s.org?.name}</span>
                <Switch checked={!d.muted_orgs.includes(s.org?.id)} label={`Avisar das vendas de ${s.org?.name}`}
                  onChange={(v) => save(d, { muted_orgs: v ? d.muted_orgs.filter((o: string) => o !== s.org?.id) : [...d.muted_orgs, s.org?.id] })} />
              </div>}
            </section>
          ))}
          {why}
        </div>
      )}
    </Card>
  )
}

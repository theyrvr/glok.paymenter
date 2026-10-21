import { useRef, useState } from 'react'
import { PhonesCard } from './Phones'
import { useNavigate } from 'react-router-dom'
import { IS_DASH, orgPath } from '../../lib/router'
import { api } from '../../lib/api'
import { can, roleLabel, ROLES } from '../../lib/perms'
import { useSession } from '../../lib/session'
import { I } from '../../components/icons'
import { Avatar, Button, Card, Field, Input, Notice, PageHeader, useConfirm, useToast } from '../../ui'

const slugify = (v: string) => v.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9-]+/g, '-').replace(/-{2,}/g, '-').slice(0, 40)

const LOGO_SIZE = 512

/**
 * The picked file is redrawn in the browser before it goes up: at most 512×512, centered on a transparent square
 * (a wide logo keeps its shape), as WebP (PNG where the browser can't write WebP). Redrawing also drops whatever
 * the file carried besides the pixels. The server checks the result again by its bytes (server/lib/image.ts).
 */
async function squareLogo(file: File): Promise<Blob> {
  if (!/^image\/(png|jpeg|webp)$/.test(file.type)) throw new Error('Use uma imagem PNG, JPG ou WebP.')
  if (file.size > 10 * 1024 * 1024) throw new Error('A imagem passa de 10 MB. Use uma menor.')
  const bitmap = await createImageBitmap(file).catch(() => { throw new Error('Não conseguimos abrir essa imagem. Tente outra.') })
  if (bitmap.width < 32 || bitmap.height < 32) throw new Error('A imagem é pequena demais. Use pelo menos 32×32 pixels.')
  const side = Math.min(LOGO_SIZE, Math.max(bitmap.width, bitmap.height))
  const scale = side / Math.max(bitmap.width, bitmap.height)
  const w = Math.round(bitmap.width * scale), h = Math.round(bitmap.height * scale)
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = side
  const ctx = canvas.getContext('2d')!
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(bitmap, (side - w) / 2, (side - h) / 2, w, h)
  bitmap.close()
  const blob = await new Promise<Blob | null>((ok) => canvas.toBlob(ok, 'image/webp', 0.92))
  if (!blob) throw new Error('Não conseguimos preparar a imagem. Tente outra.')
  return blob
}

/** The company's logo: in the menu of companies and on every payment page it sends */
function LogoCard({ manage }: { manage: boolean }) {
  const s = useSession()
  const toast = useToast()
  const confirm = useConfirm()
  const input = useRef<HTMLInputElement>(null)
  const [busy, setBusy] = useState<'up' | 'del' | null>(null)
  const [error, setError] = useState<string | null>(null)
  const logo = s.org?.logo_url

  const pick = async (file: File | undefined) => {
    if (input.current) input.current.value = ''
    if (!file) return
    setBusy('up'); setError(null)
    try {
      await api('/v1/orgs/current/logo', { method: 'PUT', body: await squareLogo(file) })
      await s.refresh(); toast('Logo atualizado')
    } catch (e) { setError((e as Error).message) } finally { setBusy(null) }
  }
  const remove = async () => {
    if (!(await confirm({ title: 'Remover o logo?', text: 'A empresa volta a aparecer com a inicial do nome, no painel e nas páginas de pagamento.', confirm: 'Remover', danger: true }))) return
    setBusy('del'); setError(null)
    try { await api('/v1/orgs/current/logo', { method: 'DELETE' }); await s.refresh(); toast('Logo removido') }
    catch (e) { setError((e as Error).message) } finally { setBusy(null) }
  }

  return (
    <Card title="Logo" subtitle="Aparece na lista de empresas e no topo das páginas de pagamento que você envia.">
      <div className="logo-pick">
        <Avatar src={logo} name={s.org?.name} size={72} square />
        <div className="stack" style={{ gap: 8 }}>
          {manage ? (
            <div className="row wrap" style={{ gap: 8 }}>
              <Button variant="secondary" icon={<I.upload />} loading={busy === 'up'} disabled={!!busy} onClick={() => input.current?.click()}>{logo ? 'Trocar logo' : 'Enviar logo'}</Button>
              {logo && <Button variant="danger" icon={<I.trash />} loading={busy === 'del'} disabled={!!busy} onClick={remove}>Remover</Button>}
              <input ref={input} type="file" accept="image/png,image/jpeg,image/webp" hidden onChange={(e) => void pick(e.target.files?.[0])} />
            </div>
          ) : <span className="muted small">Só a dona e admins trocam o logo.</span>}
          <span className="muted small">PNG, JPG ou WebP, de preferência quadrado e com fundo transparente.</span>
        </div>
      </div>
      {error && <Notice tone="bad">{error}</Notice>}
    </Card>
  )
}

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
      <PageHeader title="Configuração" subtitle="Nome, logo e endereço da empresa, e as notificações no seu celular." />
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

      <LogoCard manage={manage} />

      <PhonesCard />

      <Card title="Seu acesso" subtitle={ROLES.find((r) => r.value === s.org?.role)?.detail}>
        <div className="row wrap" style={{ justifyContent: 'space-between', gap: 12 }}>
          <span className="strong">{roleLabel(s.org?.role)}</span>
          {s.org?.role !== 'owner' && <Button variant="danger" icon={<I.logout />} onClick={leave}>Sair da empresa</Button>}
        </div>
      </Card>
    </>
  )
}

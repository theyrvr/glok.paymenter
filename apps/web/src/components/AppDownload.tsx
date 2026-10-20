import { useEffect, useState } from 'react'
import { API } from '../lib/api'
import { inAppShell } from '../lib/native'
import { Button, Dialog, Notice, Skeleton } from '../ui'
import { I } from './icons'

/**
 * "Baixar o app" on the site, for the system the visitor is on: the Android APK, the iPhone's Tela de Início (the
 * panel as a PWA), the Windows installer, or Linux (AppImage and .deb). On a Mac, a tablet without one of those or
 * inside the app itself there is nothing to offer, so it doesn't show at all.
 */
export type AppOs = 'android' | 'ios' | 'windows' | 'linux'

const OS_NAME: Record<AppOs, string> = { android: 'Android', ios: 'iPhone', windows: 'Windows', linux: 'Linux' }

function detectOs(): AppOs | null {
  const ua = navigator.userAgent
  if (/Android/i.test(ua)) return 'android'
  // iPadOS asks for the desktop site: a Mac with a touch screen is an iPad
  if (/iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1)) return 'ios'
  if (/Windows NT/.test(ua)) return 'windows'
  if (/Linux|X11/.test(ua) && !/CrOS/.test(ua)) return 'linux'
  return null
}

/** Read after the first render: the landing is prerendered and hydrated, and the server can't know the system */
export function useAppOs() {
  const [os, setOs] = useState<AppOs | null>(null)
  useEffect(() => {
    const standalone = matchMedia('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone
    if (!inAppShell() && !standalone) setOs(detectOs())
  }, [])
  return os
}

type Build = { version: string; url: string; deb?: string }

export function AppDownload({ os, open, onClose }: { os: AppOs; open: boolean; onClose: () => void }) {
  const [build, setBuild] = useState<Build | null | 'none'>(null)
  useEffect(() => {
    if (!open || os === 'ios' || build) return
    fetch(`${API}/public/app/${os}`).then((r) => (r.ok ? r.json() : 'none')).then((b) => setBuild(b?.url ? b : 'none')).catch(() => setBuild('none'))
  }, [open, os]) // eslint-disable-line react-hooks/exhaustive-deps
  const ready = build && build !== 'none' ? build : null

  return (
    <Dialog open={open} onClose={onClose} size="sm" title={`SuyPay para ${OS_NAME[os]}`}
      description="O painel inteiro, com aviso de cada venda. Você entra com a mesma conta do GitHub que usa aqui.">
      {os === 'ios' ? (
        <ol className="app-steps">
          <li>Abra <b>suypay.com</b> no <b>Safari</b>.</li>
          <li>Toque em <b>Compartilhar</b> <I.share width={15} /> e depois em <b>Adicionar à Tela de Início</b>.</li>
          <li>Abra a SuyPay pelo ícone novo e entre com o GitHub.</li>
        </ol>
      ) : build === null ? <Skeleton h={44} /> : !ready ? (
        <Notice tone="info">Ainda não tem uma versão publicada para {OS_NAME[os]}. Enquanto isso, o painel funciona no navegador.</Notice>
      ) : (
        <>
          <div className="app-get">
            <Button variant="primary" size="lg" block icon={<I.download />} onClick={() => { location.href = ready.url }}>
              {os === 'linux' ? 'Baixar AppImage' : os === 'windows' ? 'Baixar para Windows' : 'Baixar o APK'}
            </Button>
            {os === 'linux' && ready.deb && <Button variant="secondary" size="lg" block onClick={() => { location.href = ready.deb! }}>Baixar .deb (Debian, Ubuntu)</Button>}
            <small className="muted">Versão {ready.version}</small>
          </div>
          <ol className="app-steps">
            {os === 'android' && <>
              <li>Abra o arquivo baixado e toque em <b>Instalar</b>.</li>
              <li>Se o Android pedir, permita instalar apps vindos do navegador. As próximas versões o próprio app oferece.</li>
            </>}
            {os === 'windows' && <>
              <li>Abra o instalador. Se aparecer <b>O Windows protegeu o computador</b>, clique em <b>Mais informações</b> e em <b>Executar assim mesmo</b>.</li>
              <li>O app se atualiza sozinho e pode mostrar no Discord a tela que você está usando (dá para desligar no ícone da bandeja).</li>
            </>}
            {os === 'linux' && <>
              <li>AppImage: dê permissão de execução (<span className="mono">chmod +x</span>) e abra. Ele se atualiza sozinho.</li>
              <li>.deb: instale com <span className="mono">sudo apt install ./arquivo.deb</span>.</li>
            </>}
          </ol>
        </>
      )}
    </Dialog>
  )
}

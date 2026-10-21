// The only things the panel can ask of the computer app (apps/web/src/lib/native.ts → DesktopBridge). Runs sandboxed
// and isolated: the panel sees these functions, not Electron or Node. main.cjs also checks every call comes from it.
const { contextBridge, ipcRenderer } = require('electron')

contextBridge.exposeInMainWorld('suypayDesktop', {
  platform: process.platform === 'win32' ? 'windows' : process.platform === 'darwin' ? 'mac' : 'linux',
  version: ipcRenderer.sendSync('version'),
  openExternal: (url) => ipcRenderer.send('open-external', String(url)),
  authPort: () => ipcRenderer.invoke('auth-port'),
  onAuthReturn: (fn) => { ipcRenderer.on('auth-return', (_e, url) => fn(String(url))) },
  setPresence: (p) => ipcRenderer.send('presence', p && typeof p.section === 'string' ? { section: p.section } : null),
  focus: () => ipcRenderer.send('focus'),
  // notifications: this computer's identity for the server, a system notification, and what a click on one opens
  device: () => ipcRenderer.invoke('device'),
  notify: (n) => ipcRenderer.send('notify', n && { title: String(n.title ?? ''), body: String(n.body ?? ''), tag: n.tag ? String(n.tag) : undefined, data: n.data && typeof n.data === 'object' ? JSON.parse(JSON.stringify(n.data)) : undefined, silent: n.silent === true }),
  onNotificationClick: (fn) => { ipcRenderer.on('notification-click', (_e, data) => fn(data ?? {})) },
})

/*
 * Our title bar (Windows and Linux; main.cjs hides the system's). Drawn here, not by the panel, so it is on every
 * page the window shows, the offline one too. It lives in a shadow root, out of reach of the panel's styles, and
 * takes the panel's colors through its CSS variables. Transparent: the top bar or the sidebar run up under it.
 * The panel already pads everything that touches the top by --inset-top (the phone's status bar): the bar's
 * height goes into the same variable.
 */
const BAR = 36
const ICONS = {
  minimize: '<path d="M6 12h12"/>',
  maximize: '<rect x="5.5" y="5.5" width="13" height="13" rx="3.5"/>',
  restore: '<rect x="4.5" y="8.5" width="11" height="11" rx="3"/><path d="M8.5 5.5H15a3.5 3.5 0 0 1 3.5 3.5v6.5"/>',
  close: '<path d="m7 7 10 10M17 7 7 17"/>',
}
const svg = (d, cls = '') => `<svg class="${cls}" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`
const CSS = `
:host { all: initial; position: fixed; z-index: 2147483647; inset: 0 0 auto; height: ${BAR}px; display: flex; justify-content: flex-end; align-items: center; gap: 2px; padding: 0 6px; box-sizing: border-box; -webkit-app-region: drag; user-select: none; font-family: var(--font, system-ui, sans-serif); animation: in .32s var(--ease, cubic-bezier(.25, 1, .5, 1)) both; }
@keyframes in { from { opacity: 0; transform: translateY(-4px); } }
button { all: unset; -webkit-app-region: no-drag; position: relative; display: grid; place-items: center; width: 40px; height: 26px; border-radius: 8px; color: var(--text-3, #877d83); cursor: default; transition: background-color .18s var(--ease, ease), color .18s var(--ease, ease), transform .18s var(--ease, ease), opacity .18s var(--ease, ease); }
button:hover { background: var(--surface-2, rgba(127, 127, 127, .14)); color: var(--text, currentColor); }
button:active { transform: scale(.92); }
button:focus-visible { box-shadow: 0 0 0 2px var(--brand, #ff3d7f); }
button.close:hover { background: var(--bad, #e5484d); color: #fff; }
svg { grid-area: 1 / 1; transition: opacity .2s var(--ease, ease), transform .28s var(--ease-emph, cubic-bezier(.05, .7, .1, 1)); }
.max .restore, .max.on .maximize { opacity: 0; transform: scale(.6) rotate(-8deg); }
.max.on .restore { opacity: 1; transform: none; }
:host(.blur) button:not(:hover) { opacity: .5; }
`

const frame = ipcRenderer.sendSync('frame')
const pad = (s) => document.documentElement?.style.setProperty('--safe-area-inset-top', s.fullscreen ? '0px' : `${BAR}px`)
// padded before the panel draws anything, so nothing jumps down when the bar shows up
if (frame) pad(frame)

function titleBar() {
  const state = frame
  if (!state || document.getElementById('suypay-frame')) return
  const host = document.createElement('div')
  host.id = 'suypay-frame'
  host.style.setProperty('-webkit-app-region', 'drag')
  const root = host.attachShadow({ mode: 'closed' })
  root.innerHTML = `<style>${CSS}</style>
<button class="min" type="button" title="Minimizar" aria-label="Minimizar">${svg(ICONS.minimize)}</button>
<button class="max" type="button">${svg(ICONS.maximize, 'maximize')}${svg(ICONS.restore, 'restore')}</button>
<button class="close" type="button" title="Fechar" aria-label="Fechar">${svg(ICONS.close)}</button>`
  const max = root.querySelector('.max')
  root.querySelector('.min').onclick = () => ipcRenderer.send('frame-do', 'minimize')
  max.onclick = () => ipcRenderer.send('frame-do', 'maximize')
  root.querySelector('.close').onclick = () => ipcRenderer.send('frame-do', 'close')
  const apply = (s) => {
    max.classList.toggle('on', s.maximized)
    max.title = s.maximized ? 'Restaurar' : 'Maximizar'
    max.setAttribute('aria-label', max.title)
    host.classList.toggle('blur', !s.focused)
    // full screen (F11): no bar and nothing padded for it
    host.style.display = s.fullscreen ? 'none' : ''
    pad(s)
  }
  apply(state)
  ipcRenderer.on('frame', (_e, s) => apply(s))
  document.documentElement.appendChild(host)
}
if (frame && document.readyState === 'loading') document.addEventListener('DOMContentLoaded', titleBar, { once: true })
else titleBar()

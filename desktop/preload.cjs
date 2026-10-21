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


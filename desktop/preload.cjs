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
})

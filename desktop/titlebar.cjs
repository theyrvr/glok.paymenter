// The bridge of our title bar (titlebar.html): the window's state and its three buttons, nothing else. main.cjs
// answers only this page.
const { contextBridge, ipcRenderer } = require('electron')

contextBridge.exposeInMainWorld('frame', {
  state: () => ipcRenderer.sendSync('frame'),
  onState: (fn) => { ipcRenderer.on('frame', (_e, s) => fn(s)) },
  minimize: () => ipcRenderer.send('frame-do', 'minimize'),
  maximize: () => ipcRenderer.send('frame-do', 'maximize'),
  close: () => ipcRenderer.send('frame-do', 'close'),
})

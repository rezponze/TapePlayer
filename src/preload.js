const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('tape', {
  load: () => ipcRenderer.invoke('albums:load'),
  select: (id) => ipcRenderer.send('albums:select', id),
  chooseFolder: () => ipcRenderer.invoke('albums:choose'),
  onCommand: (fn) => ipcRenderer.on('command', (_e, name, value) => fn(name, value)),
});

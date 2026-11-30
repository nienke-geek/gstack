const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('cats', {
  list: () => ipcRenderer.invoke('agents:list'),
  save: list => ipcRenderer.invoke('agents:save', list),
  run: (agent, task) => ipcRenderer.invoke('agent:run', { agent, task }),
  tasksList: () => ipcRenderer.invoke('tasks:list'),
  tasksSave: list => ipcRenderer.invoke('tasks:save', list),
  tasksReset: () => ipcRenderer.invoke('tasks:reset'),
  whiskersLoad: () => ipcRenderer.invoke('whiskers:load'),
  whiskersSave: state => ipcRenderer.invoke('whiskers:save', state),
  importChoose: () => ipcRenderer.invoke('import:choose'),
  importReimport: () => ipcRenderer.invoke('import:reimport'),
  importLast: () => ipcRenderer.invoke('import:last'),
  stop: id => ipcRenderer.invoke('agent:stop', id),
  onOutput: cb => ipcRenderer.on('agent:output', (_e, p) => cb(p)),
  onDone: cb => ipcRenderer.on('agent:done', (_e, p) => cb(p)),
});

import { contextBridge, ipcRenderer } from 'electron';

contextBridge.exposeInMainWorld('starqueryDesktop', {
  isElectron: true,
  agent: {
    providers: () => ipcRenderer.invoke('starquery:agent:providers'),
    modelOptions: (id) => ipcRenderer.invoke('starquery:agent:model-options', id),
    connect: (provider, choosePath) => ipcRenderer.invoke('starquery:agent:connect', provider, choosePath),
    send: (turn) => ipcRenderer.invoke('starquery:agent:send', turn),
    stop: (id) => ipcRenderer.invoke('starquery:agent:stop', id),
    answer: (id, callId, result) => ipcRenderer.invoke('starquery:agent:answer', id, callId, result),
    forget: (chatId) => ipcRenderer.invoke('starquery:agent:forget', chatId),
    reset: () => ipcRenderer.invoke('starquery:agent:reset'),
    subscribe(handler) {
      const receive = (_event, data) => handler(data);
      ipcRenderer.on('starquery:agent:event', receive);
      return () => ipcRenderer.off('starquery:agent:event', receive);
    },
  },
  getConfig: () => ipcRenderer.invoke('starquery:desktop-config:get'),
  setConfig: (config) => ipcRenderer.invoke('starquery:desktop-config:set', config),
  getLocalServerUrl: () => ipcRenderer.invoke('starquery:local-server:url'),
  pickSqliteFile: () => ipcRenderer.invoke('starquery:sqlite-file:pick'),
});

import { contextBridge, ipcRenderer } from 'electron';

let setupRequest = 0;

contextBridge.exposeInMainWorld('starqueryDesktop', {
  isElectron: true,
  onLink(handler) {
    const receive = (_event, uri) => handler(uri);
    ipcRenderer.on('starquery:link', receive);
    ipcRenderer.send('starquery:links:ready');
    return () => ipcRenderer.off('starquery:link', receive);
  },
  updates: {
    get: () => ipcRenderer.invoke('starquery:updates:get'),
    check: () => ipcRenderer.invoke('starquery:updates:check'),
    configure: (prefs) => ipcRenderer.invoke('starquery:updates:configure', prefs),
    download: () => ipcRenderer.invoke('starquery:updates:download'),
    restart: () => ipcRenderer.invoke('starquery:updates:restart'),
    notes: () => ipcRenderer.invoke('starquery:updates:notes'),
    subscribe(handler) {
      const receive = (_event, state) => handler(state);
      ipcRenderer.on('starquery:updates:state', receive);
      return () => ipcRenderer.off('starquery:updates:state', receive);
    },
  },
  agent: {
    providers: () => ipcRenderer.invoke('starquery:agent:providers'),
    async setup(provider, action, preview) {
      const request = ++setupRequest;
      const channel = 'starquery:agent:install-output';
      const receive = (_event, id, text) => {
        if (id === request) preview(text);
      };
      if (action === 'install' && typeof preview === 'function') ipcRenderer.on(channel, receive);
      try {
        return await ipcRenderer.invoke('starquery:agent:setup', provider, action, request);
      } finally {
        ipcRenderer.off(channel, receive);
      }
    },
    cancelSetup: () => ipcRenderer.invoke('starquery:agent:cancel-setup'),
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

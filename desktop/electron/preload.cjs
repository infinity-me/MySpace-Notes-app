const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('myspaceDesktop', {
  platform: process.platform,
  readSqliteBytes: () => ipcRenderer.invoke('db:read'),
  writeSqliteBytes: (bytes) => ipcRenderer.invoke('db:write', bytes),
  saveAttachmentFile: (fileName, bytes) => ipcRenderer.invoke('attachments:save', fileName, bytes),
  saveAudioFile: (fileName, bytes) => ipcRenderer.invoke('audio:save', fileName, bytes),
  secureGet: (key) => ipcRenderer.invoke('secure:get', key),
  secureSet: (key, val) => ipcRenderer.invoke('secure:set', key, val),
  getSyncIdentity: () => ipcRenderer.invoke('sync:getIdentity'),
  verifyWindowsHello: (prompt) => ipcRenderer.invoke('auth:windowsHello', prompt),
  listenVoiceOnce: (locale) => ipcRenderer.invoke('speech:listenOnce', locale),
  notify: (title, body) => ipcRenderer.invoke('desktop:notify', title, body),
  toggleFullscreen: () => ipcRenderer.invoke('window:toggleFullscreen'),
  openQuickCapture: () => ipcRenderer.invoke('window:quickCapture'),
  submitQuickCapture: (payload) => ipcRenderer.invoke('quickCapture:submit', payload),
  onQuickCaptureNote: (cb) => {
    const handler = (_e, data) => cb(data);
    ipcRenderer.on('quickCapture:created', handler);
    return () => ipcRenderer.removeListener('quickCapture:created', handler);
  },
  googleOAuthStart: (clientId) => ipcRenderer.invoke('oauth:googleStart', clientId),
  getLanSyncInfo: () => ipcRenderer.invoke('syncServer:info'),
  startPairingSession: (sessionJson) => ipcRenderer.invoke('syncServer:setPairing', sessionJson),
  setPeerTrust: (payload) => ipcRenderer.invoke('syncServer:setPeerTrust', payload),
  onIncomingSyncOps: (cb) => {
    const handler = (_e, ops) => cb(ops);
    ipcRenderer.on('syncServer:incomingOps', handler);
    return () => ipcRenderer.removeListener('syncServer:incomingOps', handler);
  },
  onApplyIncomingRpc: (cb) => {
    const handler = (_e, payload) => cb(payload);
    ipcRenderer.on('syncServer:applyIncomingRpc', handler);
    return () => ipcRenderer.removeListener('syncServer:applyIncomingRpc', handler);
  },
  onFetchOutgoingRpc: (cb) => {
    const handler = (_e, payload) => cb(payload);
    ipcRenderer.on('syncServer:fetchOutgoingRpc', handler);
    return () => ipcRenderer.removeListener('syncServer:fetchOutgoingRpc', handler);
  },
  replySyncRpc: (payload) => ipcRenderer.send('syncServer:rpcReply', payload),
  onPrepareQuitFlush: (cb) => {
    const handler = () => cb();
    ipcRenderer.on('app:beforeQuitFlush', handler);
    return () => ipcRenderer.removeListener('app:beforeQuitFlush', handler);
  },
  ackQuitFlush: () => ipcRenderer.send('app:quitFlushAck'),
  onPairingCompleted: (cb) => {
    const handler = (_e, peerCard) => cb(peerCard);
    ipcRenderer.on('syncServer:paired', handler);
    return () => ipcRenderer.removeListener('syncServer:paired', handler);
  },
  registerSyncResponseOps: (opsProvider) => ipcRenderer.send('syncServer:cacheOps', opsProvider),
  discoverLanPeers: () => ipcRenderer.invoke('syncServer:discoverPeers'),
  pairWithLanPeer: (params) => ipcRenderer.invoke('syncServer:pairPeer', params),
  exchangeSyncWithPeer: (params) => ipcRenderer.invoke('syncServer:exchangeOps', params),
  exportFileDialog: (defaultName, bytes) => ipcRenderer.invoke('file:exportSave', defaultName, bytes),
  openExternalUrl: (url) => ipcRenderer.invoke('shell:openExternal', url),
});

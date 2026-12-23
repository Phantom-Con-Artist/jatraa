const { contextBridge, ipcRenderer, webUtils } = require('electron');

// The port is the window's direct line to the engine.
ipcRenderer.on('port', (event) => window.postMessage('jatraa-port', '*', event.ports));

contextBridge.exposeInMainWorld('desktop', {
  platform: process.platform,
  chooseFile: () => ipcRenderer.invoke('choose-file'),
  chooseMedia: () => ipcRenderer.invoke('choose-media'),
  chooseFolder: (title) => ipcRenderer.invoke('choose-folder', title),
  chooseTarget: (name) => ipcRenderer.invoke('choose-target', name),
  showFile: (path) => ipcRenderer.send('show-file', path),
  /** minimize, maximize (and back) or close */
  window: (action) => ipcRenderer.send('window', action),
  onLarge: (handler) => ipcRenderer.on('large', (_event, large) => handler(large)),
  copy: (text) => ipcRenderer.invoke('copy', text),
  agentSetup: () => ipcRenderer.invoke('agent-setup'),
  samplePage: () => ipcRenderer.invoke('sample-page'),
  pathOf: (file) => webUtils.getPathForFile(file),
  onCommand: (handler) => ipcRenderer.on('command', (_event, name) => handler(name)),
});

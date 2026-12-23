const { contextBridge, ipcRenderer, webUtils } = require('electron');

// The port is the window's direct line to the engine.
ipcRenderer.on('port', (event) => window.postMessage('jatraa-port', '*', event.ports));

contextBridge.exposeInMainWorld('desktop', {
  chooseFile: () => ipcRenderer.invoke('choose-file'),
  copy: (text) => ipcRenderer.invoke('copy', text),
  agentSetup: () => ipcRenderer.invoke('agent-setup'),
  samplePage: () => ipcRenderer.invoke('sample-page'),
  pathOf: (file) => webUtils.getPathForFile(file),
  onCommand: (handler) => ipcRenderer.on('command', (_event, name) => handler(name)),
});

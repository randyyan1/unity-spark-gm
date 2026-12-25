'use strict';

const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('desktopAPI', {
  isDesktop: true,
  platform: process.platform,
  versions: {
    electron: process.versions.electron,
    chrome: process.versions.chrome
  },
  readStudyForgeSignals: () => ipcRenderer.sendSync('bm-read-sf-signals'),
  writeBmSignals: (payload) => ipcRenderer.sendSync('bm-write-signals', payload),
  bmSignalExportPath: () => ipcRenderer.sendSync('bm-signal-export-path')
});

'use strict';

const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('desktopAPI', {
  isDesktop: true,
  platform: process.platform,
  versions: {
    electron: process.versions.electron,
    chrome: process.versions.chrome
  },
  quit: () => ipcRenderer.send('bm-quit'),
  // Null when this copy of the game was made without the Unity match.
  unityMatchUrl: ipcRenderer.sendSync('bm-unity-match-url'),
  // Whether that match has a part with this name, as builds are made less often than the game.
  unityMatchKnows: (part) => ipcRenderer.sendSync('bm-unity-match-knows', part),
  readStudyForgeSignals: () => ipcRenderer.sendSync('bm-read-sf-signals'),
  writeBmSignals: (payload) => ipcRenderer.sendSync('bm-write-signals', payload)
});

// Windows draws flag emoji as two letters, so the game brings its own flags there.
if (process.platform === 'win32') {
  window.addEventListener('DOMContentLoaded', () => {
    const link = document.createElement('link');
    link.rel = 'stylesheet';
    link.href = 'styles/windows-flags.css';
    document.head.append(link);
  });
}

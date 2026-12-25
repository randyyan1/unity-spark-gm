'use strict';

const path = require('path');
const fs = require('fs');
const { app, BrowserWindow, Menu, shell, ipcMain } = require('electron');

const isSmokeTest = process.env.SMOKE_TEST === '1';
const isMac = process.platform === 'darwin';

let mainWindow = null;

function bmExportDir() {
  return path.join(app.getPath('userData'), 'exports');
}

function bmExportPath() {
  return path.join(bmExportDir(), 'bm-signals.json');
}

function readOptionalStudyForgeSignals() {
  // A file placed in imports/ wins. Otherwise use the newest export from the Study Forge desktop
  // app, whose data folder is named after the package in development and the product when installed.
  // The bundled defaults are loaded by the page itself, so they are not reported as an import.
  const exportsFrom = name => path.join(app.getPath('appData'), name, 'exports', 'study-forge-signals.json');
  const modified = file => {
    try {
      return fs.statSync(file).mtimeMs;
    } catch (err) {
      return 0;
    }
  };
  const live = ['StudyForge', 'studyforge-desktop'].map(exportsFrom).sort((a, b) => modified(b) - modified(a));
  for (const file of [path.join(app.getPath('userData'), 'imports', 'study-forge-signals.json'), ...live]) {
    try {
      if (fs.existsSync(file)) {
        return JSON.parse(fs.readFileSync(file, 'utf8'));
      }
    } catch (err) {
      /* optional import: ignore unreadable files */
    }
  }
  return null;
}

function registerBridgeIpc() {
  ipcMain.on('bm-read-sf-signals', (event) => {
    event.returnValue = readOptionalStudyForgeSignals();
  });
  ipcMain.on('bm-write-signals', (event, payload) => {
    try {
      fs.mkdirSync(bmExportDir(), { recursive: true });
      fs.writeFileSync(bmExportPath(), JSON.stringify(payload, null, 2));
      event.returnValue = { ok: true, path: bmExportPath() };
    } catch (err) {
      event.returnValue = { ok: false, error: String(err) };
    }
  });
  ipcMain.on('bm-signal-export-path', (event) => {
    event.returnValue = bmExportPath();
  });
}

function buildAppMenu() {
  if (!isMac) {
    Menu.setApplicationMenu(null);
    return;
  }

  const template = [
    {
      label: app.name,
      submenu: [
        { role: 'about' },
        { type: 'separator' },
        { role: 'hide' },
        { role: 'hideOthers' },
        { role: 'unhide' },
        { type: 'separator' },
        { role: 'quit' }
      ]
    },
    {
      label: 'Edit',
      submenu: [
        { role: 'undo' },
        { role: 'redo' },
        { type: 'separator' },
        { role: 'cut' },
        { role: 'copy' },
        { role: 'paste' },
        { role: 'selectAll' }
      ]
    },
    {
      label: 'View',
      submenu: [
        { role: 'reload' },
        { role: 'forceReload' },
        { role: 'toggleDevTools' },
        { type: 'separator' },
        { role: 'resetZoom' },
        { role: 'zoomIn' },
        { role: 'zoomOut' },
        { type: 'separator' },
        { role: 'togglefullscreen' }
      ]
    },
    {
      label: 'Window',
      submenu: [
        { role: 'minimize' },
        { role: 'zoom' },
        { type: 'separator' },
        { role: 'front' }
      ]
    }
  ];

  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

function createWindow() {
  const iconPath = path.join(__dirname, '..', 'build', 'icon.png');

  const win = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 1024,
    minHeight: 680,
    title: 'Unity Spark GM — Hoops Front Office',
    backgroundColor: '#090d16',
    show: false,
    autoHideMenuBar: true,
    icon: iconPath,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  });

  mainWindow = win;

  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//.test(url)) {
      shell.openExternal(url);
    }
    return { action: 'deny' };
  });

  win.webContents.on('will-navigate', (event, url) => {
    if (!url.startsWith('file://')) {
      event.preventDefault();
    }
  });

  const smokeErrors = [];
  if (isSmokeTest) {
    win.webContents.on('console-message', (event, level, message) => {
      const lvl =
        typeof event === 'object' && event !== null && typeof event.level === 'string'
          ? (event.level === 'error' ? 3 : 0)
          : level;
      const msg =
        typeof event === 'object' && event !== null && typeof event.message === 'string'
          ? event.message
          : message;
      if (lvl >= 3) {
        smokeErrors.push(msg);
      }
    });

    win.webContents.on('render-process-gone', (_event, details) => {
      smokeErrors.push(`render-process-gone: ${details.reason}`);
    });

    win.webContents.on('did-finish-load', () => {
      setTimeout(async () => {
        try {
          const result = await win.webContents.executeJavaScript(`
            (function () {
              var main = document.getElementById('main-content');
              var bodyBg = getComputedStyle(document.body).backgroundColor;
              var desktopApi = !!(window.desktopAPI && window.desktopAPI.isDesktop);
              var titleRendered = !!(main && main.innerText.includes('Front Office'));
              var navCount = document.querySelectorAll('#nav-container button').length;
              var dayBefore = window.GM && GM.core ? GM.core.getState().dayOfYear : null;
              var neuralTagged = window.GM && GM.core ? GM.core.getState().players.filter(function (p) { return p.neuralTag && p.neuralTag !== 'fallback'; }).length : 0;
              var interview = window.GM && GM.neural ? GM.neural.interviewChoices().length : 0;
              var fan = window.GM && GM.neural ? GM.neural.composeSocial('fan', { star: GM.core.getState().players[0] }) : '';
              var bridge = window.GM && GM.bridge ? GM.bridge.status() : null;
              if (window.GM && GM.actions) {
                GM.actions.setNav('inbox');
                GM.actions.setNav('calendar');
                GM.actions.setNav('tactics');
                GM.actions.openPressConference();
                GM.actions.closeModal();
                GM.actions.advanceDay();
              }
              var dayAfterAdvance = window.GM && GM.core ? GM.core.getState().dayOfYear : null;
              var exportPayload = window.GM && GM.bridge ? GM.bridge.exportSignals() : null;
              if (window.GM && GM.actions) {
                GM.actions.resetCareerConfirm();
              }
              return {
                desktopApi: desktopApi,
                titleRendered: titleRendered,
                navCount: navCount,
                tailwindLoaded: bodyBg,
                dayBefore: dayBefore,
                dayAfterAdvance: dayAfterAdvance,
                neuralTagged: neuralTagged,
                interview: interview,
                fan: fan,
                bridge: bridge,
                exportAvg: exportPayload && exportPayload.roster
              };
            })();
          `);

          const payload = { ...result, errors: smokeErrors };
          const passed =
            payload.desktopApi === true &&
            payload.titleRendered === true &&
            payload.navCount === 12 &&
            payload.dayAfterAdvance === 2 &&
            payload.neuralTagged > 0 &&
            payload.interview >= 2 &&
            !!payload.fan &&
            payload.bridge && payload.bridge.present === true &&
            payload.errors.length === 0;

          console.log(`SMOKE_RESULT:${JSON.stringify(payload)}`);
          app.exit(passed ? 0 : 1);
        } catch (err) {
          console.log(`SMOKE_RESULT:${JSON.stringify({ errors: [...smokeErrors, String(err)] })}`);
          app.exit(1);
        }
      }, 300);
    });
  }

  win.once('ready-to-show', () => {
    if (!isSmokeTest) {
      win.show();
    }
  });

  win.on('closed', () => {
    mainWindow = null;
  });

  win.loadFile(path.join(__dirname, '..', 'index.html'));
}

const gotLock = isSmokeTest ? true : app.requestSingleInstanceLock();

if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });

  app.whenReady().then(() => {
    registerBridgeIpc();
    buildAppMenu();
    createWindow();

    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) {
        createWindow();
      }
    });
  });

  app.on('window-all-closed', () => {
    if (!isMac) {
      app.quit();
    }
  });
}

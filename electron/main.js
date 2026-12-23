'use strict';

const path = require('path');
const { app, BrowserWindow, Menu, shell } = require('electron');

const isSmokeTest = process.env.SMOKE_TEST === '1';
const isMac = process.platform === 'darwin';

let mainWindow = null;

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
              if (window.GM && GM.actions) {
                GM.actions.advanceDay();
              }
              var dayAfterAdvance = window.GM && GM.core ? GM.core.getState().dayOfYear : null;
              if (window.GM && GM.actions) {
                GM.actions.resetCareerConfirm();
              }
              return {
                desktopApi: desktopApi,
                titleRendered: titleRendered,
                navCount: navCount,
                tailwindLoaded: bodyBg,
                dayBefore: dayBefore,
                dayAfterAdvance: dayAfterAdvance
              };
            })();
          `);

          const payload = { ...result, errors: smokeErrors };
          const passed =
            payload.desktopApi === true &&
            payload.titleRendered === true &&
            payload.navCount === 10 &&
            payload.dayAfterAdvance === 2 &&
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

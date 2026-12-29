'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const { app, BrowserWindow, Menu, screen, shell, ipcMain } = require('electron');
const { readSignalFile, writeSignalFile } = require('./signalFiles');
const unityMatch = require('./unityMatch');

const isSmokeTest = process.env.SMOKE_TEST === '1';
const isMac = process.platform === 'darwin';
const GAME_NAME = 'Basketball Manager';

// The save folder is named after "name" in package.json, from before the game was called Basketball
// Manager. Careers and the Study Forge file live there, so the folder stays when the name changes.
const saveFolder = app.getPath('userData');
app.setName(GAME_NAME);
app.setPath('userData', saveFolder);

// The self-check starts a new career and resets it, so it must never see the player's save.
if (isSmokeTest) app.setPath('userData', fs.mkdtempSync(path.join(os.tmpdir(), 'unity-spark-gm-check-')));

let mainWindow = null;

// Study Forge reads this file. The game never writes anywhere else on its behalf.
function bmExportPath() {
  return path.join(app.getPath('userData'), 'exports', 'bm-signals.json');
}

function studyForgeExportPath() {
  return path.join(app.getPath('appData'), 'StudyForge', 'exports', 'study-forge-signals.json');
}

function registerBridgeIpc() {
  ipcMain.on('bm-quit', () => app.quit());
  ipcMain.on('bm-unity-match-url', (event) => {
    // The smoke test plays a whole game in one go, which only the built-in engine can do.
    event.returnValue = isSmokeTest ? null : unityMatch.url();
  });
  ipcMain.on('bm-unity-match-knows', (event, part) => {
    event.returnValue = !isSmokeTest && unityMatch.knows(String(part));
  });
  ipcMain.on('bm-read-sf-signals', (event) => {
    event.returnValue = readSignalFile(studyForgeExportPath());
  });
  ipcMain.on('bm-write-signals', (event, payload) => {
    if (isSmokeTest) {
      event.returnValue = { ok: true, path: '' };
      return;
    }
    try {
      writeSignalFile(bmExportPath(), payload);
      event.returnValue = { ok: true, path: bmExportPath() };
    } catch (err) {
      event.returnValue = { ok: false, error: String(err) };
    }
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

/** The Mac menu brings these shortcuts. Windows and Linux have no menu bar, so the window handles them. */
function addWindowShortcuts(win) {
  win.webContents.on('before-input-event', (event, input) => {
    if (input.type !== 'keyDown') return;
    const contents = win.webContents;
    if (input.key === 'F11') win.setFullScreen(!win.isFullScreen());
    else if (!input.control || input.alt) return;
    else if (input.key === '=' || input.key === '+') contents.setZoomLevel(Math.min(contents.getZoomLevel() + 0.5, 3));
    else if (input.key === '-') contents.setZoomLevel(Math.max(contents.getZoomLevel() - 0.5, -3));
    else if (input.key === '0') contents.setZoomLevel(0);
    else return;
    event.preventDefault();
  });
}

function createWindow() {
  const iconPath = path.join(__dirname, '..', 'build', 'icon.png');
  // Windows laptops often scale the screen to 125% or 150%, which leaves less room than the full size needs.
  const room = screen.getPrimaryDisplay().workAreaSize;

  const win = new BrowserWindow({
    width: Math.min(1440, room.width),
    height: Math.min(900, room.height),
    minWidth: Math.min(1024, room.width),
    minHeight: Math.min(680, room.height),
    title: GAME_NAME,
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
  if (!isMac) addWindowShortcuts(win);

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
              var title = main && main.querySelector('.page-head h2');
              var titleRendered = !!title && title.textContent === 'Home';
              var navCount = document.querySelectorAll('#nav-container button.nav-item').length;
              var navExpected = window.GM && GM.data ? GM.data.NAV_GROUPS.length : null;
              var dayBefore = window.GM && GM.core ? GM.core.getState().dayOfYear : null;
              var neuralTagged = window.GM && GM.core ? GM.core.getState().players.filter(function (p) { return p.neuralTag && p.neuralTag !== 'fallback'; }).length : 0;
              var interview = window.GM && GM.interviews ? GM.interviews.startConference('general').questions.length : 0;
              var fan = window.GM && GM.neural ? GM.neural.composeSocial(GM.core.getState()).body : '';
              var bridge = window.GM && GM.bridge ? GM.bridge.status() : null;
              if (window.GM && GM.actions) {
                GM.actions.setNav('inbox');
                GM.actions.setNav('calendar');
                GM.actions.setNav('tactics');
                GM.actions.openPressConference();
                GM.actions.closePressRoom();
                GM.actions.closeModal();
                GM.actions.advanceDay.now();
              }
              var dayAfterAdvance = window.GM && GM.core ? GM.core.getState().dayOfYear : null;
              var exportPayload = window.GM && GM.bridge ? GM.bridge.exportSignals() : null;
              var match = null;
              if (window.GM && GM.ui.matchView) {
                var playedBefore = GM.core.getState().gamesPlayed;
                GM.actions.openMatch(true);
                var court = GM.ui.matchView.session.court.kind;
                GM.ui.matchView.run('tip');
                GM.ui.broadcast.skip();
                for (var i = 0; i < 40; i++) GM.ui.matchView.step(0.05);
                var onCourt = GM.ui.matchView.session.playback.frame().players.length;
                GM.ui.matchView.run('skip:end');
                GM.ui.matchView.run('finish');
                match = { court: court, onCourt: onCourt, played: GM.core.getState().gamesPlayed - playedBefore };
              }
              if (window.GM && GM.actions) {
                GM.actions.resetCareer();
              }
              return {
                desktopApi: desktopApi,
                titleRendered: titleRendered,
                navCount: navCount,
                navExpected: navExpected,
                tailwindLoaded: bodyBg,
                dayBefore: dayBefore,
                dayAfterAdvance: dayAfterAdvance,
                neuralTagged: neuralTagged,
                interview: interview,
                fan: fan,
                bridge: bridge,
                match: match,
                exportSchema: exportPayload && exportPayload.schema
              };
            })();
          `);

          const payload = { ...result, errors: smokeErrors };
          const passed =
            payload.desktopApi === true &&
            payload.titleRendered === true &&
            payload.navCount > 0 &&
            payload.navCount === payload.navExpected &&
            payload.dayAfterAdvance === 2 &&
            payload.neuralTagged > 0 &&
            payload.interview >= 2 &&
            !!payload.fan &&
            payload.bridge && payload.bridge.present === true &&
            payload.match && payload.match.onCourt >= 10 && payload.match.played === 1 &&
            payload.exportSchema === 'bm-signals/2' &&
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

  // The smoke test skips the load-up screen and the main menu.
  win.loadFile(path.join(__dirname, '..', 'index.html'), isSmokeTest ? { hash: 'play' } : {});
}

unityMatch.registerScheme();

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
    unityMatch.serve();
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

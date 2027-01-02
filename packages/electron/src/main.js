import { app, BrowserWindow, dialog, ipcMain, nativeImage } from 'electron';
import path from 'node:path';
import fs from 'node:fs';
import { randomBytes } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { attachAgent } from './agent/desktop.mts';
import { desktopUpdates } from './desktop-updates.mts';
import started from 'electron-squirrel-startup';
import { startBackendServer } from '../../backend/src/server.ts';

// Handle creating/removing shortcuts on Windows when installing/uninstalling.
if (started) {
  app.quit();
}

const appDataPath = app.getPath('appData');
const stableUserDataPath = path.join(appDataPath, 'StarQuery');
const legacyUserDataPaths = [
  path.join(appDataPath, 'star-query'),
  path.join(appDataPath, 'Electron'),
];

if (!fs.existsSync(stableUserDataPath)) {
  const legacyPath = legacyUserDataPaths.find((candidate) => fs.existsSync(candidate));
  if (legacyPath) {
    fs.mkdirSync(stableUserDataPath, { recursive: true });
    fs.cpSync(legacyPath, stableUserDataPath, { recursive: true, force: false, errorOnExist: false });
  }
}

app.setName('StarQuery');
app.setPath('userData', stableUserDataPath);

const getDesktopConfigPath = () => path.join(app.getPath('userData'), 'starquery-desktop.json');
const getLocalMetaStorePath = () => path.join(app.getPath('userData'), 'backend', 'starquery-meta.sqlite');

let localBackend = null;
const desktopToken = randomBytes(32).toString('hex');
let resetAgent;
let attachUpdates;
let isQuitting = false;
let pendingLink;
let linkWindow;
function deliverLink(uri) {
  if (typeof uri !== 'string' || uri.length > 8192 || !uri.startsWith('starquery://open/')) return;
  if (!linkWindow || linkWindow.isDestroyed()) {
    pendingLink = uri;
    return;
  }
  pendingLink = undefined;
  if (linkWindow.isMinimized()) linkWindow.restore();
  linkWindow.show();
  linkWindow.focus();
  linkWindow.webContents.send('starquery:link', uri);
}
const primary = !app.isPackaged || app.requestSingleInstanceLock();
if (!primary) app.quit();
app.on('open-url', (event, url) => { event.preventDefault(); deliverLink(url); });
app.on('second-instance', (_event, argv) => {
  deliverLink(argv.find(arg => arg.startsWith('starquery://open/')));
  linkWindow?.focus();
});
deliverLink(process.argv.find(arg => arg.startsWith('starquery://open/')));

const readDesktopConfig = () => {
  const filePath = getDesktopConfigPath();

  if (!fs.existsSync(filePath)) {
    return {};
  }

  try {
    return JSON.parse(fs.readFileSync(filePath, 'utf-8'));
  } catch {
    return {};
  }
};

const writeDesktopConfig = (config) => {
  const filePath = getDesktopConfigPath();
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, JSON.stringify(config, null, 2));
};

const getMacAppIconPath = () => path.join(__dirname, '../images/icon.icns');
const getWindowIconPath = () =>
  process.platform === 'darwin'
    ? getMacAppIconPath()
    : path.join(__dirname, '../images/128x128.png');

const hasRunningLocalBackend = () => Boolean(localBackend?.server?.listening);

const startLocalBackend = async () => {
  if (isQuitting) return null;
  if (hasRunningLocalBackend()) {
    return localBackend;
  }

  if (localBackend) {
    try {
      await localBackend.close();
    } catch (error) {
      console.error('Failed to clean up stale local StarQuery backend', error);
    } finally {
      localBackend = null;
    }
  }

  localBackend = await startBackendServer({
    host: '127.0.0.1',
    port: 0,
    serverName: 'Local Computer',
    desktopToken,
    mode: 'local',
    corsAllowedOrigins: [MAIN_WINDOW_VITE_DEV_SERVER_URL || 'file://'],
    metaStore: {
      driver: 'sqlite',
      sqlitePath: getLocalMetaStorePath(),
    },
  });

  return localBackend;
};

const createWindow = async () => {
  // Create the browser window.
  const mainWindow = new BrowserWindow({
    icon: getWindowIconPath(),
    autoHideMenuBar: true,
    width: 1280,
    height: 720,
    ...(process.platform === 'darwin' ?
        {
          vibrancy: 'sidebar',
        visualEffectState: 'active',
        transparent: true
      } : {}),

    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
    },
    titleBarStyle: process.platform === 'darwin' ? 'hiddenInset' : 'default'
  });

  const entry = path.join(__dirname, `../renderer/${MAIN_WINDOW_VITE_NAME}/index.html`);
  const trusted = (frame) => {
    if (!frame || mainWindow.isDestroyed() || frame !== mainWindow.webContents.mainFrame || !URL.canParse(frame.url)) return false;
    const url = new URL(frame.url);
    return MAIN_WINDOW_VITE_DEV_SERVER_URL
      ? url.origin === new URL(MAIN_WINDOW_VITE_DEV_SERVER_URL).origin
      : url.href.split('#')[0] === pathToFileURL(entry).href;
  };
  const linksReady = (event) => {
    if (!trusted(event.senderFrame)) return;
    linkWindow = mainWindow;
    deliverLink(pendingLink);
  };
  ipcMain.on('starquery:links:ready', linksReady);
  mainWindow.webContents.on('did-start-loading', () => { linkWindow = undefined; });
  mainWindow.on('closed', () => {
    ipcMain.off('starquery:links:ready', linksReady);
    linkWindow = undefined;
  });
  resetAgent = attachAgent(mainWindow, trusted);
  attachUpdates(mainWindow, trusted, stopServices);
  // Only the app's own renderer can reach the unauthenticated local workspace.
  mainWindow.webContents.session.webRequest.onBeforeSendHeaders((details, callback) => {
    const headers = details.requestHeaders;
    for (const key of Object.keys(headers)) {
      if (key.toLowerCase() === 'x-starquery-desktop') delete headers[key];
    }
    if (localBackend && details.url.startsWith(localBackend.url + '/api/') && trusted(details.frame)) {
      headers['X-StarQuery-Desktop'] = desktopToken;
    }
    callback({ requestHeaders: headers });
  });

  mainWindow.webContents.on("did-finish-load", () => {
    const electronClasses = ['electron'];
    if (process.platform === 'darwin') {
      electronClasses.push('electron-mac');
    }

    mainWindow.webContents.executeJavaScript(`
      document.documentElement.classList.add(${electronClasses.map((value) => JSON.stringify(value)).join(', ')});
    `);
  });

  // and load the index.html of the app.
  if (MAIN_WINDOW_VITE_DEV_SERVER_URL) {
    await mainWindow.loadURL(MAIN_WINDOW_VITE_DEV_SERVER_URL);
  } else {
    await mainWindow.loadFile(entry);
  }

  // Open the DevTools.
  //mainWindow.webContents.openDevTools();
};

app.whenReady().then(async () => {
  if (started || !primary) return;
  if (app.isPackaged) app.setAsDefaultProtocolClient('starquery');
  attachUpdates = desktopUpdates(__STARQUERY_RELEASE__);
  if (process.platform === 'darwin') {
    app.dock.setIcon(nativeImage.createFromPath(getMacAppIconPath()));
  }

  try {
    await startLocalBackend();
  } catch (error) {
    console.error('Failed to start local StarQuery backend', error);
  }

  ipcMain.handle('starquery:desktop-config:get', () => readDesktopConfig());
  ipcMain.handle('starquery:desktop-config:set', (_event, config) => {
    writeDesktopConfig(config);
    return { ok: true };
  });
  ipcMain.handle('starquery:local-server:url', async () => {
    try {
      await startLocalBackend();
    } catch (error) {
      console.error('Failed to provide local backend URL', error);
      return null;
    }

    return localBackend?.url ?? null;
  });
  ipcMain.handle('starquery:sqlite-file:pick', async () => {
    const result = await dialog.showOpenDialog({
      properties: ['openFile'],
      filters: [
        { name: 'SQLite Databases', extensions: ['sqlite', 'sqlite3', 'db', 'db3'] },
        { name: 'All Files', extensions: ['*'] },
      ],
    });

    return result.canceled ? null : (result.filePaths[0] ?? null);
  });

  await createWindow();
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      void createWindow();
    }
  });
});

// quitAndInstall closes the renderer before before-quit. Drain the local
// backend and agent first for both a requested restart and a regular quit.
async function stopServices() {
  isQuitting = true;
  resetAgent?.();
  try {
    await localBackend?.close();
  } catch (error) {
    isQuitting = false;
    throw error;
  } finally {
    localBackend = null;
  }
}

app.on('before-quit', (event) => {
  if (isQuitting) return;
  event.preventDefault();

  stopServices()
    .catch((error) => {
      console.error('Failed to stop local StarQuery backend', error);
    })
    .finally(() => {
      isQuitting = true;
      app.quit();
    });
});

app.on('window-all-closed', () => {
  if (!isQuitting && process.platform !== 'darwin') {
    app.quit();
  }
});

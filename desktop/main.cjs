/* Operation Nightfall desktop wrapper (Electron).
   Offline only: serves the built game from the local dist folder on 127.0.0.1
   and opens it in a full-screen window with mouse and keyboard controls. */
const { app, BrowserWindow, shell } = require('electron');
const path = require('path');
const { startStaticServer } = require('./server.cjs');

let win = null;
let staticServer = null;
let baseUrl = '';

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (!win) return;
    if (win.isMinimized()) win.restore();
    win.show();
    win.focus();
  });
}

async function createWindow() {
  const distDir = path.join(__dirname, 'dist');
  const started = await startStaticServer(distDir);
  staticServer = started.server;
  baseUrl = started.url;

  win = new BrowserWindow({
    width: 1280,
    height: 720,
    minWidth: 960,
    minHeight: 540,
    fullscreen: true,
    show: false,
    backgroundColor: '#07090d',
    title: 'Operation Nightfall',
    autoHideMenuBar: true,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      backgroundThrottling: false,
    },
  });
  win.setMenuBarVisibility(false);
  win.once('ready-to-show', () => {
    win.show();
    win.setFullScreen(true);
    win.focus();
  });

  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url) && !url.startsWith(baseUrl)) shell.openExternal(url);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (event, url) => {
    if (!url.startsWith(baseUrl)) event.preventDefault();
  });
  win.webContents.on('before-input-event', (event, input) => {
    if (input.type !== 'keyDown') return;
    const toggle = input.key === 'F11' || (input.alt && input.key === 'Enter');
    if (toggle) {
      win.setFullScreen(!win.isFullScreen());
      event.preventDefault();
    }
  });

  await win.loadURL(baseUrl);
}

app.whenReady().then(createWindow).catch((err) => {
  console.error('[Nightfall desktop] failed to start:', err);
  app.quit();
});

app.on('window-all-closed', () => {
  if (staticServer) { try { staticServer.close(); } catch { /* ignore */ } staticServer = null; }
  if (process.platform !== 'darwin') app.quit();
});
app.on('activate', () => {
  if (BrowserWindow.getAllWindows().length === 0) createWindow().catch((e) => console.error(e));
});

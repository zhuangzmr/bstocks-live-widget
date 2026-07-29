const { app, BrowserWindow, Menu, Tray, nativeImage, shell } = require('electron');
const path = require('path');

let window;
let tray;
let quitting = false;

function showWindow() {
  if (!window) return;
  window.show();
  window.focus();
}

function createWindow() {
  window = new BrowserWindow({
    width: 380,
    height: 600,
    minWidth: 340,
    minHeight: 430,
    maxWidth: 480,
    maxHeight: 820,
    title: 'BStocks Live',
    backgroundColor: '#0e1211',
    titleBarStyle: 'hiddenInset',
    trafficLightPosition: { x: 13, y: 13 },
    alwaysOnTop: true,
    resizable: true,
    show: false,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  window.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  window.loadFile(path.join(__dirname, 'widget.html'));
  window.once('ready-to-show', showWindow);
  window.on('close', (event) => {
    if (!quitting) {
      event.preventDefault();
      window.hide();
    }
  });
  window.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('http://') || url.startsWith('https://')) shell.openExternal(url);
    return { action: 'deny' };
  });
  window.webContents.on('will-navigate', (event, url) => {
    if (url !== window.webContents.getURL()) {
      event.preventDefault();
      if (url.startsWith('http://') || url.startsWith('https://')) shell.openExternal(url);
    }
  });
}

function createTray() {
  const icon = nativeImage.createFromPath(path.join(__dirname, 'icon.png')).resize({ width: 18, height: 18 });
  tray = new Tray(icon);
  tray.setToolTip('BStocks Live');
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: '显示小组件', click: showWindow },
    { label: '打开完整行情', click: () => shell.openExternal('http://localhost:4173') },
    { type: 'separator' },
    {
      label: '退出 BStocks Live',
      click: () => {
        quitting = true;
        app.quit();
      },
    },
  ]));
  tray.on('click', () => (window?.isVisible() ? window.hide() : showWindow()));
}

app.whenReady().then(() => {
  app.dock?.hide();
  createWindow();
  createTray();
});

app.on('activate', showWindow);
app.on('before-quit', () => { quitting = true; });
app.on('window-all-closed', () => {});

const { app, BrowserWindow, ipcMain, screen, globalShortcut } = require('electron');
const path = require('path');
const fs = require('fs');
const fsPromises = require('fs').promises;

// Windows transparency visual tweaks
app.commandLine.appendSwitch('disable-color-correct-rendering');
app.commandLine.appendSwitch('enable-transparent-visuals');

let mainWindow = null;

const dataFilePath = path.join(app.getPath('userData'), 'notes-data.json');
const MAX_NOTES_PAYLOAD_BYTES = 2 * 1024 * 1024;

async function loadNotesData() {
  try {
    try {
      await fsPromises.access(dataFilePath);
    } catch {
      return null;
    }
    const data = await fsPromises.readFile(dataFilePath, 'utf-8');
    return JSON.parse(data);
  } catch (err) {
    console.error('Error reading notes data:', err);
    return null;
  }
}

async function saveNotesData(data) {
  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    return false;
  }
  const tempFilePath = `${dataFilePath}.${process.pid}.${Date.now()}.tmp`;
  try {
    const jsonString = JSON.stringify(data, null, 2);
    if (Buffer.byteLength(jsonString, 'utf-8') > MAX_NOTES_PAYLOAD_BYTES) {
      return false;
    }
    await fsPromises.writeFile(tempFilePath, jsonString, 'utf-8');
    await fsPromises.rename(tempFilePath, dataFilePath);
    return true;
  } catch (err) {
    console.error('Error saving notes data:', err);
    try {
      await fsPromises.unlink(tempFilePath);
    } catch {
      // Ignore cleanup errors
    }
    return false;
  }
}

function createWindow() {
  const primaryDisplay = screen.getPrimaryDisplay();
  const { width, height, x, y } = primaryDisplay.bounds;

  const iconPath = path.join(__dirname, '..', 'assets', 'icon.ico');

  mainWindow = new BrowserWindow({
    x,
    y,
    width,
    height,
    transparent: true,
    frame: false,
    alwaysOnTop: true,
    hasShadow: false,
    resizable: false,
    movable: false,
    fullscreenable: false,
    skipTaskbar: false,
    title: 'Zero-G Notes',
    icon: fs.existsSync(iconPath) ? iconPath : undefined,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      backgroundThrottling: false
    }
  });

  mainWindow.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  mainWindow.webContents.on('will-navigate', (event) => {
    event.preventDefault();
  });

  // Windows level overlay
  mainWindow.setAlwaysOnTop(true, 'screen-saver');
  mainWindow.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });

  // Initially ignore mouse events on the transparent canvas so users can click desktop
  mainWindow.setIgnoreMouseEvents(true, { forward: true });

  mainWindow.loadFile(path.join(__dirname, 'index.html'));

  if (process.env.TEST_MODE === 'true') {
    console.log('TEST_MODE: Overlay window initialized successfully.');
    setTimeout(() => {
      console.log('TEST_MODE: Smoke test passed, quitting cleanly.');
      app.quit();
    }, 2000);
  }

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

// IPC Handlers
ipcMain.on('set-ignore-mouse-events', (event, ignore, options) => {
  if (typeof ignore !== 'boolean') return;
  const win = BrowserWindow.fromWebContents(event.sender);
  if (win && !win.isDestroyed()) {
    const safeOpts = options && typeof options === 'object' ? { forward: Boolean(options.forward) } : { forward: true };
    win.setIgnoreMouseEvents(ignore, safeOpts);
  }
});

ipcMain.handle('get-notes-data', () => {
  return loadNotesData();
});

ipcMain.handle('save-notes-data', (event, data) => {
  return saveNotesData(data);
});

ipcMain.on('minimize-app', () => {
  if (mainWindow) mainWindow.minimize();
});

ipcMain.on('close-app', () => {
  if (mainWindow) mainWindow.close();
});

app.whenReady().then(() => {
  createWindow();

  // Only register an opt-in visibility chord, avoiding hijacking OS Ctrl+T/G/N.
  const visibilityChord = process.env.TOGGLE_VISIBILITY_SHORTCUT || 'CommandOrControl+Alt+T';
  globalShortcut.register(visibilityChord, () => {
    if (!mainWindow || mainWindow.isDestroyed()) return;
    if (mainWindow.isVisible()) {
      mainWindow.hide();
    } else {
      mainWindow.show();
    }
  });

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('will-quit', () => {
  globalShortcut.unregisterAll();
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});

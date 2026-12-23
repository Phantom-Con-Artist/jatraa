import { readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { app, BrowserWindow, clipboard, dialog, ipcMain, Menu, MessageChannelMain, nativeTheme, Notification, screen, utilityProcess, type MenuItemConstructorOptions, type Rectangle, type UtilityProcess } from 'electron';

const at = (path: string) => fileURLToPath(new URL(path, import.meta.url));
const root = at('../..');
const PAGE_DEFAULTS = { width: 1280, height: 720, fps: 60 };

if (process.env.JATRAA_DATA) app.setPath('userData', process.env.JATRAA_DATA);
app.setName('Jatraa');

let window: BrowserWindow | null = null;
let engine: UtilityProcess | null = null;
let engineStart = 0;
let quitting = false;

/** A page given on the command line, if any. Relative paths are relative to where the command ran. */
const pageArgument = (argv: string[], cwd: string) => {
  // Electron may add switches of its own anywhere. In a checkout, the app's folder comes before the page.
  const page = argv.slice(1).filter((a) => !a.startsWith('-'))[app.isPackaged ? 0 : 1];
  return page && !/^[\w.-]+:/.test(page) && /\.html?$/i.test(page) ? resolve(cwd, page) : page;
};

const openPage = (address: string | undefined) => { if (address) engine?.postMessage({ open: { address, ...PAGE_DEFAULTS } }); };

function startEngine() {
  engineStart = Date.now();
  engine = utilityProcess.fork(at('./engine.ts'), [app.getPath('userData')], { serviceName: 'Jatraa engine', stdio: 'inherit' });
  engine.on('message', ({ notify }) => {
    if (!notify || window?.isFocused()) return;
    window?.flashFrame(true);
    const notice = new Notification(notify);
    notice.on('click', () => { window?.show(); window?.focus(); });
    notice.show();
  });
  engine.on('exit', (code) => {
    engine = null;
    if (quitting) { app.quit(); return; }
    console.error(`The engine stopped (${code}); starting it again`);
    // Notes and changes are saved as they are made, so only the film is lost. A page that keeps
    // bringing the engine down is not opened again.
    const lasted = Date.now() - engineStart > 20_000;
    startEngine();
    connect();
    if (lasted) engine!.postMessage({ resume: true });
  });
}

function connect() {
  if (!window || !engine) return;
  const { port1, port2 } = new MessageChannelMain();
  engine.postMessage({ window: true }, [port1]);
  window.webContents.postMessage('port', null, [port2]);
}

const boundsFile = () => join(app.getPath('userData'), 'window.json');

function savedBounds(): Partial<Rectangle> {
  try {
    const bounds = JSON.parse(readFileSync(boundsFile(), 'utf8')) as Rectangle;
    const { workArea } = screen.getDisplayMatching(bounds);
    const visible = bounds.x < workArea.x + workArea.width && bounds.y < workArea.y + workArea.height && bounds.x + bounds.width > workArea.x && bounds.y >= workArea.y;
    return visible ? bounds : { width: bounds.width, height: bounds.height };
  } catch {
    return {}; // first start
  }
}

function createWindow() {
  window = new BrowserWindow({
    width: 1440, height: 900, ...savedBounds(), minWidth: 980, minHeight: 620,
    title: 'Jatraa', icon: join(root, 'assets/icon.png'), show: false, autoHideMenuBar: true,
    backgroundColor: nativeTheme.shouldUseDarkColors ? '#17181a' : '#d9dbde',
    webPreferences: { preload: at('./preload.cjs'), sandbox: true, contextIsolation: true },
  });
  const { webContents } = window;
  webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  webContents.on('will-navigate', (event) => event.preventDefault()); // such as a file dropped outside the drop area
  webContents.on('did-finish-load', connect);
  window.once('ready-to-show', () => window?.show());
  window.on('focus', () => window?.flashFrame(false));
  window.on('close', () => { try { writeFileSync(boundsFile(), JSON.stringify(window!.getNormalBounds())); } catch { /* it opens at the default size next time */ } });
  window.on('closed', () => { window = null; });
  void window.loadFile(join(root, 'build/index.html'));
}

function createMenu() {
  const command = (label: string, name: string, accelerator?: string): MenuItemConstructorOptions => ({ label, accelerator, click: () => window?.webContents.send('command', name) });
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    { label: 'File', submenu: [command('Open address', 'address', 'CmdOrCtrl+L'), command('Open file…', 'open-file', 'CmdOrCtrl+O'), command('Load page again', 'reload', 'CmdOrCtrl+R'), { type: 'separator' }, { role: 'quit' }] },
    { role: 'editMenu' },
    { label: 'View', submenu: [{ role: 'resetZoom' }, { role: 'zoomIn' }, { role: 'zoomOut' }, { type: 'separator' }, { role: 'togglefullscreen' }, { role: 'toggleDevTools' }] },
    { label: 'Help', submenu: [command('Connect an agent', 'connect'), command('Keyboard shortcuts', 'shortcuts', 'F1')] },
  ]));
}

ipcMain.handle('choose-file', async () => {
  const { filePaths } = await dialog.showOpenDialog(window!, { title: 'Open a page', properties: ['openFile'], filters: [{ name: 'Web pages', extensions: ['html', 'htm', 'svg'] }, { name: 'All files', extensions: ['*'] }] });
  return filePaths[0] ?? null;
});
ipcMain.handle('copy', (_event, text: string) => clipboard.writeText(text));
ipcMain.handle('sample-page', () => join(root, 'samples/ticket.html'));
// An installed app carries its own Node; from a checkout, the one that ran npm is there.
ipcMain.handle('agent-setup', () => ({
  command: app.isPackaged ? process.execPath : 'node',
  args: [join(root, 'src/cli.ts'), 'mcp'],
  env: app.isPackaged ? { ELECTRON_RUN_AS_NODE: '1' } : {},
}));

if (!app.requestSingleInstanceLock()) {
  app.quit(); // the open window takes over, see second-instance
} else {
  app.on('second-instance', (_event, argv, cwd) => {
    openPage(pageArgument(argv, cwd));
    if (window?.isMinimized()) window.restore();
    window?.focus();
  });
  app.on('window-all-closed', () => app.quit());
  app.on('before-quit', (event) => {
    if (!engine) return;
    event.preventDefault(); // let the engine save first; its exit quits for good
    if (quitting) return;
    quitting = true;
    engine.postMessage({ quit: true });
    setTimeout(() => engine?.kill(), 4000);
  });
  // Awaiting this at the top level would never finish: Electron is not ready until this file has loaded.
  void app.whenReady().then(() => {
    createMenu();
    startEngine();
    createWindow();
    openPage(pageArgument(process.argv, process.cwd()));
  });
}

import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { app, BrowserWindow, clipboard, dialog, ipcMain, Menu, type MenuItemConstructorOptions, MessageChannelMain, nativeTheme, Notification, type Rectangle, screen, session, shell, utilityProcess, type UtilityProcess } from 'electron';

const at = (path: string) => fileURLToPath(new URL(path, import.meta.url));
const root = at('../..');
const PAGE_DEFAULTS = { width: 1280, height: 720, fps: 60 };

if (process.env.JATRAA_DATA) app.setPath('userData', process.env.JATRAA_DATA);
app.setName('Jatraa');
nativeTheme.themeSource = 'light'; // menus and scroll bars match the window

let window: BrowserWindow | null = null;
let engine: UtilityProcess | null = null;
let engineStart = 0;
let quitting = false;

/** The film that is open, by its folder. */
let film: string | null = null;

/** Opens what is given on the command line: a film by its folder or file, or a page. Paths are relative to where the command ran. */
function openGiven(argv: string[], cwd: string) {
  // Electron may add switches of its own anywhere. In a checkout, the app's folder comes before what is to be opened.
  const given = argv.slice(1).filter((a) => !a.startsWith('-'))[app.isPackaged ? 0 : 1];
  if (!given) return;
  const path = resolve(cwd, given);
  const folder = basename(path) === 'film.json' ? dirname(path) : path;
  if (existsSync(join(folder, 'film.json'))) engine?.postMessage({ film: folder });
  else engine?.postMessage({ open: { address: !/^[\w.-]+:/.test(given) && /\.html?$/i.test(given) ? path : given, ...PAGE_DEFAULTS } });
}

function startEngine() {
  engineStart = Date.now();
  engine = utilityProcess.fork(at('./engine.ts'), [app.getPath('userData')], { serviceName: 'Jatraa engine', stdio: 'inherit' });
  engine.on('message', ({ notify, shown }) => {
    if (shown !== undefined) film = shown;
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
    // Everything is saved as it is made. What keeps bringing the engine down is not opened again.
    const lasted = Date.now() - engineStart > 20_000;
    const last = film;
    startEngine();
    connect();
    if (lasted) engine!.postMessage(last ? { film: last } : { resume: true });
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
    // The window draws its own top bar. On a Mac the system's three buttons stay, inside that bar.
    ...(process.platform === 'darwin' ? { titleBarStyle: 'hiddenInset' as const, trafficLightPosition: { x: 14, y: 15 } } : { frame: false }),
    backgroundColor: '#fafafa',
    webPreferences: { preload: at('./preload.cjs'), sandbox: true, contextIsolation: true, defaultFontFamily: { monospace: 'Courier New' } }, // as in the browser that makes the files
  });
  const { webContents } = window;
  webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  webContents.on('will-navigate', (event) => event.preventDefault()); // such as a file dropped outside the drop area
  webContents.on('did-finish-load', connect);
  window.once('ready-to-show', () => window?.show());
  window.on('focus', () => window?.flashFrame(false));
  const tellSize = () => window?.webContents.send('large', window.isMaximized() || window.isFullScreen());
  window.on('maximize', tellSize).on('unmaximize', tellSize).on('enter-full-screen', tellSize).on('leave-full-screen', tellSize);
  webContents.on('did-finish-load', tellSize);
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
ipcMain.on('window', (_event, action: 'minimize' | 'maximize' | 'close') => {
  if (action === 'minimize') window?.minimize();
  else if (action === 'close') window?.close();
  else if (window?.isFullScreen()) window.setFullScreen(false);
  else if (window?.isMaximized()) window.unmaximize();
  else window?.maximize();
});
const MEDIA = [{ name: 'Pictures, video, sound, fonts and LUTs', extensions: ['png', 'jpg', 'jpeg', 'webp', 'avif', 'gif', 'svg', 'tif', 'tiff', 'exr', 'hdr', 'psd', 'heic', 'mp4', 'mov', 'webm', 'mkv', 'wav', 'mp3', 'flac', 'ogg', 'm4a', 'aac', 'ttf', 'otf', 'woff', 'woff2', 'cube', '3dl', 'clf', 'csp', 'spi3d', 'look', 'cdl', 'cc', 'ccc'] }, { name: 'All files', extensions: ['*'] }];
ipcMain.handle('choose-media', async () => (await dialog.showOpenDialog(window!, { title: 'Add files to the film', properties: ['openFile', 'multiSelections'], filters: MEDIA })).filePaths);
ipcMain.handle('choose-folder', async (_event, title: string) => (await dialog.showOpenDialog(window!, { title, properties: ['openDirectory'] })).filePaths[0] ?? null);
ipcMain.handle('choose-target', async (_event, name: string) => (await dialog.showSaveDialog(window!, { title: 'Export film', defaultPath: name })).filePath || null);
ipcMain.on('show-file', (_event, path: string) => shell.showItemInFolder(path));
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
    openGiven(argv, cwd);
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
  // Live pages in the film are drawn into its picture with this.
  app.commandLine.appendSwitch('enable-features', 'CanvasDrawElement');
  // Awaiting this at the top level would never finish: Electron is not ready until this file has loaded.
  void app.whenReady().then(() => {
    // A page of the film may be anybody's website. It gets nothing that a person would have to allow.
    session.defaultSession.setPermissionRequestHandler((_contents, _permission, answer, { isMainFrame }) => answer(isMainFrame));
    // Every page has an address of its own, which is never used again. What it left there goes at the next start.
    void session.defaultSession.clearStorageData({ storages: ['serviceworkers', 'cachestorage', 'indexdb'] });
    createMenu();
    startEngine();
    createWindow();
    openGiven(process.argv, process.cwd());
  });
}

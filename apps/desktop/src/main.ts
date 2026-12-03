// The desktop shell. It runs the same server the source tree runs, shows the organiser's page in a
// window, opens venue monitors full screen on a second display, keeps the record where an update
// cannot touch it, and updates itself.
//
// Things the shell has to get right, because nobody is watching a terminal any more:
//  - a problem must appear in a window, and the log must survive for the phone call afterwards;
//  - closing the window stops the server, so every court's device stops too: it asks first;
//  - Electron has no print preview, so printing makes a PDF and opens it, where it can be looked at,
//    printed at the right size, or kept.
import { app, BrowserWindow, dialog, ipcMain, Menu, screen, session, shell, type Display, type WebContents } from 'electron';
import { autoUpdater } from 'electron-updater';
import { appendFileSync, existsSync, mkdirSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, extname, join } from 'node:path';

// Only for trying the shell from source without touching the installed app's records. Such a trial
// run also leaves the PDFs it prints unopened.
const TRIAL = !!process.env.CF_USER_DATA;
if (TRIAL) app.setPath('userData', process.env.CF_USER_DATA!);

const PORT = Number(process.env.CF_PORT || 8790);
const DATA_DIR = join(app.getPath('userData'), 'data');
const LOG_FILE = join(app.getPath('userData'), 'logs', 'app.log');
const PRINT_DIR = join(app.getPath('userData'), 'print');
// Packaged, the web files sit beside the program, outside the archive, so express can serve them.
const WEB_DIST = app.isPackaged ? join(process.resourcesPath, 'web') : join(__dirname, '..', 'web');
// The link from outside the venue (Cloudflare's cloudflared), beside the web files.
const CLOUDFLARED = app.isPackaged ? join(process.resourcesPath, 'cloudflared.exe') : join(__dirname, '..', 'vendor', 'cloudflared.exe');
const ORIGIN = `http://localhost:${PORT}`;
const HOME = `${ORIGIN}/host/`;
// Where the source, the releases and anything anyone wants to change all live.
const PROJECT_URL = 'https://github.com/daisuke4962/court-flow';

// ---------- log ----------
// A log that fails quietly is worse than none: when someone says it will not start, this file is
// the whole story. So a failed write is remembered, said out loud in the menu, and the log moves
// somewhere it can be written rather than stopping.
let logFile = LOG_FILE;
let logProblem: string | null = null;

try {
  mkdirSync(dirname(LOG_FILE), { recursive: true });
  if (statSync(LOG_FILE).size > 1_000_000) writeFileSync(LOG_FILE, '');
} catch (err) {
  if ((err as NodeJS.ErrnoException).code !== 'ENOENT') logProblem = (err as Error).message;
}

function log(...parts: unknown[]) {
  const line = new Date().toISOString() + '  ' + parts
    .map(p => (p instanceof Error ? p.stack || p.message : typeof p === 'string' ? p : JSON.stringify(p)))
    .join(' ');
  try {
    appendFileSync(logFile, line + '\n');
  } catch (err) {
    const first = !logProblem;
    if (first) logProblem = `${logFile}: ${(err as Error).message}`;
    const fallback = join(app.getPath('temp'), 'court-flow.log');
    if (logFile !== fallback) {
      logFile = fallback;
      const note = first ? new Date().toISOString() + `  log moved here: ${logProblem}\n` : '';
      try { appendFileSync(logFile, note + line + '\n'); } catch { /* then there is truly nowhere */ }
    }
  }
  try { process.stdout.write(line + '\n'); } catch { /* no console attached */ }
}
// The server writes to the terminal. In here, the log file is the terminal.
console.log = log;
console.error = log;
console.warn = log;

// ---------- the parts that talk to the person ----------
function both(en: string, ja: string) { return en + '\n' + ja; }

function fatal(err: NodeJS.ErrnoException) {
  log('fatal', err);
  const inUse = err.code === 'EADDRINUSE';
  dialog.showMessageBoxSync({
    type: 'error',
    title: 'Court Flow',
    message: inUse
      ? both(`Port ${PORT} is already in use.`, `ポート ${PORT} が使われています。`)
      : both('Court Flow could not start.', 'Court Flow を開始できませんでした。'),
    detail: inUse
      ? both('Another copy of Court Flow is probably still running. Close it and start again.',
             'Court Flow がもう一つ動いているようです。そちらを閉じてから、もう一度始めてください。')
      : both(err.message, 'くわしい内容はログに残っています（メニューの「ログ」）。'),
    buttons: [both('Close', '閉じる')],
  });
  app.exit(1);
}

function openLog() {
  if (logProblem) {
    dialog.showMessageBoxSync({
      type: 'warning',
      title: both('Log', 'ログ'),
      message: both('The log could not be written in its usual place.', 'ログを本来の場所に書けませんでした。'),
      detail: both(`What went wrong: ${logProblem}\nWriting to: ${logFile}`, `起きたこと: ${logProblem}\n今の書き込み先: ${logFile}`),
      buttons: [both('Open it', '開く')],
    });
  }
  shell.openPath(logFile);
}

function buildMenu() {
  return Menu.buildFromTemplate([
    {
      label: 'Court Flow',
      submenu: [
        { label: 'Venue monitor (all courts)  /  会場モニター（全コート）', click: () => openMonitor(`${ORIGIN}/view/?screen=all`) },
        { label: 'Open in the browser  /  ブラウザで開く', click: () => { shell.openExternal(HOME); } },
        { type: 'separator' },
        { label: 'Check for updates  /  更新を確認', click: () => check(true) },
        { type: 'separator' },
        { label: 'Record folder  /  記録のフォルダ', click: () => { shell.openPath(join(DATA_DIR, 'tournaments')); } },
        { label: 'Printed PDFs  /  印刷したPDF', click: () => { mkdirSync(PRINT_DIR, { recursive: true }); shell.openPath(PRINT_DIR); } },
        { label: 'Log  /  ログ', click: () => { openLog(); } },
        { type: 'separator' },
        { label: 'Reload  /  読み込み直す', accelerator: 'F5', click: () => { BrowserWindow.getFocusedWindow()?.webContents.reload(); } },
        { label: 'Developer tools', accelerator: 'F12', click: () => { BrowserWindow.getFocusedWindow()?.webContents.toggleDevTools(); } },
        { type: 'separator' },
        { label: `Version ${app.getVersion()}`, enabled: false },
        { label: 'Project page  /  プロジェクトのページ', click: () => { shell.openExternal(PROJECT_URL); } },
        { label: 'Quit  /  終了', click: () => { hostWindow ? hostWindow.close() : app.quit(); } },
      ],
    },
  ]);
}

// ---------- venue monitors ----------
// A monitor page opened from this PC goes full screen on the second display when there is one, so
// the organiser's page stays on the PC's own screen. Without one it is an ordinary window (F11).
let hostWindow: BrowserWindow | null = null;
const monitors = new Map<string, BrowserWindow>();

function venueDisplay(): Display | null {
  const primary = screen.getPrimaryDisplay();
  return screen.getAllDisplays().find(d => d.id !== primary.id) ?? null;
}

function placeMonitor(win: BrowserWindow) {
  const d = venueDisplay();
  if (!d) return;
  if (win.isFullScreen()) win.setFullScreen(false);
  win.setBounds(d.bounds);
  win.setFullScreen(true);
  log(`monitor on the second display (${d.size.width}x${d.size.height})`);
}

function openMonitor(url: string) {
  const open = monitors.get(url);
  if (open && !open.isDestroyed()) { open.show(); open.focus(); return; }
  const win = new BrowserWindow({
    width: 1280, height: 720, title: 'Court Flow — monitor', backgroundColor: '#000', show: false,
    autoHideMenuBar: true,
    webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true },
  });
  win.setMenu(null);
  win.webContents.on('before-input-event', (e, input) => {
    if (input.type !== 'keyDown') return;
    if (input.key === 'F11') { win.setFullScreen(!win.isFullScreen()); e.preventDefault(); }
    if (input.key === 'Escape' && win.isFullScreen()) { win.setFullScreen(false); e.preventDefault(); }
  });
  win.once('ready-to-show', () => { placeMonitor(win); win.show(); });
  win.on('closed', () => monitors.delete(url));
  win.loadURL(url);
  monitors.set(url, win);
}

// ---------- printing ----------
// The page as it would print, made into a PDF and opened in the PDF viewer: there it can be looked
// at, printed (at actual size, for certificates on pre-printed paper), or kept.
async function printToPdf(wc: WebContents, name: string) {
  mkdirSync(PRINT_DIR, { recursive: true });
  // Only the newest few are kept; they are copies, the tournament is in the record.
  try {
    const old = readdirSync(PRINT_DIR).filter(f => extname(f) === '.pdf').sort().reverse().slice(30);
    for (const f of old) rmSync(join(PRINT_DIR, f), { force: true });
  } catch { /* tidying is not worth failing a print over */ }
  const d = new Date();
  const two = (n: number) => String(n).padStart(2, '0');
  const stamp = `${d.getFullYear()}${two(d.getMonth() + 1)}${two(d.getDate())}-${two(d.getHours())}${two(d.getMinutes())}${two(d.getSeconds())}`;
  const safe = (name || 'print').replace(/[\\/:*?"<>|]/g, '_').slice(0, 60);
  const file = join(PRINT_DIR, `${stamp}_${safe}.pdf`);
  const pdf = await wc.printToPDF({ preferCSSPageSize: true, printBackground: true });
  writeFileSync(file, pdf);
  log('printed', file);
  if (TRIAL) return;
  const err = await shell.openPath(file);
  if (err) {
    log('could not open the PDF:', err);
    dialog.showMessageBoxSync({
      type: 'warning', title: both('Print', '印刷'),
      message: both('The PDF was made but could not be opened.', 'PDFはできましたが、開けませんでした。'),
      detail: both(`It is here: ${file}`, `保存先: ${file}`),
      buttons: [both('Close', '閉じる')],
    });
  }
}

// ---------- downloads ----------
// The pages save their CSV files as downloads. They go straight to the Downloads folder, as the page
// says, under a name that does not overwrite an earlier one.
function saveDownloads() {
  session.defaultSession.on('will-download', (_e, item) => {
    const dir = TRIAL ? join(app.getPath('userData'), 'downloads') : app.getPath('downloads');
    mkdirSync(dir, { recursive: true });
    const name = item.getFilename();
    const ext = extname(name);
    const stem = name.slice(0, name.length - ext.length);
    let path = join(dir, name);
    for (let i = 2; existsSync(path); i++) path = join(dir, `${stem} (${i})${ext}`);
    item.setSavePath(path);
    item.once('done', (_ev, state) => log('download', state, path));
  });
}

// ---------- updates ----------
// Nothing is downloaded without being asked: a tournament is exactly the wrong moment to spend the
// network on a download of this size, so "later" has to be a real answer.
let manual = false;
let quitting = false;

function updates() {
  autoUpdater.autoDownload = false;
  autoUpdater.logger = { info: log, warn: log, error: () => {}, debug: () => {} };

  autoUpdater.on('update-available', info => {
    log('update available', info.version);
    const answer = dialog.showMessageBoxSync({
      type: 'info',
      title: both('Update', '更新'),
      message: both(`Version ${info.version} is available. You have ${app.getVersion()}.`,
                    `新しい版 ${info.version} があります（今お使いのものは ${app.getVersion()}）。`),
      detail: both('Downloading takes a few minutes and uses the network. During a tournament, choose Later; it will ask again next time.',
                   'ダウンロードには数分かかり、通信を使います。大会の最中なら「あとで」を選んでください。次に始めたときにまた尋ねます。'),
      buttons: [both('Download', '受け取る'), both('Later', 'あとで')],
      defaultId: 0,
      cancelId: 1,
    });
    if (answer === 0) autoUpdater.downloadUpdate().catch(err => log('download failed', err));
  });

  autoUpdater.on('update-downloaded', info => {
    log('update downloaded', info.version);
    const answer = dialog.showMessageBoxSync({
      type: 'info',
      title: both('Update', '更新'),
      message: both(`Version ${info.version} is ready.`, `新しい版 ${info.version} の準備ができました。`),
      detail: both('Restarting takes a few seconds. Everything recorded so far is saved, and the tournament carries on after the restart. Court and waiting-area devices reconnect by themselves.',
                   '再起動には数秒かかります。ここまでの記録は保存されていて、再起動のあとも大会の続きから始まります。コートや待機所の端末は自動でつながり直します。'),
      buttons: [both('Restart now', '再起動して更新'), both('Later', 'あとで')],
      defaultId: 0,
      cancelId: 1,
    });
    if (answer === 0) { quitting = true; setImmediate(() => autoUpdater.quitAndInstall()); }
  });

  autoUpdater.on('update-not-available', () => {
    log('no update');
    if (manual) dialog.showMessageBoxSync({
      type: 'info', title: both('Update', '更新'),
      message: both(`Version ${app.getVersion()} is the newest.`, `今お使いの ${app.getVersion()} が最新です。`),
      buttons: [both('Close', '閉じる')],
    });
  });

  autoUpdater.on('error', err => {
    log('update check failed:', err.message.split('\n')[0]);
    // No internet is the normal case at a venue, so this stays in the log unless it was asked for.
    if (manual) dialog.showMessageBoxSync({
      type: 'warning', title: both('Update', '更新'),
      message: both('Could not check for updates.', '更新を確認できませんでした。'),
      detail: both('This PC may have no internet connection right now. The app works either way.',
                   'このパソコンが今インターネットにつながっていないのかもしれません。アプリはそのまま使えます。'),
      buttons: [both('Close', '閉じる')],
    });
  });
}

function check(byHand: boolean) {
  manual = byHand;
  if (!app.isPackaged) {
    log('update check skipped (not the installed app)');
    if (byHand) dialog.showMessageBoxSync({
      type: 'info', title: both('Update', '更新'),
      message: both('Updates only apply to the installed app.', '更新はインストールした版でだけ動きます。'),
      buttons: [both('Close', '閉じる')],
    });
    return;
  }
  autoUpdater.checkForUpdates().catch(err => log('update check failed', err));
}

// ---------- startup ----------
async function waitForServer(ms = 20000) {
  const until = Date.now() + ms;
  for (;;) {
    try {
      const res = await fetch(`http://127.0.0.1:${PORT}/api/health`);
      if (res.ok) return true;
    } catch { /* not up yet */ }
    if (Date.now() > until) return false;
    await new Promise(r => setTimeout(r, 200));
  }
}

const isMonitorUrl = (url: string) => {
  try {
    const u = new URL(url);
    return u.port === String(PORT) && u.pathname.startsWith('/view/');
  } catch { return false; }
};

function createWindow() {
  const win = new BrowserWindow({
    width: 1360, height: 900, minWidth: 900, minHeight: 620,
    title: 'Court Flow', backgroundColor: '#f4f6fa', show: false,
    // Left to itself the menu bar stays hidden until Alt is pressed, and nobody finds it that way.
    autoHideMenuBar: false,
    webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true, preload: join(__dirname, 'preload.cjs') },
  });
  win.setMenuBarVisibility(true);
  win.once('ready-to-show', () => { win.maximize(); win.show(); });
  win.loadURL(HOME);
  win.webContents.setWindowOpenHandler(({ url }) => {
    // "Open" beside a venue monitor: the app's own window, full screen on the second display.
    if (isMonitorUrl(url)) { openMonitor(url); return { action: 'deny' }; }
    // Anything else (the public page through the tunnel, a help link) belongs in the browser.
    shell.openExternal(url);
    return { action: 'deny' };
  });
  win.webContents.on('did-fail-load', (_e, code, desc, url) => {
    log('page failed to load', code, desc, url);
    if (url.startsWith(HOME)) setTimeout(() => win.loadURL(HOME), 500);
  });
  // A page with unsaved changes asks before it is left. Electron would otherwise just refuse to close.
  win.webContents.on('will-prevent-unload', e => {
    const answer = dialog.showMessageBoxSync(win, {
      type: 'question', title: 'Court Flow',
      message: both('There are changes that have not been saved.', '保存していない変更があります。'),
      detail: both('Leave without saving them?', '保存せずに閉じますか？'),
      buttons: [both('Leave', '保存せずに閉じる'), both('Stay', '戻る')],
      defaultId: 1, cancelId: 1,
    });
    if (answer === 0) e.preventDefault();
    else quitting = false;
  });
  // Closing stops the server, and with it every court's device and the venue monitors.
  win.on('close', e => {
    if (quitting) return;
    const answer = dialog.showMessageBoxSync(win, {
      type: 'question', title: 'Court Flow',
      message: both('Quit Court Flow?', 'Court Flow を終了しますか？'),
      detail: both('Court and waiting-area devices and the venue monitors stop working until it is started again. Everything recorded so far is saved.',
                   '終了すると、もう一度開くまで、コートや待機所の端末と会場モニターが使えなくなります。ここまでの記録は保存されています。'),
      buttons: [both('Quit', '終了する'), both('Cancel', 'やめる')],
      defaultId: 1, cancelId: 1,
    });
    if (answer !== 0) { e.preventDefault(); return; }
    quitting = true;
  });
  win.on('closed', () => {
    hostWindow = null;
    for (const m of monitors.values()) if (!m.isDestroyed()) m.close();
  });
  hostWindow = win;
  return win;
}

async function main() {
  log(`Court Flow ${app.getVersion()} starting  (packaged: ${app.isPackaged})`);
  log(`data: ${DATA_DIR}`);
  log(`log:  ${logFile}`);

  // The server reads these instead of working the paths out from where its own file sits.
  process.env.CF_PORT = String(PORT);
  process.env.CF_DATA_DIR = DATA_DIR;
  process.env.CF_WEB_DIST = WEB_DIST;
  process.env.CF_APP_VERSION = app.getVersion();
  process.env.CF_CLOUDFLARED = CLOUDFLARED;
  (globalThis as { __cfFatal?: (e: Error) => void }).__cfFatal = fatal;

  await app.whenReady();
  Menu.setApplicationMenu(buildMenu());
  saveDownloads();
  updates();
  ipcMain.handle('court-flow:print', (e, name: unknown) => printToPdf(e.sender, typeof name === 'string' ? name : ''));

  try {
    // Bundled separately, so everything above is already in place when it starts listening.
    require('./server.cjs');
  } catch (err) {
    fatal(err as NodeJS.ErrnoException);
    return;
  }

  if (!(await waitForServer())) log('server did not answer in time; showing the window anyway');
  createWindow();
  log(`displays: ${screen.getAllDisplays().length}`);
  screen.on('display-added', () => { for (const m of monitors.values()) if (!m.isDestroyed()) placeMonitor(m); });

  // Late enough that the window is up, so the first thing seen is the app and not a dialog.
  setTimeout(() => check(false), 8000);
}

// ---------- one at a time ----------
// A second launch would fight the first one for the port. Show the window already open instead.
if (!app.requestSingleInstanceLock()) {
  log('already running; handing over to the window that is open');
  app.quit();
} else {
  app.on('second-instance', () => {
    const win = hostWindow;
    if (win) { if (win.isMinimized()) win.restore(); win.focus(); }
  });
  app.on('window-all-closed', () => app.quit());
  // The link from outside the venue is a separate program: it must not outlive the app.
  app.on('will-quit', () => { (globalThis as { __cfShutdown?: () => void }).__cfShutdown?.(); });
  main();
}

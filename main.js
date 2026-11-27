const { app, BrowserWindow, ipcMain, nativeImage, shell } = require('electron');
const crypto = require('crypto');
const path = require('path');
const fs = require('fs');
const https = require('https');
const http = require('http');
const { spawn, execFile } = require('child_process');
const metadata = require('./metadata');
const notifier = require('./notify')();
const accounts = require('./accounts')(() => app.getPath('userData'));
const achievements = require('./achievements')(accounts);

app.setName('NXILauncher');
app.setAppUserModelId('NXI.Launcher');
// Accounts and games stay in the folder they were in before the launcher was renamed.
if (!app.commandLine.hasSwitch('user-data-dir')) app.setPath('userData', path.join(app.getPath('appData'), 'game-launcher-open'));
const ICON = path.join(__dirname, 'assets', 'icon.ico');

const root = () => path.join(app.getPath('userData'), 'games');
// Game files are shared by everyone on this PC; libraries and play time belong to accounts.
const installedFile = () => path.join(app.getPath('userData'), 'installed.json');
const settingsFile = () => path.join(app.getPath('userData'), 'settings.json');
const readJson = (f, d) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return d; } };
const writeJson = (f, v) => { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f + '.tmp', JSON.stringify(v, null, 2)); fs.renameSync(f + '.tmp', f); };

const running = new Map();
let catalog = null;
let win = null, loginWin = null, splash = null;
let wantBigPicture = false;

function validId(id) {
  return typeof id === 'string' && /^[a-z0-9][a-z0-9_-]{0,127}$/i.test(id) && !Object.hasOwn(Object.prototype, id);
}
function gameDir(id) {
  if (!validId(id)) throw new Error('Invalid game ID');
  return path.join(root(), id);
}
const installed = () => readJson(installedFile(), {});
function setInstalled(id, entry) {
  const all = installed();
  if (entry) all[id] = entry; else delete all[id];
  writeJson(installedFile(), all);
}
function send(channel, data) {
  if (win && !win.isDestroyed()) win.webContents.send(channel, data);
}

// Only entries with everything needed to show and install a game are accepted.
function usable(game) {
  return !!game && validId(game.id) && typeof game.title === 'string' && typeof game.exe === 'string' &&
    (typeof game.source?.url === 'string' ||
      (/^[\w.-]+\/[\w.-]+$/.test(game.source?.github || '') && typeof game.source.asset === 'string'));
}

function getJson(url, redirects = 5) {
  return new Promise((resolve, reject) => {
    const lib = url.startsWith('https') ? https : http;
    lib.get(url, { headers: { 'User-Agent': 'game-launcher' }, timeout: 20000 }, res => {
      if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location && redirects > 0) {
        res.resume();
        return resolve(getJson(new URL(res.headers.location, url).href, redirects - 1));
      }
      if (res.statusCode !== 200) { res.resume(); return reject(new Error('HTTP ' + res.statusCode)); }
      let b = ''; res.setEncoding('utf8');
      res.on('data', d => b += d); res.on('error', reject);
      res.on('end', () => { try { resolve(JSON.parse(b)); } catch (e) { reject(e); } });
    }).on('timeout', function () { this.destroy(new Error('Request timed out')); }).on('error', reject);
  });
}

function findFile(dir, re) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) { const r = findFile(p, re); if (r) return r; }
    else if (re.test(e.name)) return p;
  }
}

async function loadCatalog() {
  const games = readJson(path.join(__dirname, 'catalog.json'), { games: [] }).games;
  let error = null;
  const { catalogUrl } = readJson(settingsFile(), {});
  if (catalogUrl) {
    try {
      const extra = (await getJson(catalogUrl)).games || [];
      for (const game of extra) if (usable(game) && !games.some(x => x.id === game.id)) games.push({ ...game, remote: true });
    } catch (e) { error = e.message; console.error('Remote catalog failed:', e.message); }
  }
  catalog = games;
  return { games, error };
}

async function lookup(id) {
  gameDir(id);
  if (!catalog) await loadCatalog();
  const user = accounts.current();
  return catalog.find(g => g.id === id) || installed()[id]?.game || (user && accounts.library(user.id)[id]?.game);
}
async function known(id) {
  const game = await lookup(id);
  if (!game) throw new Error('Unknown game');
  return game;
}

/* ---------- achievements ---------- */

function gamesFor(account) {
  const games = new Map();
  const saved = [...Object.values(installed()), ...Object.values(accounts.library(account))].map(entry => entry.game);
  for (const game of [...(catalog || readJson(path.join(__dirname, 'catalog.json'), { games: [] }).games), ...saved])
    if (game && validId(game.id) && !games.has(game.id)) games.set(game.id, game);
  return [...games.values()];
}
const STARTUP_STYLES = ['orbit', 'warp', 'grid', 'glitch', 'assemble', 'minimal', 'random', 'off'];
function preferences() {
  const { catalogUrl = '', notifications = true, sound = true, startBigPicture = false,
    overlay: useOverlay = true, overlayShortcut = 'Shift+Tab', screenshotKey = true, startupAnimation, startupStyle,
    uiSounds = true, homeButton = true, forceFullscreen = true } = readJson(settingsFile(), {});
  // Settings saved before there was a choice of animations only said whether to play one.
  const style = STARTUP_STYLES.includes(startupStyle) ? startupStyle : startupAnimation === false ? 'off' : 'orbit';
  return { catalogUrl, notifications, sound, startBigPicture, overlay: useOverlay, overlayShortcut, screenshotKey, startupStyle: style,
    uiSounds, homeButton, forceFullscreen };
}
/* ---------- notifications ---------- */

const NOTICES_KEPT = 50;
const notices = account => accounts.read(account, 'notifications.json', []);
function noticesChanged() {
  send('notices-changed');
  overlay.send('overlay-refresh');
}
// Saves notifications to the account's list and shows them: in the overlay if it is open, inside
// the launcher if that is in front, and otherwise as a desktop pop-up over the game.
// items: [{ kind, heading, title, detail, icon }]
function notify(account, items, { desktop = false, keep = true } = {}) {
  const { notifications, sound } = preferences();
  if (keep) {
    try {
      const added = items.map(({ kind, heading, title, detail, icon }) => ({ id: crypto.randomUUID(), kind, heading, title, detail, icon, at: Date.now(), read: false }));
      accounts.write(account, 'notifications.json', [...added.reverse(), ...notices(account)].slice(0, NOTICES_KEPT));
      noticesChanged();
    } catch (e) { console.warn('Could not save a notification:', e.message); }
  }
  if (!notifications) return;
  // One sound for a group.
  const shown = items.map((item, index) => ({ ...item, sound: sound && index === 0 }));
  const signedIn = accounts.currentId() === account;
  if (overlay.visible()) overlay.send('overlay-notices', shown);
  else if (desktop || !signedIn || !win || !win.isFocused() || running.size > 0) notifier.show(shown);
  else send('toasts', shown);
}
function notifyAchievements(earned, account) {
  const items = earned.slice(0, 3).map(item => ({ kind: 'achievement', heading: 'Achievement unlocked \u00b7 ' + item.points + ' XP',
    title: item.name, detail: item.gameTitle || item.description, icon: item.type }));
  if (earned.length > 3) items.push({ kind: 'achievement', heading: 'Achievements', title: 'And ' + (earned.length - 3) + ' more unlocked', detail: 'See them on your profile.', icon: 'manual' });
  notify(account, items);
  // The window refreshes its lists.
  if (accounts.currentId() === account) send('achievements');
}
ipcMain.handle('notices', () => notices(accounts.requireId()));
ipcMain.handle('notices-read', () => {
  const user = accounts.requireId();
  accounts.write(user, 'notifications.json', notices(user).map(item => ({ ...item, read: true })));
  noticesChanged();
});
ipcMain.handle('notices-clear', () => { accounts.write(accounts.requireId(), 'notifications.json', []); noticesChanged(); });

// Records anything newly earned from play time, launches, the library and so on.
function checkAchievements(account) {
  try {
    const result = achievements.evaluate(account, gamesFor(account));
    if (result.fresh.length) notifyAchievements(result.fresh, account);
    return result;
  } catch (e) { console.warn('Could not check achievements:', e.message); return null; }
}
/**
 * THE CALL THAT TRIGGERS AN ACHIEVEMENT. It saves the unlock and shows the notification.
 *
 *   unlockAchievement('shortcut');                  // a launcher achievement
 *   unlockAchievement('boss', 'my-game');           // an achievement listed by a game
 *
 * From the window's code use: api.unlockAchievement('boss', 'my-game')
 * Returns the achievement, or null if there is no account or it was already unlocked.
 */
function unlockAchievement(id, gameId = null, account = accounts.currentId()) {
  if (!account) return null;
  const game = gameId ? gamesFor(account).find(item => item.id === gameId) : null;
  if (gameId && !game) throw new Error('Unknown game: ' + gameId);
  const earned = achievements.unlock(account, game, id);
  if (earned) notifyAchievements([earned], account);
  return earned;
}

/* ---------- accounts ---------- */

ipcMain.handle('session', () => {
  const bigPicture = wantBigPicture || preferences().startBigPicture;
  wantBigPicture = false;
  const { startupStyle, sound, uiSounds } = preferences();
  return { user: accounts.current(), accounts: accounts.list(), colors: accounts.COLORS, bigPicture, boot: { startupStyle, sound, uiSounds } };
});
ipcMain.handle('fullscreen', (_e, on) => { win?.setFullScreen(on === true); });
ipcMain.handle('account-create', (_e, details) => accounts.create(details));
ipcMain.handle('account-sign-in', (_e, details) => accounts.signIn(details));
ipcMain.handle('account-sign-out', () => { phone.stopPairing(); accounts.signOut(); });
ipcMain.handle('account-update', (_e, changes) => accounts.update(changes));
ipcMain.handle('account-image', (_e, kind, bytes) => {
  const profile = accounts.setImage(kind, bytes);
  checkAchievements(profile.id);
  return profile;
});
ipcMain.handle('account-password', (_e, details) => accounts.changePassword(details));

/* ---------- sign-in window and phone app ---------- */

function launcherId() {
  const saved = readJson(settingsFile(), {});
  if (!saved.launcherId) writeJson(settingsFile(), { ...saved, launcherId: saved.launcherId = crypto.randomUUID() });
  return saved.launcherId;
}
const phone = require('./phone')({
  accounts, launcherId,
  // A linked phone approved the code on the sign-in window.
  signedIn(id, remember) {
    if (accounts.currentId()) return;
    const user = accounts.signInTrusted(id, remember);
    checkAchievements(id);
    if (loginWin) loginWin.webContents.send('phone-approved', user.name);
    // A moment to see that it worked before the launcher opens.
    setTimeout(() => { if (accounts.currentId() === id) showMain(); }, 900);
  },
  linked(account, name) {
    send('phone-linked', name);
    notify(account, [{ kind: 'info', heading: 'Phone app', title: name + ' is linked', detail: 'It can now sign you in with a code.', icon: 'phone' }]);
  }
});
ipcMain.handle('login-code', (_e, remember) => phone.loginCode(remember));
ipcMain.handle('login-code-stop', () => phone.stopLogin());
ipcMain.handle('pair-start', async (_e, password) => {
  const user = accounts.requireId();
  // Linking a phone lets it sign in later, so ask for the password first.
  await accounts.checkOwnPassword(password);
  return phone.pairCode(user);
});
ipcMain.handle('pair-stop', () => phone.stopPairing());
ipcMain.handle('devices', () => phone.devices(accounts.requireId()));
ipcMain.handle('device-unlink', (_e, id) => phone.unlink(accounts.requireId(), id));
ipcMain.handle('show-login', () => { if (!accounts.currentId()) showLogin(); });
ipcMain.handle('enter-launcher', (_e, options) => {
  wantBigPicture = options?.bigPicture === true;
  if (accounts.currentId() || wantBigPicture) showMain();
});
ipcMain.handle('account-delete', (_e, password) => accounts.destroy(password));
ipcMain.handle('achievements', () => {
  const user = accounts.requireId();
  const result = achievements.evaluate(user, gamesFor(user));
  if (result.fresh.length) notifyAchievements(result.fresh, user);
  return { list: result.list, points: result.points };
});
ipcMain.handle('achievement-unlock', (_e, id, gameId) => {
  const user = accounts.requireId();
  return unlockAchievement(id, gameId || null, user);
});
ipcMain.handle('notification-test', () => {
  const user = accounts.requireId();
  const item = { kind: 'achievement', heading: 'Achievement unlocked \u00b7 0 XP', title: 'Test notification', detail: 'This is how achievements appear.', icon: 'manual' };
  // Always the desktop pop-up, so it can be seen as it looks during a game.
  notifier.show([{ ...item, sound: preferences().sound }]);
  return !!user;
});
ipcMain.handle('set-preferences', (_e, changes) => {
  accounts.requireId();
  const saved = readJson(settingsFile(), {});
  for (const name of ['notifications', 'sound', 'startBigPicture', 'overlay', 'screenshotKey', 'uiSounds', 'homeButton', 'forceFullscreen']) if (typeof changes?.[name] === 'boolean') saved[name] = changes[name];
  if (STARTUP_STYLES.includes(changes?.startupStyle)) saved.startupStyle = changes.startupStyle;
  if (overlay.SHORTCUTS.includes(changes?.overlayShortcut)) saved.overlayShortcut = changes.overlayShortcut;
  writeJson(settingsFile(), saved);
  overlay.sync();
  return preferences();
});

/* ---------- store and library ---------- */

ipcMain.handle('catalog', async () => {
  accounts.requireId();
  const { games, error } = await loadCatalog();
  return { games, error, library: accounts.library(accounts.requireId()), installed: installed(), running: [...running.keys()], settings: preferences() };
});
ipcMain.handle('set-catalog-url', (_e, url) => {
  accounts.requireId();
  if (typeof url !== 'string' || (url && !/^https?:\/\/\S+$/i.test(url))) throw new Error('Enter an http or https address.');
  writeJson(settingsFile(), { ...readJson(settingsFile(), {}), catalogUrl: url });
  return true;
});
ipcMain.handle('metadata', async (_e, id) => {
  const game = await lookup(id);
  return game ? metadata.resolveTitle(game.title) : null;
});

ipcMain.handle('add', async (_e, id) => {
  const user = accounts.requireId(), game = await known(id);
  accounts.save(user, id, { game });
  checkAchievements(user);
  return true;
});
ipcMain.handle('remove', (_e, id) => {
  const user = accounts.requireId();
  gameDir(id);
  if (downloads.has(id) || running.has(id)) throw new Error('Wait until the game has finished downloading or running.');
  accounts.forget(user, id);
  return true;
});

// Shortcuts made before the rename are still recognised.
const ownShortcut = (link, id) => ['NXILauncher ' + id, 'Game Launcher ' + id].includes(shell.readShortcutLink(link).description);

function desktopShortcut(id, game, exe) {
  const clean = game.title.replace(/[<>:"/\\|?*\x00-\x1f]/g,' ').trim().slice(0,85).replace(/[. ]+$/,'') || 'Game';
  const desktop = app.getPath('desktop');
  for(let n=0;n<100;n++){
    const suffix=n?' (Launcher '+n+')':'';
    const link=path.join(desktop,clean+suffix+'.lnk');
    const description='NXILauncher '+id;
    if(fs.existsSync(link)){
      try{if(!ownShortcut(link,id)) continue;}catch{continue;}
    }
    if(!shell.writeShortcutLink(link,'create',{target:exe,cwd:path.dirname(exe),icon:exe,iconIndex:0,description}))throw Error('Windows could not create the Desktop shortcut.');
    return link;
  }
  throw Error('No free shortcut name on the Desktop.');
}
ipcMain.handle('shortcut', async (_e, id) => {
  accounts.requireId();
  gameDir(id);
  const entry = installed()[id];
  if (!entry) throw new Error('Install the game first.');
  setInstalled(id, { ...entry, shortcut: desktopShortcut(id, entry.game, entry.exe) });
  // Example of triggering an achievement from code.
  try { unlockAchievement('shortcut'); } catch (e) { console.warn(e.message); }
  return true;
});

/* ---------- downloading and installing ---------- */

const downloads = require('./downloads')({
  stateDir: () => app.getPath('userData'),
  async resolve(game) {
    if (!game.source.github) return { url: game.source.url, version: game.version || '' };
    const release = await getJson(`https://api.github.com/repos/${game.source.github}/releases/latest`);
    const pattern = new RegExp(game.source.asset, 'i');
    const asset = release.assets.find(a => pattern.test(a.name));
    if (!asset) throw new Error('No matching download found');
    return { url: asset.browser_download_url, version: release.tag_name };
  },
  async unpack(job, archive, signal) {
    const { id, game, version } = job;
    const dir = gameDir(id);
    try {
      fs.rmSync(dir, { recursive: true, force: true });
      fs.mkdirSync(dir, { recursive: true });
      // Windows' own tar reads ZIP files; another tar earlier on PATH may not.
      const tar = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'tar.exe');
      await new Promise((res, rej) => execFile(tar, ['-xf', archive, '-C', dir], { windowsHide: true, maxBuffer: 8 * 1024 * 1024, signal }, err => err ? rej(err) : res()));
      const exe = findFile(dir, new RegExp(game.exe, 'i'));
      if (!exe) throw new Error('Game executable not found after install');
      const entry = { game, exe, version, installedAt: Date.now() };
      try { entry.shortcut = desktopShortcut(id, game, exe); } catch (e) { console.warn(e.message); }
      setInstalled(id, entry);
    } catch (error) {
      try { fs.rmSync(dir, { recursive: true, force: true }); } catch {}
      throw error;
    }
  },
  changed: snapshot => { send('downloads', snapshot); overlay.send('downloads', snapshot); },
  finished(entry) {
    // Credit whoever started the download, even if someone else has signed in since.
    if (entry.state === 'complete' && accounts.profile(entry.account) && accounts.library(entry.account)[entry.id]) {
      accounts.save(entry.account, entry.id, { installedOnce: Date.now() });
      checkAchievements(entry.account);
    }
    if (accounts.profile(entry.account) && ['complete', 'failed'].includes(entry.state)) notify(entry.account, [entry.state === 'complete'
      ? { kind: 'download', heading: 'Download complete', title: entry.title, detail: 'Ready to play.', icon: 'down' }
      : { kind: 'error', heading: 'Download failed', title: entry.title, detail: String(entry.error || 'Try again from Downloads.'), icon: 'close' }]);
    send('download-done');
    overlay.send('overlay-refresh');
  }
});

ipcMain.handle('downloads', () => downloads.snapshot());
ipcMain.handle('install', async (_e, id) => {
  const user = accounts.requireId(), game = await known(id);
  if (!usable(game)) throw new Error('This catalog entry has no install source.');
  accounts.save(user, id, { game });
  if (!installed()[id]) downloads.enqueue(game, user);
  checkAchievements(user);
  return true;
});
ipcMain.handle('download-action', (_e, action, id) => {
  const user = accounts.requireId();
  const actions = { pause: downloads.pause, resume: downloads.resume, top: downloads.prioritize, cancel: downloads.cancel,
    retry: target => downloads.retry(target, user), dismiss: downloads.dismiss, clear: downloads.clear };
  if (!Object.hasOwn(actions, action)) throw new Error('Unknown download action');
  if (action !== 'clear') gameDir(id);
  if (action === 'retry') {
    const entry = downloads.snapshot().history.find(item => item.id === id);
    if (entry) accounts.save(user, id, { game: entry.game });
  }
  actions[action](id);
  return true;
});

/* ---------- playing ---------- */

function credit(id) {
  const session = running.get(id);
  if (!session) return;
  const now = Date.now();
  try { accounts.addPlayTime(session.account, id, (now - session.since) / 1000); session.since = now; }
  catch (e) { console.warn('Could not save play time:', e.message); }
}
let ticks = 0;
setInterval(() => {
  ticks++;
  for (const [id, session] of running) {
    // Play time is saved every 30 s; games that report achievements are checked every second.
    if (ticks % 30 === 0) credit(id);
    if (ticks % 30 === 0 || session.reports) checkAchievements(session.account);
  }
}, 1000);

ipcMain.handle('play', async (_e, id) => {
  const user = accounts.requireId();
  gameDir(id);
  const entry = installed()[id];
  if (!entry || !fs.existsSync(entry.exe)) throw new Error('The game files are missing. Uninstall it, then install again.');
  if (running.has(id)) throw new Error('This game is already running.');
  const reports = achievements.definitions(entry.game).some(item => item.type === 'event');
  const events = achievements.eventsFile(user, id);
  fs.mkdirSync(path.dirname(events), { recursive: true });
  const session = { account: user, since: Date.now(), started: Date.now(), title: entry.game.title, reports, child: null };
  running.set(id, session);
  try {
    await new Promise((resolve, reject) => {
      const child = spawn(entry.exe, [], { cwd: path.dirname(entry.exe), detached: true, stdio: 'ignore',
        env: { ...process.env, GAME_LAUNCHER_ACHIEVEMENTS: events } });
      session.child = child;
      child.once('error', reject);
      child.once('exit', () => {
        credit(id); running.delete(id); checkAchievements(user); send('running', { id, running: false });
        overlay.sync();
        if (!running.size) overlay.hide({ goBack: false });
        overlay.send('overlay-refresh');
        // Come back to the front so a controller can carry on where it left off.
        if (win?.isFullScreen()) { win.show(); win.focus(); }
      });
      child.once('spawn', () => { child.unref(); resolve(); });
    });
  } catch (error) { running.delete(id); throw error; }
  accounts.recordLaunch(user, id, entry.game);
  send('running', { id, running: running.has(id) });
  overlay.sync();
  if (preferences().forceFullscreen) keepFullscreen(id, session).catch(e => console.warn('Could not make the game fullscreen:', e.message));
  if (running.has(id) && preferences().overlay) overlayHint(user, entry.game.title);
  checkAchievements(user);
  return true;
});

/* ---------- fullscreen and the Home button ---------- */

// One helper process asks Windows about windows and watches the controller's Home button.
const windows = require('./window-helper')(event => { if (event === 'home') controllerHome(); });
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
// Games open their window at different moments and some change it again while loading, so it is
// checked until it has stayed fullscreen for a while. Changes made after that are left alone.
async function keepFullscreen(id, session) {
  windows.start();
  let settled = 0;
  for (let checks = 0; checks < 120 && settled < 8; checks++) {
    await pause(750);
    if (running.get(id) !== session || !session.child?.pid) return;
    settled = await windows.fill(session.child.pid) === 'full' ? settled + 1 : 0;
  }
}
let homePressed = 0;
// Opens or closes the controller menu. The same press can be reported by the page and the helper.
function controllerHome() {
  if (!preferences().homeButton || Date.now() - homePressed < 700) return;
  homePressed = Date.now();
  if (overlay.visible()) { overlay.hide(); return; }
  // Only over a game or the launcher, never over other programs.
  if (!playing() && (!BrowserWindow.getFocusedWindow() || !accounts.currentId())) return;
  overlay.open('pad').catch(e => console.warn('Could not open the controller menu:', e.message));
}
ipcMain.handle('controller-home', () => controllerHome());

/* ---------- overlay ---------- */

const shortcutName = value => value.replace('Control', 'Ctrl');
function overlayHint(account, title) {
  const { shortcut, taken } = overlay.status();
  const chosen = shortcutName(preferences().overlayShortcut);
  notify(account, [shortcut
    ? { kind: 'info', heading: taken ? chosen + ' is used by another program' : 'Playing ' + title, title: 'Press ' + shortcutName(shortcut), detail: preferences().homeButton ? 'or the controller Home button for the overlay.' : 'to open the NXI overlay.', icon: 'play' }
    : { kind: 'error', heading: 'Overlay shortcut unavailable', title: 'Both shortcuts are in use', detail: 'Close the other program, then start the game again.', icon: 'close' }],
    { keep: !shortcut });
}
const screenshotDir = (account, id) => path.join(accounts.dir(account), 'screenshots', id);
// The game most recently started is the one the overlay is about.
function playing() {
  const last = [...running].at(-1);
  return last ? { id: last[0], ...last[1] } : null;
}
const overlay = require('./overlay')({
  preferences, playing, screenshotDir, helper: windows,
  captured(game, error) {
    if (error) console.warn('Could not take a screenshot:', error.message);
    notify(game.account, [error
      ? { kind: 'error', heading: 'Screenshot failed', title: game.title, detail: error.message, icon: 'camera' }
      : { kind: 'info', heading: 'Screenshot saved', title: game.title, detail: 'Open the overlay to see it.', icon: 'camera' }]);
    overlay.send('overlay-refresh');
  }
});

const NOTE_LIMIT = 20000;
const NO_GAME = 'launcher';
// The overlay works for the account that started the game, or the signed-in one when opened without a game.
function overlayContext() {
  const game = playing();
  const account = game ? game.account : accounts.requireId();
  return { game, account, noteKey: game ? game.id : NO_GAME };
}
function screenshots(account, id) {
  const folder = screenshotDir(account, id);
  let names = [];
  try { names = fs.readdirSync(folder).filter(name => /^[\w-]+\.jpg$/.test(name)).sort().reverse(); } catch {}
  return { count: names.length, latest: names.slice(0, 12).map(name => {
    try { return { name, image: nativeImage.createFromPath(path.join(folder, name)).resize({ width: 320 }).toDataURL() }; }
    catch { return null; }
  }).filter(Boolean) };
}
ipcMain.handle('overlay-data', () => {
  const { game, account, noteKey } = overlayContext();
  const result = achievements.evaluate(account, gamesFor(account));
  if (result.fresh.length) notifyAchievements(result.fresh, account);
  const entry = game && accounts.library(account)[game.id];
  return {
    user: accounts.profile(account),
    game: game && { id: game.id, title: game.title, started: game.started,
      // Saved time plus what has not been saved yet.
      total: (entry?.playSeconds || 0) + (Date.now() - game.since) / 1000, at: Date.now() },
    achievements: result.list.filter(item => game ? item.gameId === game.id : !item.gameId),
    note: accounts.read(account, 'notes.json', {})[noteKey] || '',
    noteKey,
    screenshots: game ? screenshots(account, game.id) : { count: 0, latest: [] },
    downloads: downloads.snapshot().queue,
    notices: notices(account),
    settings: preferences(),
    bigPicture: !!win?.isFullScreen(),
    shortcut: shortcutName(overlay.status().shortcut || preferences().overlayShortcut)
  };
});
ipcMain.handle('overlay-note', (_e, key, text) => {
  // The key comes with the text so a note typed just as the game closes still goes to that game.
  const { game, account } = overlayContext();
  if (typeof text !== 'string' || (key !== NO_GAME && !validId(key))) throw new Error('That note could not be saved.');
  const owner = game ? account : accounts.requireId();
  accounts.write(owner, 'notes.json', { ...accounts.read(owner, 'notes.json', {}), [key]: text.slice(0, NOTE_LIMIT) });
});
ipcMain.handle('overlay-action', async (_e, action, value) => {
  const { game, account } = overlayContext();
  if (action === 'close') overlay.hide();
  else if (action === 'launcher') {
    await overlay.hide({ goBack: false });
    const target = win || loginWin;
    if (target) { if (target.isMinimized()) target.restore(); target.show(); target.focus(); }
  } else if (action === 'screenshot') await overlay.screenshot();
  else if (action === 'volume' && ['up', 'down', 'mute'].includes(value)) await windows.volume(value);
  else if (action === 'big-picture' && win) {
    await overlay.hide({ goBack: false });
    if (win.isMinimized()) win.restore();
    win.show(); win.focus();
    send('big-picture');
  }
  else if (action === 'screenshot-folder' && game) await openPath(screenshotDir(account, game.id));
  else if (action === 'screenshot-open' && game && /^[\w-]+\.jpg$/.test(value)) {
    await overlay.hide({ goBack: false });
    const problem = await shell.openPath(path.join(screenshotDir(account, game.id), value));
    if (problem) throw new Error(problem);
  } else if (action === 'stop-game' && game && value === game.id && game.child?.pid) {
    await overlay.hide();
    // Ends the game and anything it started.
    execFile(path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'taskkill.exe'), ['/PID', String(game.child.pid), '/T', '/F'], { windowsHide: true },
      error => { if (error) console.warn('Could not close the game:', error.message); });
  }
  return true;
});
ipcMain.handle('overlay-preview', (_e, mode) => { accounts.requireId(); return overlay.open(mode === 'pad' ? 'pad' : 'desk'); });

ipcMain.handle('uninstall', (_e, id) => {
  accounts.requireId();
  const dir = gameDir(id);
  if (downloads.has(id)) throw new Error('Installation is in progress');
  if (running.has(id)) throw new Error('Close the game first.');
  const link = installed()[id]?.shortcut;
  fs.rmSync(dir, { recursive: true, force: true });
  if(link && path.dirname(link)===app.getPath('desktop') && fs.existsSync(link)) {
    try { if(ownShortcut(link,id))fs.unlinkSync(link); } catch {}
  }
  setInstalled(id, null);
  return true;
});

async function openPath(folder) {
  fs.mkdirSync(folder, { recursive: true });
  const problem = await shell.openPath(folder);
  if (problem) throw new Error(problem);
  return true;
}
ipcMain.handle('open-folder', (_e, id) => openPath(gameDir(id)));
ipcMain.handle('open-data', () => openPath(root()));
ipcMain.handle('open-project', async (_e, id) => {
  const game = await lookup(id);
  if (!/^[\w.-]+\/[\w.-]+$/.test(game?.source?.github || '')) throw new Error('This game has no project page.');
  await shell.openExternal('https://github.com/' + game.source.github);
  return true;
});

/* ---------- windows ---------- */

function harden(target) {
  target.removeMenu();
  target.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  // A file dropped outside a drop zone must not replace the app.
  target.webContents.on('will-navigate', event => event.preventDefault());
  return target;
}
const webPreferences = () => ({ preload: path.join(__dirname, 'preload.js'), contextIsolation: true, autoplayPolicy: 'no-user-gesture-required' });
const gone = target => { if (target && !target.isDestroyed()) target.destroy(); };

// Closing the last launcher window ends the app; the overlay and pop-ups must not keep it alive.
function windowClosed() {
  if (win || loginWin) return;
  gone(splash);
  overlay.destroy();
  windows.stop();
  notifier.close();
  phone.close();
  app.quit();
}

function showLogin() {
  if (loginWin) { loginWin.show(); loginWin.focus(); return; }
  const target = loginWin = harden(new BrowserWindow({
    width: 720, height: 480, useContentSize: true, resizable: false, maximizable: false, fullscreenable: false,
    backgroundColor: '#12141c', title: 'Sign in to NXILauncher', icon: ICON, show: false, autoHideMenuBar: true,
    titleBarStyle: 'hidden', titleBarOverlay: { color: '#12141c', symbolColor: '#b8b6b4', height: 34 },
    webPreferences: webPreferences()
  }));
  target.once('ready-to-show', () => {
    if (target !== loginWin) return;
    target.show();
    // Signed out: the launcher itself goes away.
    const old = win;
    win = null;
    gone(old);
    overlay.send('overlay-refresh');
  });
  target.on('closed', () => {
    if (target !== loginWin) return;
    loginWin = null;
    phone.stopLogin();
    windowClosed();
  });
  target.loadFile(path.join(__dirname, 'login.html'));
}

function showSplash(name) {
  splash = harden(new BrowserWindow({
    width: 380, height: 300, frame: false, resizable: false, maximizable: false, fullscreenable: false,
    backgroundColor: '#12141c', title: 'NXILauncher', icon: ICON, show: false, webPreferences: webPreferences()
  }));
  const target = splash;
  target.once('ready-to-show', () => { if (target === splash && !win?.isVisible()) target.show(); });
  target.on('closed', () => { if (target === splash) splash = null; });
  target.loadFile(path.join(__dirname, 'login.html'), { query: { splash: name } });
}

function showMain() {
  if (win) { win.show(); win.focus(); return; }
  windows.start();
  const target = win = harden(new BrowserWindow({
    width: 1280, height: 820, minWidth: 900, minHeight: 600, backgroundColor: '#171a21', title: 'NXILauncher', icon: ICON,
    show: false, autoHideMenuBar: true,
    titleBarStyle: 'hidden', titleBarOverlay: { color: '#171a21', symbolColor: '#b8b6b4', height: 36 },
    webPreferences: webPreferences()
  }));
  target.once('ready-to-show', () => {
    if (target !== win) return;
    target.show();
    gone(splash);
    const old = loginWin;
    loginWin = null;
    phone.stopLogin();
    gone(old);
  });
  target.on('closed', () => {
    if (target !== win) return;
    win = null;
    windowClosed();
  });
  target.loadFile(path.join(__dirname, 'index.html'));
}

function start() {
  let user = null;
  // A damaged accounts file is explained by the sign-in window.
  try { user = accounts.current(); } catch (e) { console.warn(e.message); }
  if (user) { showSplash(user.name); showMain(); }
  else if (preferences().startBigPicture) showMain();
  else showLogin();
}

// Two copies writing the same account files would overwrite each other.
if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on('second-instance', () => { const target = win || loginWin; if (target) { if (target.isMinimized()) target.restore(); target.focus(); } });
  app.on('before-quit', () => { for (const id of running.keys()) credit(id); downloads.stop(); phone.close(); overlay.destroy(); windows.stop(); });
  app.whenReady().then(start);
  app.on('window-all-closed', () => app.quit());
}

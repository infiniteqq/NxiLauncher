// The in-game overlay: a see-through window above the game, opened with a keyboard shortcut.
// It does not hook into the game, so it works with windowed and borderless games.
const fs = require('node:fs');
const path = require('node:path');
const { BrowserWindow, desktopCapturer, globalShortcut, screen } = require('electron');

const SHORTCUTS = ['Shift+Tab', 'Control+Shift+O'];
// Windows keeps F12 for debuggers, so another combination takes screenshots.
const SCREENSHOT_KEY = 'Control+Shift+S';
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));

module.exports = function createOverlay({ preferences, playing, screenshotDir, captured, helper }) {
  let mode = 'desk'; // 'desk' for mouse and keyboard, 'pad' for the controller menu.
  let win = null, loaded = null, wanted = false, preview = false, capturing = false, opening = false;
  let previous = null, shownOn = null; // The window to go back to, and the screen the overlay is on.
  const registered = { overlay: null, screenshot: false };
  let taken = false;

  const alive = () => !!win && !win.isDestroyed();
  const visible = () => alive() && win.isVisible();
  // The screen holding the window in front (normally the game), or else the one with the pointer.
  function displayFor(front) {
    if (!front) return screen.getDisplayNearestPoint(screen.getCursorScreenPoint());
    const { left, top, right, bottom } = front.rect;
    return screen.getDisplayNearestPoint(screen.screenToDipPoint({ x: Math.round((left + right) / 2), y: Math.round((top + bottom) / 2) }));
  }
  const handle = () => win.getNativeWindowHandle().readUInt32LE(0);

  function create() {
    if (alive()) return loaded;
    win = new BrowserWindow({
      show: false, frame: false, transparent: true, resizable: false, movable: false, minimizable: false, maximizable: false,
      fullscreenable: false, skipTaskbar: true, hasShadow: false, title: 'NXILauncher Overlay',
      webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, autoplayPolicy: 'no-user-gesture-required' }
    });
    const target = win;
    target.setAlwaysOnTop(true, 'screen-saver');
    target.removeMenu();
    target.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    target.webContents.on('will-navigate', event => event.preventDefault());
    // Alt+F4 puts the overlay away rather than breaking it.
    target.on('close', event => { if (target === win) { event.preventDefault(); hide(); } });
    // Switching to another program closes it, as it would in the game.
    target.on('blur', () => setTimeout(() => { if (target === win && visible() && !target.isFocused() && !capturing) hide({ goBack: false }); }, 250));
    loaded = target.loadFile(path.join(__dirname, 'overlay.html'));
    return loaded;
  }
  function destroy() {
    const target = win;
    win = null; loaded = null; wanted = false; preview = false;
    if (target && !target.isDestroyed()) target.destroy();
  }
  function release() {
    if (registered.overlay) globalShortcut.unregister(registered.overlay);
    if (registered.screenshot) globalShortcut.unregister(SCREENSHOT_KEY);
    registered.overlay = null; registered.screenshot = false; taken = false;
  }

  // The shortcuts are only claimed while a game is running, so they stay free the rest of the time.
  function sync() {
    const settings = preferences();
    const active = settings.overlay && playing();
    const shortcut = SHORTCUTS.includes(settings.overlayShortcut) ? settings.overlayShortcut : SHORTCUTS[0];
    if (!active) {
      release();
      if (!preview) destroy();
      return;
    }
    if (registered.overlay !== shortcut) {
      if (registered.overlay) globalShortcut.unregister(registered.overlay);
      // If another program holds the chosen shortcut, the other one stands in.
      registered.overlay = [shortcut, ...SHORTCUTS.filter(item => item !== shortcut)].find(item => globalShortcut.register(item, toggle)) || null;
      taken = registered.overlay !== shortcut;
    }
    if (settings.screenshotKey && !registered.screenshot) registered.screenshot = globalShortcut.register(SCREENSHOT_KEY, () => screenshot());
    else if (!settings.screenshotKey && registered.screenshot) { globalShortcut.unregister(SCREENSHOT_KEY); registered.screenshot = false; }
    helper.start();
    create()?.catch(error => console.warn('Could not load the overlay:', error.message));
  }

  async function show() {
    if (opening) return;
    opening = true; wanted = true;
    try {
      helper.start();
      // Asked before the overlay appears, while the game is still in front.
      const front = await helper.foreground();
      await create();
      if (!wanted || !alive()) return;
      previous = front && front.handle !== handle() ? front.handle : null;
      shownOn = displayFor(front);
      win.setBounds(shownOn.bounds);
      win.show();
      // Moving to a screen with other scaling can change the size, so it is set again.
      win.setBounds(shownOn.bounds);
      win.moveTop();
      win.focus();
      // Opened from a controller, Windows may leave the game in front; the helper hands focus over.
      if (!win.isFocused()) await helper.focus(handle());
      if (wanted && alive()) win.webContents.send('overlay-shown', mode);
    } finally { opening = false; }
  }
  // goBack is false when the person has already switched to another window themselves.
  async function hide({ goBack = true } = {}) {
    wanted = false;
    const target = win, back = previous;
    previous = null;
    if (visible()) {
      // Windows only lets the program in front hand focus on, so this happens before hiding.
      if (goBack && back) await helper.focus(back);
      if (target !== win || wanted || target.isDestroyed()) return;
      target.hide();
    }
    // The preview made without a game is thrown away so it cannot keep the app open.
    if (preview && !playing()) destroy();
  }
  function toggle() {
    if (visible()) hide(); else { mode = 'desk'; show().catch(error => console.warn('Could not open the overlay:', error.message)); }
  }
  // Opens it from the launcher or a controller, with or without a game.
  function open(wantedMode = 'desk') { mode = wantedMode; preview = true; return show(); }

  async function screenshot() {
    const game = playing();
    if (!game || capturing) return null;
    capturing = true;
    const wasVisible = visible();
    let name = null, problem = null;
    try {
      const where = wasVisible ? shownOn : displayFor(await helper.foreground());
      if (wasVisible) { win.hide(); await pause(250); }
      const sources = await desktopCapturer.getSources({ types: ['screen'], thumbnailSize: {
        width: Math.round(where.size.width * where.scaleFactor), height: Math.round(where.size.height * where.scaleFactor) } });
      const source = sources.find(item => item.display_id === String(where.id)) || sources[0];
      if (!source || source.thumbnail.isEmpty()) throw new Error('Windows did not provide a picture of the screen.');
      const folder = screenshotDir(game.account, game.id);
      fs.mkdirSync(folder, { recursive: true });
      name = new Date().toISOString().replace(/[:.]/g, '-') + '.jpg';
      fs.writeFileSync(path.join(folder, name), source.thumbnail.toJPEG(90));
    } catch (error) {
      name = null; problem = error;
    } finally {
      // Comes back as it was left, with the new picture in the list.
      if (wasVisible && wanted && alive()) { win.show(); win.focus(); win.webContents.send('overlay-refresh'); }
      capturing = false;
    }
    // Announced once the overlay is back, so the notice appears in it.
    captured(game, problem);
    return name;
  }

  return {
    SHORTCUTS, sync, open, hide, toggle, screenshot, visible,
    destroy: () => { release(); destroy(); },
    send: (channel, data) => { if (alive()) win.webContents.send(channel, data); },
    // The shortcut in use (null if none could be claimed); `taken` means the chosen one was not free.
    status: () => ({ shortcut: registered.overlay, taken })
  };
};

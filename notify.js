// Desktop pop-up notifications, shown while a game or another window is in front. They stack in
// the bottom-right corner and never take focus or clicks.
const path = require('node:path');
const { BrowserWindow, screen } = require('electron');

const WIDTH = 344, CARD = 88, MOST = 3, HEIGHT = CARD * MOST;

module.exports = function createNotifier() {
  const queue = [];
  let win = null, ready = null, active = 0;

  function close() {
    queue.length = 0;
    active = 0;
    const target = win;
    win = null; ready = null;
    if (target && !target.isDestroyed()) target.destroy();
  }

  function create() {
    win = new BrowserWindow({
      width: WIDTH, height: HEIGHT, show: false, frame: false, transparent: true, resizable: false, movable: false,
      minimizable: false, maximizable: false, fullscreenable: false, focusable: false, skipTaskbar: true, hasShadow: false,
      webPreferences: { contextIsolation: true, autoplayPolicy: 'no-user-gesture-required' }
    });
    win.setAlwaysOnTop(true, 'screen-saver');
    win.setIgnoreMouseEvents(true);
    ready = win.loadFile(path.join(__dirname, 'notify.html'));
  }

  async function pump() {
    // The window is thrown away when idle so it never keeps the launcher running.
    if (!queue.length) { if (!active) close(); return; }
    if (!win || win.isDestroyed()) create();
    const target = win;
    try {
      await ready;
      while (target === win && !target.isDestroyed() && queue.length && active < MOST) {
        const item = queue.shift();
        active++;
        const area = screen.getPrimaryDisplay().workArea;
        target.setBounds({ x: area.x + area.width - WIDTH, y: area.y + area.height - HEIGHT, width: WIDTH, height: HEIGHT });
        if (!target.isVisible()) target.showInactive();
        // Resolves when the card has left the screen.
        target.webContents.executeJavaScript('addNotice(' + JSON.stringify(item) + ')').catch(error => console.warn(error.message))
          .finally(() => { if (target === win) { active--; pump(); } });
      }
    } catch (error) {
      console.warn('Could not show a notification:', error.message);
      if (target === win) close();
    }
  }

  // items: [{ kind, heading, title, detail, icon, sound }]
  function show(items) {
    queue.push(...items);
    pump();
  }

  return { show, close };
};

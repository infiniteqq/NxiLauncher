// The overlay as used with a controller: a menu on the left and what is chosen beside it.
// Shares `data`, `painters` and the actions in overlay-page.js.
let padMode = false, padSection = 'achievements', closing = false, openedAt = 0;

sfxAllowed = () => data?.settings.uiSounds !== false && data?.settings.sound !== false;

function setPadMode(on) {
  padMode = on;
  closing = false;
  document.body.classList.toggle('pad-mode', on);
  if (on) padSection = 'achievements';
}
function padOpened() {
  openedAt = performance.now();
  sfx('open');
  select(el('pad-menu').querySelector('button'));
}
// Closing waits until every button is let go, so the press does not carry on into the game.
function closeSoon() { sfx('close'); closing = true; }

function menuItems() {
  const game = data.game;
  return [
    { id: 'resume', label: game ? 'Resume game' : 'Close menu', icon: 'play', run: closeSoon },
    { id: 'achievements', label: 'Achievements', icon: 'trophy', panel: true },
    game && { id: 'screenshot', label: 'Take screenshot', icon: 'camera', about: 'Saves a picture of the game.', run: () => attemptThen(() => api.overlayAction('screenshot')) },
    game && { id: 'screenshots', label: 'Screenshots', icon: 'games', panel: true },
    { id: 'downloads', label: 'Downloads', icon: 'down', panel: true },
    { id: 'notifications', label: 'Notifications', icon: 'bell', panel: true },
    { id: 'settings', label: 'Settings', icon: 'gear', panel: true },
    { id: 'big', label: data.bigPicture ? 'Go to Big Picture' : 'Open Big Picture', icon: 'window', about: 'Shows the launcher full screen.', run: () => attempt(() => api.overlayAction('big-picture')) },
    game && { id: 'quit', label: 'Close game', icon: 'power', about: 'Ends the game. Progress it has not saved is lost.', run: closeGame, danger: true }
  ].filter(Boolean);
}

function padSettings() {
  const volume = (change, label) => h('button', { type: 'button', class: 'btn', 'data-key': 'volume:' + change, onclick: () => attempt(() => api.overlayAction('volume', change)) }, label);
  const toggle = (key, label) => h('button', { type: 'button', class: 'btn pad-toggle', 'data-key': 'set:' + key, 'aria-pressed': String(!!data.settings[key]),
    onclick: () => attemptThen(() => api.setPreferences({ [key]: !data.settings[key] })) }, h('span', {}, label), h('b', {}, data.settings[key] ? 'On' : 'Off'));
  return [
    h('div', { class: 'pad-volume' }, h('span', {}, 'Volume'), volume('down', '− Quieter'), volume('mute', 'Mute'), volume('up', 'Louder +')),
    toggle('uiSounds', 'Controller sounds'),
    toggle('sound', 'All launcher sounds'),
    toggle('notifications', 'Notifications'),
    toggle('forceFullscreen', 'Start games in fullscreen'),
    toggle('screenshotKey', 'Ctrl+Shift+S takes a screenshot')
  ];
}

// The right-hand side. The selection stays on the same line when the contents are redrawn.
function padPanel() {
  if (!padMode || !data) return;
  const panel = el('pad-panel'), item = menuItems().find(entry => entry.id === padSection) || menuItems()[1];
  const at = panel.contains(document.activeElement) ? focusables(panel).indexOf(document.activeElement) : -1;
  const scroll = panel.scrollTop;
  el('pad-title').textContent = item.label;
  const content = !item.panel ? [h('p', { class: 'note' }, item.about || '')] : item.id === 'settings' ? padSettings() : painters[item.id]();
  panel.replaceChildren(...[content].flat(Infinity).filter(Boolean));
  // Lines of a list can be selected, which also scrolls through them.
  for (const line of panel.querySelectorAll('li')) line.tabIndex = 0;
  panel.scrollTop = scroll;
  if (at >= 0) { const items = focusables(panel); select(items[Math.min(at, items.length - 1)] || menuButton()); }
}
const menuButton = (id = padSection) => el('pad-menu').querySelector('[data-key="padmenu:' + id + '"]') || el('pad-menu').querySelector('button');

function padPaint() {
  if (!padMode || !data) return;
  const items = menuItems(), focused = document.activeElement?.dataset.key;
  if (!items.some(item => item.id === padSection)) padSection = 'achievements';
  el('pad-head').replaceChildren(h('h1', {}, data.game ? data.game.title : 'NXILauncher'),
    h('small', { id: 'pad-time' }), h('small', {}, data.user.name));
  el('pad-menu').replaceChildren(...items.map(item => h('button', { type: 'button', class: item.danger ? 'danger' : '', 'data-key': 'padmenu:' + item.id,
    'aria-current': item.id === padSection ? 'true' : null,
    onfocus: event => {
      padSection = item.id;
      for (const button of el('pad-menu').children) button.removeAttribute('aria-current');
      event.currentTarget.setAttribute('aria-current', 'true');
      padPanel();
    },
    // Choosing a section steps into it; the rest act straight away.
    onclick: () => item.panel ? select(focusables(el('pad-panel'))[0]) : item.run() }, icon(item.icon), h('span', {}, item.label))));
  const kind = pluggedPad() || 'generic';
  el('pad-hints').replaceChildren(...[['a', 'Select'], ['b', 'Back'], ['home', 'Close']].map(([button, label]) => h('span', {}, buttonGlyph(kind, button), label)));
  padPanel();
  if (focused?.startsWith('padmenu:')) select(menuButton(focused.slice(8)));
  padClock();
}
function padClock() {
  const node = document.getElementById('pad-time');
  if (!node || !data) return;
  const time = new Date().toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
  node.textContent = data.game ? time + ' · playing for ' + duration((Date.now() - data.game.started) / 1000) : time;
}
setInterval(padClock, 1000);

function padInput(name) {
  if (name === 'home') {
    // The press that opened the menu may still be on its way.
    if (performance.now() - openedAt > 800) api.controllerHome();
    return;
  }
  // The first press on the mouse screen only switches to the controller menu.
  if (!padMode) { setPadMode(true); padPaint(); return padOpened(); }
  const dialog = el('confirm');
  const direction = ['up', 'down', 'left', 'right'].includes(name) && name;
  const active = document.activeElement;
  if (dialog.open) {
    if (direction) sfx(moveFocusIn(dialog, direction) ? 'move' : 'edge');
    else if (name === 'a' && dialog.contains(active)) { sfx('select'); active.click(); }
    else if (name === 'b') { sfx('back'); dialog.close('cancel'); }
    return;
  }
  const menu = el('pad-menu'), panel = el('pad-panel');
  const inPanel = panel.contains(active);
  if (!inPanel && !menu.contains(active)) { sfx('move'); return select(menuButton()); }
  const back = () => { sfx('back'); select(menuButton()); };
  const enter = () => {
    const first = focusables(panel)[0];
    sfx(first ? 'select' : 'edge');
    select(first);
  };
  if (direction) {
    if (!inPanel && direction === 'right') return enter();
    const moved = moveFocusIn(inPanel ? panel : menu, direction);
    if (!moved && inPanel && direction === 'left') return back();
    return sfx(moved ? 'move' : 'edge');
  }
  if (name === 'a') {
    if (!inPanel && menuItems().find(item => item.id === padSection)?.panel) return enter();
    if (active.dataset.key !== 'padmenu:resume') sfx(active.matches('[aria-pressed]') ? 'toggle' : 'select');
    return active.click();
  }
  if (name === 'b') return inPanel ? back() : closeSoon();
  if (name === 'lb' || name === 'rb') {
    const buttons = [...menu.children], at = buttons.indexOf(menuButton());
    sfx('tab');
    select(buttons[(at + (name === 'lb' ? -1 : 1) + buttons.length) % buttons.length]);
  }
}

const readPads = createPadReader(() => !document.hidden && document.hasFocus(), padInput);
setInterval(() => {
  const { scroll, idle } = readPads();
  if (scroll && padMode) el('pad-panel').scrollBy(0, scroll * 22);
  if (closing && idle) { closing = false; back(); }
}, 30);
addEventListener('keydown', event => {
  const name = { ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right' }[event.key];
  if (padMode && name) { event.preventDefault(); padInput(name); }
});

// The first drawing waits until both overlay scripts are in place.
load().then(() => document.body.classList.add('shown'));

// Game controllers, moving the selection around the screen, and the on-screen keyboard.
// Controllers are read by gamepad.js.
// kind: what was used last, for the button hints. plugged: the connected controller, if any.
const pad = { kind: 'keyboard', plugged: null };
const desktopIcon = el('big-toggle').querySelector('svg');

const glyph = button => buttonGlyph(pad.kind, button);
// Shows the connected controller's logo wherever there is a place for it.
function watchPlugged() {
  const kinds = [...navigator.getGamepads()].filter(device => device?.connected).map(device => padKind(device.id));
  const kind = kinds.includes(pad.kind) ? pad.kind : kinds[0] || null;
  if (kind === pad.plugged) return;
  const before = pad.plugged;
  pad.plugged = kind;
  pad.kind = kind || 'keyboard';
  const button = el('big-toggle');
  button.querySelector('svg').replaceWith(kind ? padLogo(kind) : desktopIcon);
  button.title = (kind ? PAD_NAMES[kind] + ' connected. ' : '') + 'Big Picture mode (F11)';
  introController(kind);
  if (!before) announce([{ kind: 'controller', pad: kind, heading: 'Controller', title: PAD_NAMES[kind] + ' connected',
    detail: state.big ? 'Ready to play.' : 'Press ' + GLYPHS[kind].start + ' for Big Picture.' }]);
  else if (!kind) toast('Controller disconnected');
  if (state.big) render();
}
function setPadKind(kind) {
  if (pad.kind === kind) return;
  pad.kind = kind;
  if (state.big) render();
}

/* ---------- moving the selection ---------- */

const topDialog = () => [...document.querySelectorAll('dialog[open]')].at(-1) || null;
const isTextField = node => !!node && (node.tagName === 'TEXTAREA' || (node.tagName === 'INPUT' && !['checkbox', 'radio', 'range', 'file', 'button', 'submit'].includes(node.type)));
function scopeNow() {
  return topDialog() || el(state.user && state.big ? 'big' : 'content');
}
// Returns false when there is nothing further that way.
const moveFocus = direction => moveFocusIn(scopeNow(), direction);
const DIRECTIONS = ['up', 'down', 'left', 'right'];
const moveWithSound = direction => sfx(moveFocus(direction) ? 'move' : 'edge');

// Controller sounds follow their own switch and the one for all sounds.
sfxAllowed = () => (state.settings.uiSounds ?? state.boot?.uiSounds) !== false && (state.settings.sound ?? state.boot?.sound) !== false;
function activate() {
  const scope = scopeNow(), node = document.activeElement;
  if (!focusables(scope).includes(node)) { sfx('move'); return select(defaultChoice(scope)); }
  if (isTextField(node)) { sfx('open'); return openKeyboard(node); }
  sfx(node.matches('[aria-pressed]') ? 'toggle' : 'select');
  node.click();
}

/* ---------- on-screen keyboard ---------- */

const KEY_PAGES = {
  letters: ['1234567890', 'qwertyuiop', 'asdfghjkl', 'zxcvbnm'],
  symbols: ['!@#$%^&*()', '-_=+[]{}\\|', ';:\'",.<>/?', '`~']
};
let keyboard = null;

function openKeyboard(input) {
  keyboard = { input, shift: false, page: 'letters', reveal: false };
  paintKeyboard();
  el('osk').showModal();
  select(el('osk').querySelector('[data-key="key:q"]'));
}
function keyboardText() {
  const { input, reveal } = keyboard;
  return input.type === 'password' && !reveal ? '•'.repeat(input.value.length) : input.value;
}
function enterText(value) {
  const { input } = keyboard;
  if (input.maxLength >= 0 && input.value.length + value.length > input.maxLength) return;
  input.value += value;
  changedText();
}
function eraseText() {
  keyboard.input.value = Array.from(keyboard.input.value).slice(0, -1).join('');
  changedText();
}
function changedText() {
  keyboard.input.dispatchEvent(new Event('input', { bubbles: true }));
  el('osk').querySelector('output').textContent = keyboardText();
}
function finishKeyboard() {
  const { input } = keyboard;
  el('osk').close();
  // Move on to the next box, or to the form's button after the last one.
  if (!input.isConnected || !input.form) return;
  const fields = [...input.form.querySelectorAll('input, textarea')].filter(isTextField);
  select(fields[fields.indexOf(input) + 1] || input.form.querySelector('button:not([type=button])'));
}
function paintKeyboard() {
  const dialog = el('osk'), { input, shift, page, reveal } = keyboard;
  const focused = document.activeElement?.dataset.key;
  const label = input.closest('label')?.querySelector('span')?.textContent || input.getAttribute('aria-label') || 'Type';
  const key = (text, name, run, wide) => h('button', { type: 'button', class: 'key' + (wide ? ' wide' : ''), 'data-key': name, onclick: run }, text);
  const again = change => () => { Object.assign(keyboard, change); paintKeyboard(); };
  dialog.replaceChildren(
    h('div', { class: 'osk-head' }, h('span', {}, label), h('output', { 'aria-live': 'off' }, keyboardText())),
    ...KEY_PAGES[page].map(row => h('div', { class: 'key-row' }, Array.from(row, character => {
      const shown = shift ? character.toUpperCase() : character;
      return key(shown, 'key:' + character, () => enterText(shown));
    }))),
    h('div', { class: 'key-row' },
      key(shift ? 'abc' : 'Shift', 'key:shift', again({ shift: !shift }), true),
      key(page === 'letters' ? '#+=' : 'ABC', 'key:page', again({ page: page === 'letters' ? 'symbols' : 'letters' }), true),
      key('Space', 'key:space', () => enterText(' '), true),
      key('Delete', 'key:delete', eraseText, true),
      input.type === 'password' && key(reveal ? 'Hide' : 'Show', 'key:reveal', again({ reveal: !reveal }), true),
      h('button', { type: 'button', class: 'key wide done', 'data-key': 'key:done', onclick: finishKeyboard }, 'Done')),
    h('div', { class: 'hints' }, [['x', 'Delete'], ['y', 'Space'], ['lb', 'Shift'], ['rb', 'Symbols'], ['start', 'Done'], ['b', 'Close']]
      .map(([button, text]) => h('span', {}, glyph(button), text))));
  if (focused) dialog.querySelector('[data-key="' + CSS.escape(focused) + '"]')?.focus();
}
function keyboardButton(name) {
  const actions = {
    b: () => el('osk').close(), x: eraseText, y: () => enterText(' '), start: finishKeyboard,
    lb: () => { keyboard.shift = !keyboard.shift; paintKeyboard(); },
    rb: () => { keyboard.page = keyboard.page === 'letters' ? 'symbols' : 'letters'; paintKeyboard(); }
  };
  if (name === 'a') {
    const node = document.activeElement;
    if (!el('osk').contains(node)) return select(defaultChoice(el('osk')));
    sfx('key');
    return node.click();
  }
  if (!actions[name]) return DIRECTIONS.includes(name) && moveWithSound(name);
  sfx({ b: 'close', start: 'select', lb: 'toggle', rb: 'toggle' }[name] || 'key');
  actions[name]();
}
// A real keyboard types straight into the on-screen one.
el('osk').onkeydown = event => {
  if (event.ctrlKey || event.altKey || event.metaKey) return;
  const direction = { ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right' }[event.key];
  if (direction) moveWithSound(direction);
  else if (event.key.length === 1) enterText(event.key);
  else if (event.key === 'Backspace') eraseText();
  else return;
  event.preventDefault();
};

/* ---------- input ---------- */

function padPress(name) {
  document.body.classList.add('pad');
  if (introRunning()) return endIntro();
  // The Home button opens the controller menu over whatever is on screen.
  if (name === 'home') return api.controllerHome().catch(error => console.error(error));
  const dialog = topDialog();
  if (dialog === el('osk')) return keyboardButton(name);
  // Outside Big Picture the controller only opens it.
  if (!state.big) { if (name === 'start' && !dialog) { sfx('open'); setBigPicture(true); } return; }
  if (DIRECTIONS.includes(name)) return moveWithSound(name);
  if (name === 'a') return activate();
  if (name === 'b') { sfx('back'); return dialog ? dialog.close('cancel') : bigBack(); }
  if (name === 'start') {
    if (dialog === el('big-menu')) { sfx('close'); return dialog.close(); }
    if (!dialog) { sfx('open'); openBigMenu(); }
    return;
  }
  if (dialog || !state.user) return;
  if (name === 'x') { sfx('select'); bigQuickAction(); }
  else if (name === 'y') { sfx('open'); bigSearch(); }
  else if (name === 'lb' || name === 'rb') { sfx('tab'); bigTab(name === 'lb' ? -1 : 1); }
}

const readPads = createPadReader(
  // While a game or another window is in front, its controller input is none of our business.
  () => document.hasFocus() && !document.hidden,
  (name, id) => { setPadKind(padKind(id)); padPress(name); });
function readControllers() {
  watchPlugged();
  const { scroll } = readPads();
  if (scroll && state.big) {
    const area = topDialog() || el(state.user ? 'big-main' : 'content');
    area?.scrollBy(0, scroll * 22);
  }
}

function bigKey(event) {
  if (event.key === 'F11') { event.preventDefault(); setBigPicture(!state.big); return; }
  const dialog = topDialog();
  if (!state.big || dialog === el('osk') || event.ctrlKey || event.altKey || event.metaKey) return;
  const typing = isTextField(document.activeElement);
  const direction = { ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right' }[event.key];
  if (direction) {
    if (typing && (direction === 'left' || direction === 'right')) return;
    event.preventDefault();
    return moveWithSound(direction);
  }
  if (event.key === 'Enter' && !typing && document.activeElement?.matches('button')) sfx('select');
  if (dialog) { if (event.key === 'Escape') sfx('close'); return; } // Escape closes dialogs by itself.
  if (event.key === 'Escape') { event.preventDefault(); sfx('back'); return bigBack(); }
  if (typing || !state.user) return;
  const key = event.key.toLowerCase();
  const run = { q: () => bigTab(-1), e: () => bigTab(1), x: bigQuickAction, f: bigSearch, m: openBigMenu }[key];
  if (run) { event.preventDefault(); setPadKind('keyboard'); sfx(key === 'q' || key === 'e' ? 'tab' : key === 'x' ? 'select' : 'open'); run(); }
}

function startController() {
  addEventListener('keydown', bigKey);
  addEventListener('mousemove', () => document.body.classList.remove('pad'));
  setInterval(readControllers, 30);
}

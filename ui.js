// Small building blocks shared by every screen.
const el = id => document.getElementById(id);

const ICONS = {
  play: 'M8 5v14l11-7z',
  down: 'M12 3v12m-5-5 5 5 5-5M4 20h16',
  gear: 'M12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6ZM10.3 3h3.4l.5 2.6 1.7 1 2.5-.9 1.7 3-2 1.7v2l2 1.7-1.7 3-2.5-.9-1.7 1-.5 2.8h-3.4l-.5-2.8-1.7-1-2.5.9-1.7-3 2-1.7v-2l-2-1.7 1.7-3 2.5.9 1.7-1Z',
  home: 'M4 11 12 4l8 7M6 10v10h12V10',
  left: 'M15 5l-7 7 7 7',
  right: 'M9 5l7 7-7 7',
  caret: 'M7 10l5 5 5-5',
  search: 'M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14Zm9 16-4-4',
  pause: 'M7 5h3v14H7zM14 5h3v14h-3z',
  top: 'M5 5h14M12 20V9m-5 5 5-5 5 5',
  close: 'M6 6l12 12M18 6 6 18',
  camera: 'M4 8h3l2-3h6l2 3h3v11H4zM12 10a3.5 3.5 0 1 0 0 7 3.5 3.5 0 0 0 0-7Z',
  trophy: 'M8 4h8v6a4 4 0 0 1-8 0zM8 6H4.500v1.500A3.500 3.500 0 0 0 8 11m8-5h3.500v1.500A3.500 3.500 0 0 1 16 11m-4 3v3m-4 3h8l-1-3H9z',
  clock: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18Zm0 4v5l3.500 2',
  calendar: 'M4 6h16v14H4zM4 10h16M8 3v5m8-5v5',
  star: 'M12 3.500l2.600 5.400 5.900.800-4.300 4.100 1.100 5.800-5.300-2.900-5.300 2.900 1.100-5.800-4.300-4.100 5.900-.800z',
  user: 'M12 4a4 4 0 1 0 0 8 4 4 0 0 0 0-8ZM4.500 20c1-4 4-6 7.500-6s6.500 2 7.500 6',
  games: 'M5 4h4v16H5zM11 4h4v16h-4zM16.500 5l3.500-1 2.500 14.500-3.500 1z',
  bell: 'M6 17V11a6 6 0 0 1 12 0v6l2 2H4zM10 21h4',
  note: 'M5 4h14v11l-5 5H5zM14 20v-5h5M8 9h8m-8 4h4',
  phone: 'M8 3h8a1 1 0 0 1 1 1v16a1 1 0 0 1-1 1H8a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1ZM11 18h2',
  window: 'M4 5h16v14H4zM4 9h16',
  power: 'M12 3v8M7 6a8 8 0 1 0 10 0'
};

function h(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [name, value] of Object.entries(props)) {
    if (value == null || (value === false && name !== 'spellcheck')) continue;
    if (name === 'class') node.className = value;
    else if (name.startsWith('on')) node[name] = value;
    else if (name in node) node[name] = value;
    else node.setAttribute(name, value);
  }
  node.append(...children.flat(Infinity).filter(child => child != null && child !== false && child !== ''));
  return node;
}
function icon(name) {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg'), path = document.createElementNS(ns, 'path');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  svg.classList.add('icon');
  if (name === 'play' || name === 'pause') svg.classList.add('solid');
  path.setAttribute('d', ICONS[name]);
  svg.append(path);
  return svg;
}

function message(error) {
  return String(error.message || error).replace(/^Error invoking remote method '[^']+': (?:Error: )?/, '');
}
function size(value) {
  if (!Number.isFinite(value)) return '—';
  const units = ['B','KB','MB','GB','TB'];
  let i = 0;
  while (value >= 1024 && i < units.length - 1) { value /= 1024; i++; }
  return value.toFixed(i === 0 || value >= 100 ? 0 : 1) + ' ' + units[i];
}
const rate = value => Number.isFinite(value) ? size(value) + '/s' : '—';
function playTime(seconds) {
  if (!seconds) return 'None yet';
  if (seconds < 60) return 'Under a minute';
  if (seconds < 3600) { const m = Math.floor(seconds / 60); return m + (m === 1 ? ' minute' : ' minutes'); }
  return (seconds / 3600).toFixed(1) + ' hours';
}
function day(time) {
  if (!time) return 'Never';
  const date = new Date(time), today = new Date();
  if (date.toDateString() === today.toDateString()) return 'Today';
  return date.toLocaleDateString(undefined, { dateStyle: 'medium' });
}

function showToast(note, time) {
  const box = el('toasts');
  box.append(note);
  // Re-showing keeps toasts above an open dialog.
  if (box.matches(':popover-open')) box.hidePopover();
  box.showPopover();
  setTimeout(() => { note.remove(); if (!box.children.length && box.matches(':popover-open')) box.hidePopover(); }, time);
}
function toast(text, kind = 'ok') {
  showToast(h('div', { class: 'toast ' + kind }, text), kind === 'error' ? 7000 : 3500);
}
async function attempt(task, success) {
  try { await task(); if (success) toast(success); return true; }
  catch (error) { toast(message(error), 'error'); return false; }
}

function ask(title, text, ok, danger) {
  const dialog = el('confirm');
  el('confirm-title').textContent = title;
  el('confirm-text').textContent = text;
  el('confirm-ok').textContent = ok;
  el('confirm-ok').className = 'btn ' + (danger ? 'red' : 'blue');
  dialog.returnValue = '';
  dialog.showModal();
  return new Promise(resolve => { dialog.onclose = () => resolve(dialog.returnValue === 'ok'); });
}

let menuAnchor = null;
function openMenu(anchor, items) {
  const menu = el('menu');
  menuAnchor = anchor;
  menu.replaceChildren(...items.map(([label, run, kind]) =>
    h('button', { type: 'button', role: 'menuitem', class: kind || '', onclick: () => { closeMenu(); run(); } }, label)));
  menu.hidden = false;
  const box = anchor.getBoundingClientRect();
  menu.style.left = Math.max(8, box.right - menu.offsetWidth) + 'px';
  const below = box.bottom + 4;
  menu.style.top = (below + menu.offsetHeight > innerHeight - 8 ? box.top - menu.offsetHeight - 4 : below) + 'px';
  menu.firstElementChild.focus();
}
function closeMenu(restore) {
  const menu = el('menu');
  if (menu.hidden) return;
  menu.hidden = true;
  if (restore && menuAnchor?.isConnected) menuAnchor.focus();
}
// The notification pop-up shares this file but has no menu.
if (el('menu')) {
  document.addEventListener('pointerdown', event => {
    if (!el('menu').contains(event.target) && !menuAnchor?.contains(event.target)) closeMenu();
  });
  el('menu').onkeydown = event => {
    const items = [...el('menu').children], at = items.indexOf(document.activeElement);
    if (event.key === 'Escape' || event.key === 'Tab') { event.preventDefault(); closeMenu(true); }
    else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      items[(at + (event.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length].focus();
    }
  };
}

// A negative value means progress is not known.
function progressBar(p) {
  const bar = h('span', { class: 'bar', role: 'progressbar', 'aria-valuemin': 0, 'aria-valuemax': 100 }, h('i'));
  setBar(bar, p);
  return bar;
}
function setBar(bar, p) {
  const known = Number.isFinite(p) && p >= 0;
  bar.classList.toggle('unknown', !known);
  bar.firstElementChild.style.width = known ? Math.min(100, p * 100) + '%' : '';
  if (known) bar.setAttribute('aria-valuenow', Math.floor(p * 100)); else bar.removeAttribute('aria-valuenow');
}

const ACHIEVEMENT_ICONS = { account: 'user', avatar: 'camera', games: 'games', installs: 'down', launches: 'play', played: 'games', playtime: 'clock', days: 'calendar', event: 'star', manual: 'trophy' };
function medal(item) {
  return h('span', { class: 'medal' + (item.unlockedAt ? ' earned' : ''), title: item.name + ' – ' + item.description },
    icon(ACHIEVEMENT_ICONS[item.type] || 'trophy'));
}
// Short sounds made here so no sound files are needed: a rising chime for achievements and a soft
// two-note pop for everything else.
function chime(kind = 'achievement') {
  const audio = new AudioContext();
  const notes = kind === 'achievement' ? [[659.25, 0], [987.77, .11], [1318.5, .22]] : [[587.33, 0], [880, .08]];
  for (const [pitch, delay] of notes) {
    const tone = audio.createOscillator(), volume = audio.createGain(), start = audio.currentTime + delay;
    tone.frequency.value = pitch;
    volume.gain.setValueAtTime(0, start);
    volume.gain.linearRampToValueAtTime(kind === 'achievement' ? .12 : .08, start + .02);
    volume.gain.exponentialRampToValueAtTime(.001, start + .5);
    tone.connect(volume).connect(audio.destination);
    tone.start(start); tone.stop(start + .55);
  }
  setTimeout(() => audio.close(), 1200);
}
const NOTICE_MS = 6000;
const NOTICE_KINDS = ['achievement', 'download', 'error', 'info', 'controller'];
// A notification card, the same in the launcher, the overlay and the desktop pop-up.
// item: { kind, heading, title, detail, icon }
function noticeCard(item) {
  const name = ACHIEVEMENT_ICONS[item.icon] || (Object.hasOwn(ICONS, item.icon) ? item.icon : 'trophy');
  return h('div', { class: 'notice ' + (NOTICE_KINDS.includes(item.kind) ? item.kind : 'info'), role: 'status' },
    h('span', { class: 'notice-art', 'aria-hidden': 'true' }, item.pad ? padLogo(item.pad) : icon(name)),
    h('div', { class: 'notice-text' }, h('small', {}, item.heading), h('strong', {}, item.title), h('span', {}, item.detail)));
}
// Notifications inside the launcher or the overlay.
function announce(items) {
  for (const item of items) showToast(noticeCard(item), NOTICE_MS);
  const loud = items.find(item => item.sound);
  if (loud) chime(loud.kind);
}

// Draws a QR code given as rows of 0 and 1, with the quiet border scanners need.
function drawQr(canvas, rows) {
  const cells = rows.length + 8, scale = Math.max(2, Math.floor(640 / cells));
  canvas.width = canvas.height = cells * scale;
  const g = canvas.getContext('2d');
  g.fillStyle = '#fff';
  g.fillRect(0, 0, canvas.width, canvas.height);
  g.fillStyle = '#0b0d14';
  rows.forEach((row, y) => {
    for (let x = 0; x < row.length; x++) if (row[x] === '1') g.fillRect((x + 4) * scale, (y + 4) * scale, scale, scale);
  });
}

function when(time) {
  const minutes = Math.floor((Date.now() - time) / 60000);
  if (minutes < 1) return 'Just now';
  if (minutes < 60) return minutes + ' min ago';
  if (minutes < 24 * 60) return Math.floor(minutes / 60) + ' h ago';
  return day(time);
}
// One entry in a notification list, used here and in the overlay.
function noticeRow(item) {
  const name = ACHIEVEMENT_ICONS[item.icon] || (Object.hasOwn(ICONS, item.icon) ? item.icon : 'trophy');
  return h('li', { class: 'notice-row ' + item.kind + (item.read ? '' : ' unread') },
    h('span', { class: 'notice-art', 'aria-hidden': 'true' }, icon(name)),
    h('div', {}, h('small', {}, item.heading), h('strong', {}, item.title), h('span', {}, item.detail), h('time', {}, when(item.at))));
}

/* ---------- moving the selection with arrows or a controller ---------- */

function focusables(scope) {
  return [...scope.querySelectorAll('button:not(:disabled), input:not(:disabled), textarea:not(:disabled), [tabindex="0"]')]
    .filter(node => node.getClientRects().length > 0);
}
function select(node) {
  if (!node) return;
  node.focus({ preventScroll: true });
  node.scrollIntoView({ block: 'nearest', inline: 'nearest' });
}
function defaultChoice(scope) {
  const items = focusables(scope);
  return items.find(node => node.hasAttribute('data-autofocus')) || items[0];
}
// Picks the closest control in the pressed direction, staying in the same row for left and right.
// Returns false when there is nothing further that way.
function moveFocusIn(scope, direction) {
  const items = focusables(scope), current = document.activeElement;
  if (!items.includes(current)) { select(defaultChoice(scope)); return items.length > 0; }
  const from = current.getBoundingClientRect();
  const horizontal = direction === 'left' || direction === 'right';
  const sign = direction === 'right' || direction === 'down' ? 1 : -1;
  let best = null, bestScore = Infinity;
  for (const item of items) {
    if (item === current) continue;
    const to = item.getBoundingClientRect();
    const dx = (to.left + to.width / 2) - (from.left + from.width / 2);
    const dy = (to.top + to.height / 2) - (from.top + from.height / 2);
    let score;
    if (horizontal) {
      if (Math.min(from.bottom, to.bottom) - Math.max(from.top, to.top) <= 0 || dx * sign <= 1) continue;
      score = Math.abs(dx);
    } else {
      const gap = sign > 0 ? to.top - from.bottom : from.top - to.bottom;
      if (dy * sign <= 1 || gap < -Math.min(from.height, to.height) / 2) continue;
      const aside = Math.max(0, to.left - from.right, from.left - to.right);
      score = Math.max(0, gap) * 10 + aside * 2 + Math.abs(dx) * .1;
    }
    if (score < bestScore) { best = item; bestScore = score; }
  }
  select(best);
  return !!best;
}

function emptyState(title, text, action) {
  return h('div', { class: 'empty' }, h('h2', {}, title), h('p', {}, text), action);
}

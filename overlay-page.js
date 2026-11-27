// The in-game overlay: a summary of the game, a dock and windows that can be moved around.
// Uses ui.js. Everything is asked from the launcher each time the overlay opens.
let data = null, queue = [];

const attemptThen = task => attempt(async () => { await task(); await load(); });

/* ---------- windows ---------- */

const WINDOWS = {
  achievements: { title: 'Achievements', icon: 'trophy', width: 400, x: 24, open: true },
  notes: { title: 'Notes', icon: 'note', width: 380, x: 448, open: true },
  screenshots: { title: 'Screenshots', icon: 'camera', width: 420, x: 852, open: false },
  downloads: { title: 'Downloads', icon: 'down', width: 380, x: 852, below: true, open: false },
  notifications: { title: 'Notifications', icon: 'bell', width: 360, x: 852, open: true },
  settings: { title: 'Settings', icon: 'gear', width: 360, x: 448, below: true, open: false }
};
// Where each window was left. Only a convenience, so a broken value is simply ignored.
let layout = {};
try { layout = JSON.parse(localStorage.getItem('overlay-layout')) || {}; } catch {}
const keep = () => { try { localStorage.setItem('overlay-layout', JSON.stringify(layout)); } catch {} };
const frames = {};
let front = 10;

for (const [name, spec] of Object.entries(WINDOWS)) {
  layout[name] = { open: spec.open, ...layout[name] };
  const body = h('div', { class: 'ov-body' });
  const bar = h('header', {}, icon(spec.icon), h('h2', {}, spec.title),
    h('button', { type: 'button', 'aria-label': 'Close ' + spec.title, onclick: () => toggleWindow(name, false) }, icon('close')));
  const frame = h('section', { class: 'ov-window ' + name, 'aria-label': spec.title }, bar, body);
  frame.style.width = spec.width + 'px';
  frame.addEventListener('pointerdown', () => { frame.style.zIndex = ++front; });
  bar.onpointerdown = event => {
    if (event.target.closest('button')) return;
    const startX = event.clientX - frame.offsetLeft, startY = event.clientY - frame.offsetTop;
    bar.setPointerCapture(event.pointerId);
    bar.onpointermove = move => { Object.assign(layout[name], { x: move.clientX - startX, y: move.clientY - startY }); place(name); };
    bar.onpointerup = bar.onpointercancel = () => { bar.onpointermove = null; keep(); };
  };
  frames[name] = { frame, body };
  el('windows').append(frame);
}
// Where a window goes until it is moved: side by side, or stacked on a narrow screen.
function home(name) {
  const top = Math.max(150, el('summary').getBoundingClientRect().bottom + 16);
  if (name !== 'notifications') return { x: WINDOWS[name].x, y: WINDOWS[name].below ? top + 400 : top };
  return innerWidth >= 1240 ? { x: innerWidth - WINDOWS[name].width - 24, y: top } : { x: 448, y: top + 420 };
}
// Keeps every window within reach, whatever screen it was last moved on.
function place(name) {
  const { frame } = frames[name], spot = layout[name];
  frame.hidden = !spot.open;
  if (!spot.open) return;
  const wanted = Number.isFinite(spot.x) ? spot : home(name);
  const x = Math.max(8, Math.min(wanted.x, innerWidth - frame.offsetWidth - 8));
  const y = Math.max(64, Math.min(wanted.y, innerHeight - 190));
  frame.style.left = x + 'px';
  frame.style.top = y + 'px';
  frame.style.maxHeight = Math.max(110, innerHeight - y - 96) + 'px';
}
function toggleWindow(name, open = !layout[name].open) {
  layout[name].open = open;
  keep(); place(name);
  if (open) { frames[name].frame.style.zIndex = ++front; paint(name); }
  paintDock();
}

/* ---------- notes ---------- */

const note = h('textarea', { maxlength: 20000, placeholder: 'Write down codes, plans, anything you want to remember…', 'aria-label': 'Notes for this game' });
const noteState = h('small', { class: 'note' }, 'Saved automatically');
let noteKey = null, noteTimer = null, noteDirty = false;
async function saveNote() {
  clearTimeout(noteTimer);
  if (!noteDirty) return;
  noteDirty = false;
  const ok = await attempt(() => api.overlayNote(noteKey, note.value));
  if (!ok) noteDirty = true;
  noteState.textContent = ok ? 'Saved' : 'Not saved';
}
note.oninput = () => {
  noteDirty = true; noteState.textContent = 'Saving…';
  clearTimeout(noteTimer); noteTimer = setTimeout(saveNote, 500);
};
note.onblur = saveNote;
frames.notes.body.append(note, noteState);

/* ---------- contents ---------- */

const empty = text => h('p', { class: 'note' }, text);
const painters = {
  achievements() {
    const list = [...data.achievements].sort((a, b) => (b.unlockedAt || 0) - (a.unlockedAt || 0));
    return list.length ? h('ul', { class: 'ov-list' }, list.map(item => h('li', { class: item.unlockedAt ? 'earned' : '' },
      medal(item),
      h('div', {}, h('strong', {}, item.name), h('span', {}, item.description),
        item.unlockedAt ? h('small', {}, 'Unlocked ' + day(item.unlockedAt)) : item.target > 1 && progressBar(item.value / item.target)),
      h('b', {}, item.points + ' XP')))) : empty('No achievements here yet.');
  },
  screenshots() {
    if (!data.game) return empty('Start a game to take screenshots of it.');
    const { count, latest } = data.screenshots;
    return [
      h('div', { class: 'row' },
        h('button', { type: 'button', class: 'btn blue', onclick: () => attemptThen(() => api.overlayAction('screenshot')) }, icon('camera'), 'Take screenshot'),
        h('button', { type: 'button', class: 'btn', onclick: () => attempt(() => api.overlayAction('screenshot-folder')) }, 'Open folder')),
      latest.length ? h('div', { class: 'shots' }, latest.map(shot =>
        h('button', { type: 'button', 'aria-label': 'Open screenshot', onclick: () => attempt(() => api.overlayAction('screenshot-open', shot.name)) },
          h('img', { src: shot.image, alt: '' })))) : empty('No screenshots yet. Press Ctrl+Shift+S while playing.'),
      count > latest.length && empty('Showing the newest ' + latest.length + ' of ' + count + '.')
    ];
  },
  downloads() {
    if (!queue.length) return empty('Nothing is downloading.');
    return h('ul', { class: 'ov-list' }, queue.map(job => {
      const fraction = job.state === 'installing' ? -1 : job.total ? job.received / job.total : job.state === 'active' ? -1 : 0;
      const control = job.state === 'paused' ? ['play', 'resume', 'Resume'] : job.state !== 'installing' ? ['pause', 'pause', 'Pause'] : null;
      return h('li', {},
        h('div', {}, h('strong', {}, job.title), progressBar(fraction),
          h('small', {}, [job.label, job.total && size(job.received) + ' of ' + size(job.total), job.state === 'active' && job.rate && rate(job.rate)].filter(Boolean).join(' · '))),
        control && h('button', { type: 'button', class: 'btn square', 'aria-label': control[2], onclick: () => attemptThen(() => api.downloadAction(control[1], job.id)) }, icon(control[0])));
    }));
  },
  notifications() {
    if (!data.notices.length) return empty('Nothing yet.');
    return [
      h('button', { type: 'button', class: 'link', onclick: () => attemptThen(() => api.clearNotices()) }, 'Clear all'),
      h('ul', {}, data.notices.slice(0, 20).map(noticeRow))
    ];
  },
  settings() {
    const check = (key, label) => {
      const box = h('input', { type: 'checkbox', checked: data.settings[key] });
      box.onchange = () => attemptThen(() => api.setPreferences({ [key]: box.checked }));
      return h('label', { class: 'check' }, box, h('span', {}, label));
    };
    return [check('notifications', 'Show notifications'), check('sound', 'Notification sound'), check('screenshotKey', 'Ctrl+Shift+S takes a screenshot'),
      empty('The overlay opens with ' + data.shortcut + '. Change it in the launcher’s Settings.')];
  }
};
function paint(name) {
  if (!data || !painters[name] || !layout[name].open) return;
  const { body } = frames[name], scroll = body.scrollTop;
  body.replaceChildren(...[painters[name]()].flat().filter(Boolean));
  body.scrollTop = scroll;
}

/* ---------- summary and dock ---------- */

const duration = seconds => {
  const s = Math.max(0, Math.floor(seconds));
  return Math.floor(s / 3600) + ':' + String(Math.floor(s / 60) % 60).padStart(2, '0') + ':' + String(s % 60).padStart(2, '0');
};
const sessionTime = h('strong', {}), totalTime = h('strong', {});
function tick() {
  const now = new Date();
  el('clock').textContent = now.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
  el('today').textContent = now.toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' });
  if (!data?.game) return;
  sessionTime.textContent = duration((now - data.game.started) / 1000);
  totalTime.textContent = playTime(data.game.total + (now - data.game.at) / 1000);
}
function paintSummary() {
  const { game, achievements, user } = data;
  const earned = achievements.filter(item => item.unlockedAt).length;
  const stat = (label, value) => h('div', { class: 'ov-stat' }, h('small', {}, label), value);
  el('summary').replaceChildren(
    h('div', { class: 'ov-who' }, avatar(user), h('div', {}, h('h1', {}, game ? game.title : 'No game running'),
      h('small', {}, game ? 'Playing as ' + user.name : 'This is a preview of the overlay.'))),
    ...(game ? [stat('This session', sessionTime), stat('Total play time', totalTime)] : []),
    stat(game ? 'Achievements' : 'Launcher achievements', h('div', { class: 'ov-progress' }, h('strong', {}, earned + ' / ' + achievements.length),
      progressBar(achievements.length ? earned / achievements.length : 0))));
  tick();
}
function paintDock() {
  const action = (name, label, run, kind = '') => h('button', { type: 'button', class: kind, 'data-key': 'dock:' + label, onclick: run }, icon(name), h('span', {}, label));
  const focused = document.activeElement?.dataset.key;
  el('dock').replaceChildren(...[
    Object.entries(WINDOWS).map(([name, spec]) => {
      const button = action(spec.icon, spec.title, () => toggleWindow(name));
      button.setAttribute('aria-pressed', String(layout[name].open));
      return button;
    }),
    h('i', { 'aria-hidden': 'true' }),
    data?.game && action('camera', 'Screenshot', () => attemptThen(() => api.overlayAction('screenshot'))),
    action('window', 'Launcher', () => attempt(() => api.overlayAction('launcher'))),
    data?.game && action('power', 'Close game', closeGame, 'danger')
  ].flat().filter(Boolean));
  if (focused) el('dock').querySelector('[data-key="' + CSS.escape(focused) + '"]')?.focus();
}
async function closeGame() {
  const game = data.game;
  if (await ask('Close ' + game.title + '?', 'The game is ended right away, so progress it has not saved will be lost.', 'Close game', true))
    await attempt(() => api.overlayAction('stop-game', game.id));
}

/* ---------- loading ---------- */

let loading = 0;
async function load() {
  const request = ++loading;
  let next;
  try { next = await api.overlayData(); }
  catch (error) { toast(message(error), 'error'); return; }
  if (request !== loading) return; // A newer answer is on its way.
  if (noteKey !== null && next.noteKey !== noteKey) await saveNote();
  data = next; queue = data.downloads;
  // Never overwrite a note that is being typed.
  if (data.noteKey !== noteKey || (!noteDirty && document.activeElement !== note)) note.value = data.note;
  noteKey = data.noteKey;
  // Without a game the shortcut is not claimed, so only Escape closes the preview.
  el('back-key').textContent = data.game ? data.shortcut : 'Esc';
  el('back').firstChild.textContent = data.game ? 'Back to game ' : 'Close ';
  paintSummary(); paintDock();
  for (const name of Object.keys(WINDOWS)) { place(name); paint(name); }
  padPaint();
}

const back = async () => { await saveNote(); await attempt(() => api.overlayAction('close')); };
el('back').onclick = back;
addEventListener('keydown', event => { if (event.key === 'Escape' && !el('confirm').open) { event.preventDefault(); back(); } });
addEventListener('blur', saveNote);
addEventListener('resize', () => Object.keys(WINDOWS).forEach(place));
api.onOverlayShown(async mode => {
  document.body.classList.remove('shown');
  setPadMode(mode === 'pad');
  await load();
  document.body.classList.add('shown');
  if (padMode) padOpened(); else el('back').focus();
});
api.onOverlayRefresh(() => { if (!document.hidden) load(); });
api.onOverlayNotices(announce);
api.onDownloads(snapshot => { queue = snapshot.queue; paint('downloads'); if (padSection === 'downloads') padPanel(); });
setInterval(tick, 1000);

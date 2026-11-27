// The notification list, and the settings panels for the overlay and the phone app.
// Uses ui.js, auth.js and `state` from renderer.js.

/* ---------- notification list ---------- */

let noticeItems = [];

async function loadNotices() {
  const user = state.user?.id;
  if (!user) return;
  const items = await api.notices().catch(error => { console.error(error); return null; });
  if (!items || state.user?.id !== user) return;
  noticeItems = items;
  const unread = items.filter(item => !item.read).length;
  el('bell').hidden = false;
  el('bell-count').hidden = !unread;
  el('bell-count').textContent = unread > 9 ? '9+' : unread;
  el('bell').setAttribute('aria-label', unread ? 'Notifications, ' + unread + ' new' : 'Notifications');
  if (!el('notices').hidden) paintNotices();
}
function paintNotices() {
  const focused = el('notices').contains(document.activeElement);
  el('notices').replaceChildren(
    h('header', {}, h('h2', {}, 'Notifications'),
      noticeItems.length > 0 && h('button', { type: 'button', class: 'link', onclick: () => attempt(() => api.clearNotices()) }, 'Clear all')),
    noticeItems.length ? h('ul', {}, noticeItems.map(noticeRow)) : h('p', { class: 'note' }, 'Nothing yet. Achievements and downloads will show up here.'));
  if (focused) el('notices').querySelector('button')?.focus();
}
function closeNotices() {
  if (el('notices').hidden) return;
  el('notices').hidden = true;
  el('bell').setAttribute('aria-expanded', 'false');
  // What was on screen counts as seen.
  if (state.user && noticeItems.some(item => !item.read)) api.readNotices().catch(error => console.error(error));
}
el('bell').onclick = () => {
  if (!el('notices').hidden) return closeNotices();
  closeMenu();
  el('notices').hidden = false;
  el('bell').setAttribute('aria-expanded', 'true');
  paintNotices();
};
document.addEventListener('pointerdown', event => {
  if (!el('notices').contains(event.target) && !el('bell').contains(event.target)) closeNotices();
});
document.addEventListener('keydown', event => { if (event.key === 'Escape' && !el('notices').hidden) { closeNotices(); el('bell').focus(); } });

/* ---------- overlay settings ---------- */

function overlayPanel() {
  const shortcut = h('select', { 'data-key': 'overlay-shortcut', 'aria-label': 'Overlay shortcut' },
    h('option', { value: 'Shift+Tab' }, 'Shift + Tab'), h('option', { value: 'Control+Shift+O' }, 'Ctrl + Shift + O'));
  shortcut.value = state.settings.overlayShortcut;
  shortcut.onchange = () => attempt(async () => { state.settings = await api.setPreferences({ overlayShortcut: shortcut.value }); }, 'Shortcut saved');
  return h('section', { class: 'panel' },
    h('h3', {}, 'In-game overlay'),
    h('p', {}, 'Press the shortcut while a game started from here is running to see achievements, notes, screenshots and downloads without leaving it. It works with windowed and borderless games; exclusive full screen can hide it.'),
    preference('overlay', 'Enable the overlay'),
    preference('screenshotKey', 'Ctrl + Shift + S takes a screenshot while a game is running'),
    h('label', { class: 'check' }, h('span', {}, 'Shortcut'), shortcut),
    h('div', {}, h('button', { type: 'button', class: 'btn blue', 'data-key': 'try-overlay', onclick: () => attempt(() => api.overlayPreview()) }, 'Try the overlay')));
}

/* ---------- phone app ---------- */

function phonePanel() {
  const list = h('div', { class: 'devices' });
  const fill = () => api.devices().then(devices => list.replaceChildren(...(devices.length ? devices.map(device =>
    h('div', { class: 'device' }, icon('phone'),
      h('div', {}, h('strong', {}, device.name), h('small', {}, 'Linked ' + day(device.addedAt) + (device.usedAt ? ' · last sign-in ' + day(device.usedAt) : ''))),
      h('button', { type: 'button', class: 'btn', 'data-key': 'unlink:' + device.id, onclick: async () => {
        if (!await ask('Unlink ' + device.name + '?', 'It will no longer be able to sign in to this account.', 'Unlink', true)) return;
        await attempt(() => api.unlinkDevice(device.id), device.name + ' was unlinked');
        fill();
      } }, 'Unlink'))) : [h('p', { class: 'note' }, 'No phone is linked to this account.')]))).catch(error => console.error(error));
  fill();
  return h('section', { class: 'panel' },
    h('h3', {}, 'Phone app'),
    h('p', {}, 'Link the NXI phone app, then sign in by scanning the code on the sign-in window. The phone and this PC must be on the same network.'),
    list,
    h('div', {}, h('button', { type: 'button', class: 'btn blue', 'data-key': 'link-phone', onclick: openPairing }, 'Link a phone')));
}

let pairingTimer = null;
function openPairing() {
  const dialog = el('pair');
  const password = passwordField('Your password', 'current-password');
  const close = h('button', { type: 'button', class: 'btn', onclick: () => dialog.close() }, 'Cancel');
  dialog.replaceChildren(
    h('h2', {}, 'Link a phone'),
    h('p', {}, 'Enter your password to show a linking code.'),
    form([password.node], 'Show code', async () => {
      const code = await api.pairStart(password.input.value);
      if (!dialog.open) return api.pairStop();
      showPairingCode(code);
    }),
    close);
  dialog.onclose = () => { clearTimeout(pairingTimer); api.pairStop().catch(error => console.error(error)); dialog.replaceChildren(); };
  dialog.showModal();
  password.input.focus();
}
function showPairingCode(code) {
  const dialog = el('pair'), canvas = h('canvas', { class: 'qr', role: 'img', 'aria-label': 'Code for linking a phone' });
  drawQr(canvas, code.rows);
  const status = h('p', { class: 'note' }, 'Waiting for the phone… The code lasts 3 minutes.');
  dialog.replaceChildren(
    h('h2', {}, 'Scan with the NXI app'), canvas,
    h('p', {}, 'Only scan this with your own phone. Anyone who scans it can sign in to your account.'), status,
    h('button', { type: 'button', class: 'btn', onclick: () => dialog.close() }, 'Close'));
  pairingTimer = setTimeout(() => { canvas.classList.add('expired'); status.textContent = 'This code has expired. Close this and try again.'; }, code.expiresIn);
}
function phoneLinked() {
  if (el('pair').open) el('pair').close();
  if (state.user && !state.big && state.view === 'settings') render(true);
}

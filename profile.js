// Profile pages: overview, achievements, editing and picture upload.
const PICTURES = {
  avatar: { width: 256, height: 256, title: 'Adjust your profile picture' },
  banner: { width: 1200, height: 300, title: 'Adjust your profile banner' }
};
const XP_PER_LEVEL = 100;

const achievementsFor = gameId => state.achievements.filter(item => item.gameId === gameId);
const earned = list => list.filter(item => item.unlockedAt);
function progressText(item) {
  if (item.unlockedAt) return 'Unlocked ' + day(item.unlockedAt);
  if (item.type === 'playtime') {
    const unit = item.target >= 3600 ? 3600 : 60;
    return Math.floor(item.value / unit * 10) / 10 + ' of ' + Math.round(item.target / unit * 10) / 10 + (unit === 3600 ? ' hours' : ' minutes');
  }
  return item.target > 1 ? item.value + ' of ' + item.target : 'Locked';
}
const meter = (value, label) => { const bar = progressBar(value); bar.setAttribute('aria-label', label); return bar; };

/* ---------- picture upload ---------- */

async function choosePicture(file, kind) {
  if (!file || el('crop').open) return;
  if (file.size > 20 * 1024 * 1024) return toast('Choose a picture smaller than 20 MB.', 'error');
  let bitmap;
  try { bitmap = await createImageBitmap(file); }
  catch { return toast('That file is not a picture the launcher can read. Use PNG, JPG, WebP, GIF or BMP.', 'error'); }
  const owner = state.user?.id;
  if (!owner) return bitmap.close();

  const { width, height, title } = PICTURES[kind];
  const dialog = el('crop'), canvas = el('crop-canvas'), slider = el('crop-zoom'), save = el('crop-save');
  const ctx = canvas.getContext('2d');
  canvas.width = width; canvas.height = height;
  canvas.className = 'crop-' + kind;
  el('crop-title').textContent = title;
  slider.value = 1; save.disabled = false;

  // x and y are the point of the source picture shown in the middle of the frame.
  let zoom = 1, x = bitmap.width / 2, y = bitmap.height / 2, scale = 1, drag = null;
  const clamp = (value, low, high) => Math.min(Math.max(value, low), Math.max(low, high));
  function draw() {
    scale = Math.max(width / bitmap.width, height / bitmap.height) * zoom;
    x = clamp(x, width / 2 / scale, bitmap.width - width / 2 / scale);
    y = clamp(y, height / 2 / scale, bitmap.height - height / 2 / scale);
    ctx.fillStyle = '#1b2838'; // JPEG has no transparency.
    ctx.fillRect(0, 0, width, height);
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(bitmap, width / 2 - x * scale, height / 2 - y * scale, bitmap.width * scale, bitmap.height * scale);
  }
  function setZoom(value) { zoom = clamp(value, 1, 4); slider.value = zoom; draw(); }
  function move(dx, dy) { x -= dx / scale; y -= dy / scale; draw(); }

  slider.oninput = () => setZoom(Number(slider.value));
  canvas.onpointerdown = event => { canvas.setPointerCapture(event.pointerId); drag = [event.clientX, event.clientY]; };
  canvas.onpointermove = event => {
    if (!drag) return;
    const ratio = width / canvas.getBoundingClientRect().width;
    move((event.clientX - drag[0]) * ratio, (event.clientY - drag[1]) * ratio);
    drag = [event.clientX, event.clientY];
  };
  canvas.onpointerup = canvas.onpointercancel = () => { drag = null; };
  canvas.onwheel = event => { event.preventDefault(); setZoom(zoom * (event.deltaY < 0 ? 1.08 : 1 / 1.08)); };
  canvas.onkeydown = event => {
    const step = { ArrowLeft: [12, 0], ArrowRight: [-12, 0], ArrowUp: [0, 12], ArrowDown: [0, -12] }[event.key];
    if (step) move(...step);
    else if (event.key === '+' || event.key === '=') setZoom(zoom * 1.1);
    else if (event.key === '-') setZoom(zoom / 1.1);
    else return;
    event.preventDefault();
  };
  el('crop-cancel').onclick = () => dialog.close();
  save.onclick = async () => {
    save.disabled = true;
    await attempt(async () => {
      const blob = await new Promise(done => canvas.toBlob(done, 'image/jpeg', .9));
      const bytes = new Uint8Array(await blob.arrayBuffer());
      if (state.user?.id !== owner) return;
      state.user = await api.setPicture(kind, bytes);
      dialog.close();
      toast(kind === 'avatar' ? 'Profile picture updated' : 'Banner updated');
      render(true);
    });
    save.disabled = false;
  };
  dialog.onclose = () => bitmap.close();
  dialog.showModal();
  draw();
  canvas.focus();
}

function filePicker(kind) {
  const input = h('input', { type: 'file', accept: 'image/png,image/jpeg,image/webp,image/gif,image/bmp', hidden: true });
  input.onchange = () => { choosePicture(input.files[0], kind); input.value = ''; };
  return input;
}
function dropZone(kind, title, preview, hasPicture) {
  const input = filePicker(kind);
  const zone = h('div', { class: 'dropzone zone-' + kind,
    ondragover: event => { event.preventDefault(); zone.classList.add('over'); },
    ondragleave: event => { if (!zone.contains(event.relatedTarget)) zone.classList.remove('over'); },
    ondrop: event => { event.preventDefault(); zone.classList.remove('over'); choosePicture(event.dataTransfer.files[0], kind); } },
    preview,
    h('div', { class: 'dropzone-text' },
      h('strong', {}, title),
      h('span', {}, 'Drop a picture here, or choose a file. You can crop it before saving.'),
      h('div', { class: 'row' },
        h('button', { type: 'button', class: 'btn blue', 'data-key': 'upload:' + kind, onclick: () => input.click() }, icon('camera'), 'Choose file'),
        hasPicture && h('button', { type: 'button', class: 'btn', 'data-key': 'remove:' + kind, onclick: async () => {
          await attempt(async () => { state.user = await api.setPicture(kind, null); }, 'Picture removed');
          render(true);
        } }, 'Remove'))),
    input);
  return zone;
}

/* ---------- pages ---------- */

function banner(user) {
  const node = h('div', { class: 'banner-art' });
  if (user.bannerImage) node.append(h('img', { src: user.bannerImage, alt: '' }));
  else node.style.background = 'linear-gradient(120deg, ' + user.color + ', #16202d 75%)';
  return node;
}

function achievementCard(item) {
  return h('article', { class: 'achievement-card' + (item.unlockedAt ? ' earned' : '') },
    medal(item),
    h('div', {}, h('strong', {}, item.name), h('p', {}, item.description),
      !item.unlockedAt && item.target > 1 && meter(item.value / item.target, item.name + ' progress'),
      h('small', {}, progressText(item))),
    h('span', { class: 'xp' }, item.points + ' XP'));
}

function overviewTab(games) {
  const entry = game => state.library[game.id];
  const recent = games.filter(game => entry(game).playedAt).sort((a, b) => entry(b).playedAt - entry(a).playedAt).slice(0, 5);
  const latest = earned(state.achievements).sort((a, b) => b.unlockedAt - a.unlockedAt).slice(0, 10);
  const favorite = games.find(game => game.id === state.user.favorite);
  const mostPlayed = games.filter(game => entry(game).playSeconds).sort((a, b) => entry(b).playSeconds - entry(a).playSeconds)[0];
  const total = games.reduce((sum, game) => sum + (entry(game).playSeconds || 0), 0);
  const count = game => { const list = achievementsFor(game.id); return list.length ? earned(list).length + ' / ' + list.length : ''; };
  return h('div', { class: 'columns' },
    h('div', {},
      h('h2', { class: 'caps' }, 'Favorite game'),
      favorite ? h('button', { type: 'button', class: 'favorite', 'data-key': 'favorite', onclick: () => go('library', favorite.id) },
        coverFor(favorite, artwork.get(favorite.id), 'favorite'),
        h('span', {}, h('strong', {}, favorite.title), h('small', {}, playTime(entry(favorite).playSeconds) + ' played · ' + count(favorite) + ' achievements')))
        : h('div', { class: 'panel' }, h('p', {}, 'Show off the game you like most.'),
          h('button', { type: 'button', class: 'link', 'data-key': 'choose-favorite', onclick: () => go('profile', 'edit') }, 'Choose a favorite')),
      h('h2', { class: 'caps' }, 'Recent activity'),
      recent.length ? recent.map(game => h('button', { type: 'button', class: 'activity', 'data-key': 'activity:' + game.id, onclick: () => go('library', game.id) },
        coverFor(game, artwork.get(game.id), 'row'),
        h('span', { class: 'activity-name' }, game.title, h('small', {}, 'Achievements ' + count(game))),
        h('span', { class: 'activity-time' }, playTime(entry(game).playSeconds), h('small', {}, 'Last played: ' + day(entry(game).playedAt)))))
        : emptyState('No activity yet', 'Games you play appear here.', h('button', { type: 'button', class: 'btn blue', onclick: () => go('library') }, 'Open library'))),
    h('div', {},
      h('h2', { class: 'caps' }, 'Statistics'),
      h('section', { class: 'panel' }, h('dl', { class: 'wide' }, [
        ['Games', games.length], ['Installed', games.filter(game => installed(game.id)).length], ['Play time', playTime(total)],
        ['Most played', mostPlayed?.title || '—'], ['Achievements', earned(state.achievements).length + ' of ' + state.achievements.length], ['Total XP', state.points]
      ].map(([name, value]) => [h('dt', {}, name), h('dd', {}, value)]))),
      h('h2', { class: 'caps' }, 'Latest achievements'),
      h('section', { class: 'panel' }, latest.length ? h('div', { class: 'medals' }, latest.map(medal)) : h('p', {}, 'Nothing unlocked yet.'),
        h('button', { type: 'button', class: 'link', 'data-key': 'all-achievements', onclick: () => go('profile', 'achievements') }, 'View all achievements'))));
}

function achievementsTab() {
  const all = state.achievements, done = earned(all).length;
  const shownList = all.filter(item => state.achievementFilter === 'All' || (state.achievementFilter === 'Unlocked') === !!item.unlockedAt);
  const groups = new Map();
  for (const item of shownList) {
    const name = item.gameTitle || 'Launcher';
    if (!groups.has(name)) groups.set(name, []);
    groups.get(name).push(item);
  }
  return h('div', {},
    h('section', { class: 'panel summary' },
      h('div', {}, h('strong', {}, done + ' of ' + all.length + ' unlocked'), meter(all.length ? done / all.length : 0, 'Achievements unlocked')),
      h('div', { class: 'chips', role: 'group', 'aria-label': 'Show' }, ['All', 'Unlocked', 'Locked'].map(name =>
        h('button', { type: 'button', 'data-key': 'filter:' + name, 'aria-pressed': String(state.achievementFilter === name), onclick: () => { state.achievementFilter = name; render(); } }, name)))),
    [...groups].map(([name, items]) => {
      const whole = all.filter(item => (item.gameTitle || 'Launcher') === name);
      return [h('h2', { class: 'caps ruled' }, name + ' · ' + earned(whole).length + ' / ' + whole.length),
        h('div', { class: 'achievement-grid' }, items.map(achievementCard))];
    }),
    !groups.size && emptyState('Nothing to show', 'No achievement matches this filter.'),
    h('p', { class: 'note' }, 'Add games to your library to see their achievements. Most are earned by playing while the launcher is open.'));
}

function editTab(games) {
  const user = state.user;
  // The draft survives redraws, such as the one after uploading a picture.
  const draft = state.draft ||= { name: user.name, bio: user.bio, color: user.color, favorite: user.favorite || '' };
  const name = field('Account name', { type: 'text', value: draft.name, required: true, maxlength: 24, spellcheck: false, autocomplete: 'off', 'data-key': 'name' });
  const bio = field('About you', { rows: 3, maxlength: 200, value: draft.bio, 'data-key': 'bio' });
  name.input.oninput = () => { draft.name = name.input.value; };
  bio.input.oninput = () => { draft.bio = bio.input.value; };
  const favorite = h('select', { 'data-key': 'favorite-select' }, h('option', { value: '' }, 'None'), games.map(game => h('option', { value: game.id }, game.title)));
  favorite.value = games.some(game => game.id === draft.favorite) ? draft.favorite : '';
  favorite.onchange = () => { draft.favorite = favorite.value; };
  const swatches = h('div', { class: 'swatches', role: 'group', 'aria-label': 'Profile color' }, state.colors.map((value, index) => {
    const button = h('button', { type: 'button', 'aria-label': 'Color ' + (index + 1), 'aria-pressed': String(value === draft.color), onclick: () => {
      draft.color = value;
      for (const other of swatches.children) other.setAttribute('aria-pressed', String(other === button));
    } });
    button.style.background = value;
    return button;
  }));

  const oldPassword = passwordField('Current password', 'current-password');
  const newPassword = passwordField('New password', 'new-password');
  const repeat = passwordField('Confirm new password', 'new-password');
  const deletePassword = passwordField('Enter your password to confirm', 'current-password');

  return h('div', { class: 'columns' },
    h('div', {},
      h('h2', { class: 'caps' }, 'Pictures'),
      dropZone('avatar', 'Profile picture', avatar(user, 'big'), !!user.avatarImage),
      dropZone('banner', 'Profile banner', banner(user), !!user.bannerImage),
      h('h2', { class: 'caps' }, 'Details'),
      h('section', { class: 'panel' }, form([name.node, bio.node,
        h('label', { class: 'field' }, h('span', {}, 'Favorite game'), favorite),
        h('div', { class: 'field' }, h('span', {}, 'Profile color'), swatches)], 'Save profile', async () => {
        state.user = await api.updateProfile({ name: draft.name, bio: draft.bio, color: draft.color, favorite: draft.favorite || null });
        state.draft = null;
        toast('Profile saved'); render(true);
      }))),
    h('div', {},
      h('h2', { class: 'caps' }, 'Security'),
      h('details', { class: 'panel' }, h('summary', {}, 'Change password'),
        form([oldPassword.node, newPassword.node, repeat.node], 'Change password', async () => {
          if (newPassword.input.value !== repeat.input.value) throw new Error('The new passwords do not match.');
          await api.changePassword({ oldPassword: oldPassword.input.value, newPassword: newPassword.input.value });
          toast('Password changed'); render(true);
        })),
      h('details', { class: 'panel' }, h('summary', {}, 'Delete account'),
        h('p', {}, 'This erases your profile, pictures, library, play time and achievements. Installed games stay on this PC for other accounts.'),
        form([deletePassword.node], 'Delete my account', async () => {
          const password = deletePassword.input.value;
          if (!await ask('Delete ' + user.name + '?', 'This cannot be undone.', 'Delete account', true)) return;
          await api.deleteAccount(password);
          leave(); toast('Account deleted');
        }, [], 'red'))));
}

function profileView() {
  const user = state.user;
  const games = allGames().filter(game => state.library[game.id]).sort((a, b) => a.title.localeCompare(b.title));
  const tab = ['achievements', 'edit'].includes(state.param) ? state.param : 'overview';
  const level = Math.floor(state.points / XP_PER_LEVEL), into = state.points % XP_PER_LEVEL;
  const upload = filePicker('avatar');
  return h('div', { class: 'page profile' },
    h('section', { class: 'profile-head' },
      banner(user),
      h('div', { class: 'profile-row' },
        h('button', { type: 'button', class: 'avatar-button', 'data-key': 'change-avatar', 'aria-label': 'Change profile picture', onclick: () => upload.click() },
          avatar(user, 'huge'), h('span', {}, icon('camera'), 'Change')),
        upload,
        h('div', { class: 'profile-name' }, h('h1', {}, user.name), h('p', {}, user.bio || 'No bio yet.'),
          h('small', {}, 'Member since ' + new Date(user.createdAt).toLocaleDateString(undefined, { dateStyle: 'long' }))),
        h('div', { class: 'level' },
          h('div', {}, h('span', {}, 'Level'), h('b', {}, level)),
          meter(into / XP_PER_LEVEL, 'Progress to level ' + (level + 1)),
          h('small', {}, (XP_PER_LEVEL - into) + ' XP to level ' + (level + 1))))),
    h('div', { class: 'tabs', role: 'group', 'aria-label': 'Profile sections' },
      [['overview', 'Overview'], ['achievements', 'Achievements (' + earned(state.achievements).length + ')'], ['edit', 'Edit profile']].map(([id, label]) =>
        h('button', { type: 'button', 'data-key': 'tab:' + id, 'aria-current': tab === id ? 'page' : null, onclick: () => go('profile', id) }, label))),
    tab === 'overview' ? overviewTab(games) : tab === 'achievements' ? achievementsTab() : editTab(games));
}

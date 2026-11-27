const artwork = new Map(), starting = new Set();
const HISTORY = 60;
const state = {
  user: null, colors: [], view: 'store', param: null, query: '', libraryQuery: '', genre: 'All', featured: 0,
  games: [], library: {}, installed: {}, running: new Set(), settings: {}, queue: [], past: [], diskRate: null,
  achievements: [], points: 0, achievementFilter: 'All', draft: null, big: false, bp: null, booted: false, boot: null,
  loading: true, loadError: '', speed: Array(HISTORY).fill(0)
};

/* ---------- data ---------- */

const working = id => state.queue.find(job => job.id === id) || null;
const failure = id => !working(id) && !state.installed[id] && state.past.find(entry => entry.id === id && entry.state === 'failed');
const currentJob = () => state.queue.find(job => job.state === 'active' || job.state === 'installing') || null;
const fraction = job => job.state === 'installing' ? -1 : job.total ? job.received / job.total : job.state === 'active' ? -1 : 0;
const percent = job => job.total ? Math.floor(100 * job.received / job.total) + '%' : '';
const jobText = job => job.label + (job.state !== 'installing' && job.total ? ' \u00b7 ' + percent(job) : '');
const installed = id => !!state.installed[id];
const find = id => allGames().find(game => game.id === id);
const inLibrary = id => !!state.library[id];

function allGames() {
  const games = new Map(state.games.map(game => [game.id, game]));
  for (const [id, entry] of [...Object.entries(state.installed), ...Object.entries(state.library)])
    if (entry.game && !games.has(id)) games.set(id, entry.game);
  return [...games.values()];
}
function matches(game, query) {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const text = [game.title, game.genre, game.description, ...(game.tags || [])].join(' ').toLowerCase();
  return words.every(word => text.includes(word));
}

async function refresh() {
  const user = state.user?.id;
  if (!user) return;
  let data;
  try { data = await api.catalog(); }
  catch (error) { if (state.user?.id === user) throw error; return; }
  if (state.user?.id !== user) return; // Signed out while loading.
  state.games = data.games; state.library = data.library; state.installed = data.installed;
  state.running = new Set(data.running); state.settings = data.settings;
  state.loadError = data.error ? 'Your remote catalog could not be loaded (' + data.error + ').' : '';
  state.loading = false;
  for (const game of allGames()) {
    if (artwork.has(game.id)) continue;
    artwork.set(game.id, null);
    api.metadata(game.id).then(value => { if (value) { artwork.set(game.id, value); render(); } }).catch(() => {});
  }
  await loadAchievements();
}
async function loadAchievements() {
  const user = state.user?.id;
  if (!user) return;
  const result = await api.achievements().catch(error => { console.error(error); return null; });
  if (!result || state.user?.id !== user) return;
  state.achievements = result.list; state.points = result.points;
}

/* ---------- session ---------- */

let shown = null, live = null;

async function enter(user, colors) {
  Object.assign(state, { user, colors: colors || state.colors, view: 'store', param: null, query: '', libraryQuery: '', genre: 'All', featured: 0, library: {}, achievements: [], points: 0, achievementFilter: 'All', draft: null, loading: true, loadError: '' });
  shown = null;
  storeSearch.value = ''; librarySearch.value = '';
  document.body.classList.add('signed');
  el('content').replaceChildren();
  loadNotices();
  resetBig();
  render();
  try { await refresh(); }
  catch (error) { state.loading = false; state.loadError = message(error); }
  render();
}
function leave() {
  state.user = null; state.library = {}; state.achievements = []; state.draft = null; shown = null; live = null;
  closeMenu();
  if (el('confirm').open) el('confirm').close();
  for (const id of ['crop', 'big-menu', 'osk']) if (el(id).open) el(id).close();
  document.body.classList.remove('signed');
  closeNotices(); el('bell').hidden = true;
  if (el('pair').open) el('pair').close();
  el('big').replaceChildren();
  el('nav').hidden = true; el('statusbar').hidden = true; el('account').hidden = true;
  el('content').replaceChildren();
  showAuth();
}
async function signOut() {
  if (await attempt(() => api.signOut())) leave();
}

/* ---------- actions ---------- */

async function reload() { await attempt(refresh); render(); }

async function install(game) {
  await attempt(() => api.install(game.id));
  await reload();
}
const downloadAction = (action, id) => attempt(() => api.downloadAction(action, id));
async function cancelDownload(job) {
  if (await ask('Cancel ' + job.title + '?', 'What has been downloaded so far will be deleted.', 'Cancel download', true)) await downloadAction('cancel', job.id);
}
async function play(game) {
  if (starting.has(game.id)) return;
  starting.add(game.id); render();
  if (state.big) sfx('launch');
  await attempt(() => api.play(game.id), 'Launching ' + game.title);
  starting.delete(game.id);
  await reload();
}
async function uninstall(game) {
  const yes = await ask('Uninstall ' + game.title + '?',
    'Game files are shared by every account on this PC, so this removes them for everyone, along with the Desktop shortcut. Anything saved inside the game folder is deleted too.',
    'Uninstall', true);
  if (!yes) return;
  await attempt(() => api.uninstall(game.id), game.title + ' was uninstalled');
  await reload();
}
async function addToLibrary(game) {
  await attempt(() => api.add(game.id), game.title + ' added to your library');
  await reload();
}
async function removeFromLibrary(game) {
  if (state.library[game.id]?.playSeconds && !await ask('Remove ' + game.title + '?', 'Your play time for this game will be erased. Installed files are not deleted.', 'Remove', true)) return;
  if (await attempt(() => api.remove(game.id), 'Removed from your library') && state.param === game.id && state.view === 'library') state.param = null;
  await reload();
}

function gameActions(game, from) {
  const { id } = game, list = [];
  if (from !== 'store') list.push(['View store page', () => go('game', id)]);
  if (from !== 'library' && inLibrary(id)) list.push(['View in library', () => go('library', id)]);
  if (installed(id)) {
    list.push(['Create Desktop shortcut', () => attempt(() => api.shortcut(id), 'Desktop shortcut created')]);
    list.push(['Browse game files', () => attempt(() => api.openFolder(id))]);
  }
  if (game.source?.github) list.push(['Visit project page', () => attempt(() => api.openProject(id))]);
  if (!working(id) && !state.running.has(id)) {
    list.push(inLibrary(id) ? ['Remove from library', () => removeFromLibrary(game)] : ['Add to library', () => addToLibrary(game)]);
    if (installed(id)) list.push(['Uninstall', () => uninstall(game), 'danger']);
  }
  return list;
}

function primaryButton(game, key, extra = '') {
  const { id } = game;
  const make = (kind, props, ...label) => h('button', { type: 'button', 'data-key': key + ':' + id, class: 'btn ' + kind + ' ' + extra, ...props }, ...label);
  const job = working(id);
  if (job?.state === 'paused') return make('blue', { onclick: () => downloadAction('resume', id) }, icon('play'), 'Resume');
  if (job) return make('', { onclick: () => go('downloads') }, icon('down'), { queued: 'Queued', installing: 'Installing' }[job.state] || 'Downloading');
  if (state.running.has(id)) return make('blue', { disabled: true }, 'Running');
  if (installed(id)) return make('green', { disabled: starting.has(id), onclick: () => play(game) }, icon('play'), starting.has(id) ? 'Launching' : 'Play');
  if (failure(id)) return make('blue', { onclick: () => downloadAction('retry', id) }, icon('down'), 'Retry');
  return make('blue', { onclick: () => install(game) }, icon('down'), 'Install');
}
function jobBlock(id) {
  const job = working(id);
  return job && h('div', { class: 'job', 'data-job': id }, progressBar(fraction(job)), h('small', {}, jobText(job)));
}
const problemFor = id => failure(id) && h('p', { class: 'problem' }, failure(id).error);
const tagList = game => h('div', { class: 'tags' }, (game.tags || []).map(tag => h('span', {}, tag)));
const price = game => inLibrary(game.id) ? (installed(game.id) ? 'Installed' : 'In library') : game.remote ? 'Remote' : 'Free';

/* ---------- store ---------- */

const storeSearch = h('input', { type: 'search', placeholder: 'search the store', 'aria-label': 'Search the store', autocomplete: 'off', spellcheck: false, 'data-key': 'store-search' });
storeSearch.oninput = () => {
  state.query = storeSearch.value.trim();
  if (state.view !== 'store') { state.view = 'store'; state.param = null; }
  render();
};

function storeNav(genres) {
  return h('div', { class: 'storenav' },
    h('div', { role: 'group', 'aria-label': 'Genre' }, genres.map(genre =>
      h('button', { type: 'button', 'data-key': 'genre:' + genre, 'aria-pressed': String(state.view === 'store' && state.genre === genre),
        onclick: () => { state.genre = genre; go('store'); } }, genre === 'All' ? 'All games' : genre))),
    h('label', { class: 'searchbox' }, storeSearch, icon('search')));
}

function featured(games) {
  state.featured = (state.featured + games.length) % games.length;
  const game = games[state.featured], { id } = game;
  const step = by => () => { state.featured += by; render(); };
  const arrow = (direction, by, label) => games.length > 1 && h('button', { type: 'button', class: 'arrow ' + direction, 'data-key': 'arrow:' + direction, 'aria-label': label, onclick: step(by) }, icon(direction));
  return h('section', { class: 'featured', id: 'featured', 'aria-label': 'Featured and recommended' },
    h('h2', { class: 'caps' }, 'Featured & recommended'),
    h('div', { class: 'carousel' },
      arrow('left', -1, 'Previous game'),
      h('article', {},
        h('button', { type: 'button', class: 'feature-art', 'data-key': 'feature:' + id, 'aria-label': 'Store page for ' + game.title, onclick: () => go('game', id) }, coverFor(game, artwork.get(id), 'feature')),
        h('div', { class: 'feature-side' },
          h('h3', {}, game.title),
          h('p', {}, game.description || ''),
          tagList(game),
          h('div', { class: 'feature-foot' }, jobBlock(id), h('span', { class: 'price' }, price(game)), primaryButton(game, 'featured')))),
      arrow('right', 1, 'Next game')),
    games.length > 1 && h('div', { class: 'dots', role: 'group', 'aria-label': 'Choose featured game' }, games.map((item, index) =>
      h('button', { type: 'button', 'data-key': 'dot:' + index, 'aria-label': item.title, 'aria-pressed': String(index === state.featured), onclick: () => { state.featured = index; render(); } }))));
}

function storeRow(game) {
  const { id } = game;
  return h('article', { class: 'store-row' },
    h('button', { type: 'button', class: 'store-link', 'data-key': 'row:' + id, onclick: () => go('game', id) },
      coverFor(game, artwork.get(id), 'row'),
      h('span', { class: 'store-text' }, h('strong', {}, game.title), h('small', {}, [game.genre, ...(game.tags || [])].filter(Boolean).join(', ')))),
    h('span', { class: 'price' }, price(game)),
    primaryButton(game, 'store'));
}

function genreList() {
  return ['All', ...new Set(allGames().map(game => game.genre).filter(Boolean))];
}
function storeView() {
  const genres = genreList();
  if (!genres.includes(state.genre)) state.genre = 'All';
  const games = allGames().filter(game => matches(game, state.query) && (state.genre === 'All' || game.genre === state.genre));
  return h('div', {},
    storeNav(genres),
    h('div', { class: 'page store' },
      state.loadError && h('p', { class: 'banner' }, state.loadError),
      !state.query && state.genre === 'All' && state.games.length > 0 && featured(state.games.slice(0, 6)),
      h('h2', { class: 'caps' }, state.query ? 'Results for “' + state.query + '”' : state.genre === 'All' ? 'Browse all games' : state.genre),
      games.length ? h('div', { class: 'store-list' }, games.map(storeRow))
        : emptyState('No games found', 'Try another search or genre.',
          h('button', { type: 'button', class: 'btn blue', onclick: () => { state.genre = 'All'; state.query = storeSearch.value = ''; render(); } }, 'Show all games'))));
}

function gameView() {
  const game = find(state.param);
  if (!game) { state.view = 'store'; return storeView(); }
  const { id } = game;
  const facts = [
    ['Genre', game.genre], ['License', game.license],
    ['Source', game.source?.github ? 'github.com/' + game.source.github : 'Catalog download'],
    ['Installed version', state.installed[id]?.version]
  ].filter(([, value]) => value);
  return h('div', {},
    storeNav(genreList()),
    h('div', { class: 'page gamepage' },
      h('div', { class: 'crumbs' },
        h('button', { type: 'button', class: 'link', 'data-key': 'crumb', onclick: () => { state.genre = 'All'; go('store'); } }, 'All games'),
        game.genre && ['›', h('button', { type: 'button', class: 'link', onclick: () => { state.genre = game.genre; go('store'); } }, game.genre)],
        '›', h('span', {}, game.title)),
      h('h1', {}, game.title),
      h('div', { class: 'showcase' },
        h('div', { class: 'showcase-art' }, coverFor(game, artwork.get(id), 'page')),
        h('div', { class: 'showcase-side' },
          h('div', { class: 'showcase-thumb' }, coverFor(game, artwork.get(id), 'side')),
          h('p', {}, game.description || ''),
          h('dl', {}, facts.map(([name, value]) => [h('dt', {}, name), h('dd', {}, value)])),
          tagList(game))),
      h('div', { class: 'buybox' },
        h('div', {}, h('h2', {}, (installed(id) ? 'Play ' : 'Get ') + game.title), jobBlock(id), problemFor(id)),
        h('div', { class: 'buy-actions' },
          h('span', { class: 'price' }, price(game)),
          !inLibrary(id) && h('button', { type: 'button', class: 'btn', 'data-key': 'add:' + id, onclick: () => addToLibrary(game) }, 'Add to library'),
          primaryButton(game, 'page', 'large'),
          h('button', { type: 'button', class: 'btn square', 'data-key': 'more:' + id, 'aria-label': 'More options', 'aria-haspopup': 'menu', onclick: event => openMenu(event.currentTarget, gameActions(game, 'store')) }, icon('gear')))),
      h('h2', { class: 'caps ruled' }, 'About this game'),
      h('p', { class: 'about' }, game.about || game.description || 'No description yet.'),
      Array.isArray(game.achievements) && game.achievements.length > 0 && [
        h('h2', { class: 'caps ruled spaced' }, 'Achievements (' + game.achievements.length + ')'),
        h('div', { class: 'achievement-grid' }, game.achievements.map(item => {
          const mine = state.achievements.find(other => other.key === id + ':' + item.id);
          return h('article', { class: 'achievement-card' + (mine?.unlockedAt ? ' earned' : '') },
            medal({ ...item, unlockedAt: mine?.unlockedAt }), h('div', {}, h('strong', {}, item.name), h('p', {}, item.description || '')));
        }))]));
}

function achievementPanel(game) {
  const list = achievementsFor(game.id);
  if (!list.length) return false;
  const done = earned(list).length;
  const next = list.filter(item => !item.unlockedAt).sort((a, b) => b.value / b.target - a.value / a.target)[0];
  return h('section', { class: 'panel' }, h('h3', {}, 'Achievements'),
    h('p', {}, done + ' of ' + list.length + ' unlocked'), meter(done / list.length, 'Achievements unlocked'),
    h('div', { class: 'medals' }, list.map(medal)),
    next && h('div', { class: 'next' }, h('small', {}, 'Next up'), achievementCard(next)),
    h('button', { type: 'button', class: 'link', 'data-key': 'view-achievements', onclick: () => go('profile', 'achievements') }, 'View all achievements'));
}

/* ---------- library ---------- */

const librarySearch = h('input', { type: 'search', placeholder: 'Search by name', 'aria-label': 'Search your library', autocomplete: 'off', spellcheck: false, 'data-key': 'library-search' });
librarySearch.oninput = () => { state.libraryQuery = librarySearch.value.trim(); render(); };

function libraryItem(game) {
  const { id } = game;
  const job = working(id);
  const status = state.running.has(id) ? 'Running' : job ? { paused: 'Paused', queued: 'Queued', installing: 'Installing' }[job.state] || 'Downloading' : '';
  return h('button', { type: 'button', class: 'lib-item' + (installed(id) ? '' : ' dim') + (status ? ' active' : ''), 'data-key': 'lib:' + id,
    'aria-current': state.param === id ? 'page' : null, onclick: () => go('library', id) },
    coverFor(game, artwork.get(id), 'icon'),
    h('span', {}, game.title, status && h('small', {}, ' – ' + status)));
}

function libraryHome(games) {
  const entry = game => state.library[game.id];
  const recent = games.filter(game => entry(game).playedAt).sort((a, b) => entry(b).playedAt - entry(a).playedAt).slice(0, 4);
  const capsule = game => h('button', { type: 'button', class: 'capsule' + (installed(game.id) ? '' : ' dim'), 'data-key': 'capsule:' + game.id, onclick: () => go('library', game.id) },
    coverFor(game, artwork.get(game.id), 'capsule'), h('span', {}, game.title));
  // Each cover element can only be in one place, so recent games are listed as text rows.
  return h('div', { class: 'library-home' },
    recent.length > 0 && [h('h2', { class: 'caps ruled' }, 'Recent games'),
      h('div', { class: 'recent' }, recent.map(game => h('button', { type: 'button', 'data-key': 'recent:' + game.id, onclick: () => go('library', game.id) },
        h('strong', {}, game.title), h('small', {}, 'Last played: ' + day(entry(game).playedAt) + ' · ' + playTime(entry(game).playSeconds)))))],
    h('h2', { class: 'caps ruled' }, 'All games (' + games.length + ')'),
    h('div', { class: 'capsules' }, games.map(capsule)));
}

function libraryGame(game) {
  const { id } = game, entry = state.library[id];
  const stat = (label, value) => h('div', { class: 'stat' }, h('span', {}, label), h('strong', {}, value));
  return h('div', { class: 'library-game' },
    h('div', { class: 'lib-hero' }, coverFor(game, artwork.get(id), 'hero'), h('h1', {}, game.title)),
    h('div', { class: 'playbar' },
      primaryButton(game, 'library', 'huge'),
      working(id) ? jobBlock(id) : [stat('Last played', day(entry.playedAt)), stat('Play time', playTime(entry.playSeconds))],
      h('button', { type: 'button', class: 'btn square end', 'data-key': 'more:' + id, 'aria-label': 'Manage game', 'aria-haspopup': 'menu', onclick: event => openMenu(event.currentTarget, gameActions(game, 'library')) }, icon('gear'))),
    h('div', { class: 'links' },
      h('button', { type: 'button', class: 'link', 'data-key': 'store-page', onclick: () => go('game', id) }, 'Store page'),
      game.source?.github && h('button', { type: 'button', class: 'link', onclick: () => attempt(() => api.openProject(id)) }, 'Project page'),
      installed(id) && h('button', { type: 'button', class: 'link', onclick: () => attempt(() => api.openFolder(id)) }, 'Game files')),
    h('div', { class: 'columns' },
      h('div', {}, achievementPanel(game),
        h('section', { class: 'panel' }, h('h3', {}, 'About'), h('p', {}, game.about || game.description || 'No description yet.'), tagList(game), problemFor(id))),
      h('div', {}, h('section', { class: 'panel' }, h('h3', {}, 'Details'),
        h('dl', {}, [['Added to library', day(entry.addedAt)], ['Status', installed(id) ? 'Installed' : 'Not installed'],
          ['Version', state.installed[id]?.version], ['Installed', installed(id) && day(state.installed[id].installedAt)]]
          .filter(([, value]) => value).map(([name, value]) => [h('dt', {}, name), h('dd', {}, value)]))))));
}

function libraryView() {
  const games = allGames().filter(game => inLibrary(game.id)).sort((a, b) => a.title.localeCompare(b.title));
  if (!games.length) return h('div', { class: 'page' }, emptyState('Your library is empty', 'Add a game from the store and it shows up here.',
    h('button', { type: 'button', class: 'btn blue large', onclick: () => go('store') }, 'Browse the store')));
  if (!inLibrary(state.param)) state.param = null;
  const listed = games.filter(game => matches(game, state.libraryQuery));
  const group = (title, items) => items.length > 0 && [h('h2', {}, title + ' (' + items.length + ')'), items.map(libraryItem)];
  const selected = state.param && find(state.param);
  return h('div', { class: 'library' },
    h('aside', {},
      h('button', { type: 'button', class: 'lib-home', 'data-key': 'lib-home', 'aria-current': selected ? null : 'page', onclick: () => go('library') }, icon('home'), 'Home'),
      h('label', { class: 'searchbox' }, icon('search'), librarySearch),
      h('div', { class: 'lib-list', 'data-scroll': 'list' },
        group('Installed', listed.filter(game => installed(game.id))),
        group('Not installed', listed.filter(game => !installed(game.id))),
        !listed.length && h('p', {}, 'No matching games.'))),
    h('div', { class: 'lib-main', 'data-scroll': 'main:' + (state.param || '') }, selected ? libraryGame(selected) : libraryHome(games)));
}

/* ---------- downloads ---------- */

/* Downloads updates in place every second, so it keeps references to its nodes. */
function downloadsView() {
  const tile = label => { const value = h('strong'); return { node: h('div', { class: 'tile' }, value, h('span', {}, label)), value }; };
  const speed = tile('Current'), peak = tile('Peak, last 60 s'), disk = tile('Disk write, all drives');
  const canvas = h('canvas', { role: 'img', 'aria-label': 'Download speed over the last 60 seconds' });
  const tip = h('div', { class: 'tip', hidden: true });
  const now = h('div'), lists = h('div', { class: 'page' });
  live = { speed, peak, disk, canvas, tip, now, lists, signature: null, updaters: [], hover: null };
  canvas.onmousemove = event => { live.hover = event.offsetX; drawChart(); };
  canvas.onmouseleave = () => { live.hover = null; drawChart(); };
  return h('div', { class: 'downloads' },
    now,
    h('section', { class: 'meter' },
      h('figure', {}, h('figcaption', {}, 'Network speed, last 60 seconds'), h('div', { class: 'plot' }, canvas, tip)),
      h('div', { class: 'tiles' }, speed.node, peak.node, disk.node)),
    lists);
}

function duration(seconds) {
  if (!Number.isFinite(seconds)) return '';
  if (seconds < 60) return Math.max(1, Math.round(seconds)) + ' s';
  if (seconds < 3600) return Math.round(seconds / 60) + ' min';
  return Math.floor(seconds / 3600) + ' h ' + Math.round(seconds % 3600 / 60) + ' min';
}
const eta = job => job.state === 'active' && job.rate > 0 && job.total ? duration((job.total - job.received) / job.rate) + ' left' : '';
const amount = job => job.received || job.total ? size(job.received || 0) + (job.total ? ' of ' + size(job.total) : '') : '';
const joined = (...parts) => parts.filter(Boolean).join(' \u00b7 ');

const iconButton = (name, label, key, onclick) =>
  h('button', { type: 'button', class: 'btn square', title: label, 'aria-label': label, 'data-key': key, onclick }, icon(name));
function jobControls(job, wide) {
  if (job.state === 'installing') return [];
  const paused = job.state === 'paused';
  const toggle = () => downloadAction(paused ? 'resume' : 'pause', job.id);
  if (wide) return [
    h('button', { type: 'button', class: 'btn large ' + (paused ? 'blue' : ''), 'data-key': 'toggle:' + job.id, onclick: toggle }, icon(paused ? 'play' : 'pause'), paused ? 'Resume' : 'Pause'),
    h('button', { type: 'button', class: 'btn large', 'data-key': 'cancel:' + job.id, onclick: () => cancelDownload(job) }, 'Cancel')];
  return [
    iconButton('top', 'Download now', 'top:' + job.id, () => downloadAction('top', job.id)),
    iconButton(paused ? 'play' : 'pause', paused ? 'Resume' : 'Pause', 'toggle:' + job.id, toggle),
    iconButton('close', 'Cancel download', 'cancel:' + job.id, () => cancelDownload(job))];
}
const jobTitle = job => h('button', { type: 'button', class: 'title-link', 'data-key': 'title:' + job.id, onclick: () => go('game', job.id) }, job.title);

// Each builder returns a node and a function that refreshes its changing parts.
function nowPanel(id) {
  const job = working(id);
  if (!job) return { node: h('section', { class: 'now idle' }, h('h2', {}, 'Nothing is downloading'),
    h('p', {}, 'Games you install show up here.'),
    h('button', { type: 'button', class: 'btn blue', 'data-key': 'browse', onclick: () => go('store') }, 'Browse the store')) };
  const status = h('small'), bar = progressBar(0), done = h('strong'), detail = h('span');
  const node = h('section', { class: 'now ' + job.state },
    coverFor(job.game, artwork.get(id), 'now'),
    h('div', { class: 'now-body' }, status, h('h2', {}, jobTitle(job)), bar, h('div', { class: 'now-line' }, done, detail),
      h('div', { class: 'row' }, jobControls(job, true))));
  return { node, update() {
    const item = working(id);
    if (!item) return;
    status.textContent = item.label;
    setBar(bar, fraction(item));
    done.textContent = item.state === 'installing' ? 'Unpacking files' : percent(item) || '\u2014';
    detail.textContent = joined(amount(item), eta(item), item.version && 'Version ' + item.version);
  } };
}
function queueRow(id) {
  const job = working(id);
  const text = h('p'), bar = progressBar(0);
  const node = h('article', { class: 'transfer ' + job.state },
    coverFor(job.game, artwork.get(id), 'transfer'),
    h('div', { class: 'transfer-body' }, h('h3', {}, jobTitle(job)), job.received > 0 && bar, text),
    h('div', { class: 'row' }, jobControls(job)));
  return { node, update() {
    const item = working(id);
    if (!item) return;
    setBar(bar, fraction(item));
    text.textContent = joined(item.state === 'paused' ? 'Paused' : 'Waiting in queue', amount(item), item.received > 0 && percent(item));
  } };
}
function pastRow(entry) {
  const failed = entry.state === 'failed';
  const game = find(entry.id) || entry.game;
  const time = new Date(entry.finishedAt).toLocaleTimeString(undefined, { timeStyle: 'short' });
  return h('article', { class: 'transfer ' + entry.state },
    coverFor(entry.game, artwork.get(entry.id), 'transfer'),
    h('div', { class: 'transfer-body' }, h('h3', {}, jobTitle(entry)),
      h('p', {}, failed ? entry.error : joined(size(entry.total), 'took ' + duration(entry.seconds), entry.version && 'Version ' + entry.version))),
    h('span', { class: 'result' }, failed ? 'Failed' : installed(entry.id) ? 'Completed' : 'Uninstalled', h('small', {}, day(entry.finishedAt) + ', ' + time)),
    h('div', { class: 'row' }, primaryButton(game, 'transfer'), iconButton('close', 'Remove from list', 'dismiss:' + entry.id, () => downloadAction('dismiss', entry.id))));
}

function paintDownloads() {
  if (state.user && state.big) return paintBigDownloads();
  if (!state.user || state.view !== 'downloads' || !live) return;
  const current = currentJob();
  live.speed.value.textContent = rate(current?.rate || 0);
  live.peak.value.textContent = rate(Math.max(...state.speed, current?.rate || 0));
  live.disk.value.textContent = current ? rate(state.diskRate) : '\u2014';
  const signature = JSON.stringify([...state.queue, ...state.past].map(job => [job.id, job.state, job.finishedAt, job.received > 0,
    installed(job.id), state.running.has(job.id), starting.has(job.id), artwork.get(job.id)?.image]));
  if (signature !== live.signature) {
    live.signature = signature;
    const focused = document.activeElement?.dataset.key;
    const head = current || state.queue[0];
    const waiting = state.queue.filter(job => job !== head);
    const now = nowPanel(head?.id);
    const rows = waiting.map(job => queueRow(job.id));
    live.updaters = [now, ...rows].map(part => part.update).filter(Boolean);
    live.now.replaceChildren(now.node);
    const remaining = waiting.reduce((sum, job) => sum + Math.max(0, (job.total || 0) - (job.received || 0)), 0);
    live.lists.replaceChildren(
      h('h2', { class: 'caps ruled' }, 'Up next (' + waiting.length + ')', remaining > 0 && h('span', {}, size(remaining) + ' left')),
      h('div', { class: 'transfers' }, rows.length ? rows.map(row => row.node) : h('p', { class: 'quiet' }, 'The queue is empty. Install another game and it waits here.')),
      h('h2', { class: 'caps ruled spaced' }, 'Recent (' + state.past.length + ')',
        state.past.length > 0 && h('button', { type: 'button', class: 'link', 'data-key': 'clear', onclick: () => downloadAction('clear') }, 'Clear list')),
      h('div', { class: 'transfers' }, state.past.length ? state.past.map(pastRow) : h('p', { class: 'quiet' }, 'Finished downloads are listed here.')));
    if (focused) document.querySelector('.downloads [data-key="' + CSS.escape(focused) + '"]')?.focus({ preventScroll: true });
  }
  for (const update of live.updaters) update();
  drawChart();
}

function drawChart() {
  const { canvas, tip, hover } = live, history = state.speed;
  const width = canvas.clientWidth, height = canvas.clientHeight, scale = devicePixelRatio || 1;
  if (!width) return;
  canvas.width = width * scale; canvas.height = height * scale;
  const ctx = canvas.getContext('2d');
  ctx.scale(scale, scale);
  const css = getComputedStyle(document.documentElement);
  const color = name => css.getPropertyValue(name).trim();
  const max = Math.max(Math.max(...history) * 1.15, 1024 * 1024);
  const x = i => i / (HISTORY - 1) * width;
  const y = value => height - 2 - value / max * (height - 10);
  ctx.strokeStyle = color('--grid'); ctx.lineWidth = 1;
  for (const fraction of [0, .5, 1]) { const gy = Math.round(8 + (height - 10) * fraction) + .5; ctx.beginPath(); ctx.moveTo(0, gy); ctx.lineTo(width, gy); ctx.stroke(); }
  ctx.beginPath();
  history.forEach((value, i) => i ? ctx.lineTo(x(i), y(value)) : ctx.moveTo(x(i), y(value)));
  ctx.strokeStyle = color('--accent'); ctx.lineWidth = 2; ctx.lineJoin = 'round'; ctx.stroke();
  ctx.lineTo(width, height); ctx.lineTo(0, height); ctx.closePath();
  ctx.fillStyle = color('--accent') + '24'; ctx.fill();
  tip.hidden = hover == null;
  if (hover == null) return;
  const i = Math.max(0, Math.min(HISTORY - 1, Math.round(hover / width * (HISTORY - 1))));
  ctx.strokeStyle = color('--muted'); ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(x(i), 0); ctx.lineTo(x(i), height); ctx.stroke();
  ctx.beginPath(); ctx.arc(x(i), y(history[i]), 4, 0, Math.PI * 2); ctx.fillStyle = color('--accent'); ctx.fill();
  ctx.strokeStyle = color('--deep'); ctx.lineWidth = 2; ctx.stroke();
  const ago = HISTORY - 1 - i;
  tip.textContent = rate(history[i]) + ' · ' + (ago ? ago + ' s ago' : 'now');
  tip.style.left = Math.max(64, Math.min(width - 64, x(i))) + 'px';
}

/* ---------- shell ---------- */

function renderChrome() {
  const { user, view } = state;
  const section = view === 'game' ? 'store' : view;
  el('nav').hidden = false; el('statusbar').hidden = false; el('account').hidden = false;
  const signature = [section, user.name, user.color, user.avatarImage?.length, user.avatarImage?.slice(-24)].join('|');
  if (el('nav').dataset.signature === signature && el('account').childElementCount) return;
  const focused = document.activeElement?.dataset.key;
  el('nav').dataset.signature = signature;
  el('nav').replaceChildren(...[['store', 'Store'], ['library', 'Library'], ['downloads', 'Downloads'], ['profile', user.name]].map(([name, label]) =>
    h('button', { type: 'button', 'data-key': 'nav:' + name, 'aria-current': section === name ? 'page' : null,
      onclick: () => { if (name === 'store') { state.genre = 'All'; state.query = storeSearch.value = ''; } go(name); } }, label,
      name === 'downloads' && h('b', { id: 'nav-count', hidden: true }))));
  el('account').replaceChildren(avatar(user), h('span', {}, user.name), icon('caret'));
  if (focused?.startsWith('nav:')) document.querySelector('[data-key="' + focused + '"]')?.focus();
}
el('account').onclick = event => {
  if (!el('menu').hidden) return closeMenu();
  openMenu(event.currentTarget, [
    ['View profile', () => go('profile')],
    ['Achievements', () => go('profile', 'achievements')],
    ['Edit profile', () => go('profile', 'edit')],
    ['Settings', () => go('settings')],
    ['Big Picture mode', () => setBigPicture(true)],
    ['Sign out / switch account', signOut]
  ]);
};

function paintStatus() {
  if (!state.user) return;
  const current = currentJob(), waiting = state.queue.length - (current ? 1 : 0);
  const bar = el('status-downloads').querySelector('.bar');
  const badge = el('nav-count');
  if (badge) { badge.hidden = !state.queue.length; badge.textContent = state.queue.length; }
  const count = Object.keys(state.library).length;
  el('status-left').textContent = count + (count === 1 ? ' game' : ' games') + ' in library';
  el('status-text').textContent = current
    ? current.title + ' \u2013 ' + jobText(current) + (waiting ? ' (+' + waiting + ' queued)' : '')
    : waiting ? waiting + (waiting === 1 ? ' download paused' : ' downloads paused') : 'Downloads \u2013 Manage';
  bar.hidden = !current;
  if (current) setBar(bar, fraction(current));
  const playing = [...state.running].map(id => find(id)?.title).filter(Boolean);
  el('status-right').textContent = playing.length ? 'Playing ' + playing.join(', ') : 'Signed in as ' + state.user.name;
}
el('status-downloads').onclick = () => go('downloads');

function render(force) {
  if (!state.user) return;
  if (state.big) { closeMenu(); live = null; return renderBig(); }
  renderChrome(); paintStatus(); closeMenu();
  const { view } = state;
  const key = view + ':' + (view === 'game' || view === 'profile' ? state.param : '');
  const changed = shown !== key;
  // Forms are left alone by background updates so typing is never lost.
  if (!changed && !force && (view === 'settings' || (view === 'profile' && state.param === 'edit'))) return;
  if (!changed && view === 'downloads') return paintDownloads();
  const content = el('content');
  const focused = content.contains(document.activeElement) ? document.activeElement.dataset.key : null;
  const scrolls = new Map([...content.querySelectorAll('[data-scroll]')].map(node => [node.dataset.scroll, node.scrollTop]));
  if (view !== 'downloads') live = null;
  const build = { store: storeView, game: gameView, library: libraryView, downloads: downloadsView, profile: profileView, settings: settingsView }[view];
  content.className = 'view-' + view;
  content.replaceChildren(state.loading ? h('div', { class: 'page' }, h('div', { class: 'skeleton' })) : build());
  for (const node of content.querySelectorAll('[data-scroll]')) node.scrollTop = scrolls.get(node.dataset.scroll) || 0;
  if (changed) { content.scrollTop = 0; content.classList.add('enter'); }
  if (!state.loading) shown = key;
  if (focused) content.querySelector('[data-key="' + CSS.escape(focused) + '"]')?.focus({ preventScroll: true });
  paintDownloads();
}

function go(view, param = null) {
  if (!state.user) return;
  if (state.big) return openBig(view, param);
  if (view !== 'profile' || param !== 'edit') state.draft = null;
  state.view = view; state.param = param;
  render();
}

addEventListener('resize', () => { closeMenu(); paintDownloads(); });
addEventListener('keydown', event => {
  const typing = /^(INPUT|TEXTAREA)$/.test(document.activeElement?.tagName);
  if (!state.user || state.big || topDialog()) return;
  if ((event.ctrlKey && event.key.toLowerCase() === 'k') || (event.key === '/' && !typing)) {
    event.preventDefault();
    if (state.view !== 'library' && state.view !== 'store') go('store');
    const input = state.view === 'library' ? librarySearch : storeSearch;
    input.focus(); input.select();
  }
});

// The featured games rotate unless the pointer or keyboard is on them.
setInterval(() => {
  const box = el('featured');
  if (!box || box.matches(':hover') || box.contains(document.activeElement) || !el('menu').hidden || el('confirm').open ||
    document.hidden || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  // Only the carousel is replaced, so the rest of the page stays still.
  state.featured++; box.replaceWith(featured(state.games.slice(0, 6)));
}, 7000);

// A file dropped outside a drop zone must not open in place of the app.
addEventListener('dragover', event => event.preventDefault());
addEventListener('drop', event => event.preventDefault());

const shape = () => JSON.stringify([...state.queue, ...state.past].map(job => [job.id, job.state, job.finishedAt]));
function applyDownloads({ queue, history, diskRate }) {
  const before = shape();
  state.queue = queue; state.past = history; state.diskRate = diskRate;
  // Buttons change when a job changes state; otherwise only the numbers move.
  if (shape() !== before) render();
  for (const block of document.querySelectorAll('[data-job]')) {
    const job = working(block.dataset.job);
    if (!job) continue;
    setBar(block.querySelector('.bar'), fraction(job));
    block.querySelector('small').textContent = jobText(job);
  }
  paintStatus(); paintDownloads();
}
api.onDownloads(applyDownloads);
api.onDownloadDone(async () => { if (state.user) await reload(); });
api.onAchievements(async () => {
  if (!state.user) return;
  await loadAchievements();
  render();
});
api.onToasts(items => { if (state.user) announce(items); });
api.onBigPicture(() => { if (state.user) setBigPicture(true); });
api.onNotices(() => { if (state.user) loadNotices(); });
api.onPhoneLinked(phoneLinked);
api.onRunning(() => reload());

setInterval(() => {
  state.speed.shift();
  state.speed.push(currentJob()?.rate || 0);
  paintDownloads();
}, 1000);

api.downloads().then(applyDownloads).catch(error => console.error(error));
el('big-toggle').onclick = () => setBigPicture(true);
startController();
showAuth();

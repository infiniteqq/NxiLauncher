// Big Picture: a full-screen layout for a TV and a controller. Uses the same data and actions
// as the desktop screens.
const BIG_TABS = [['home', 'Home'], ['library', 'Library'], ['store', 'Store'], ['downloads', 'Downloads'], ['profile', 'Profile']];

function resetBig() {
  state.bp = { view: 'home', game: null, stack: [], focus: null, shown: null, hero: null, query: '', genre: 'All', filter: 'All' };
  bigSearchInput.value = '';
}

function setBigPicture(on) {
  if (state.big === on) return;
  state.big = on;
  document.body.classList.toggle('big', on);
  api.setFullScreen(on).catch(error => console.error(error));
  closeMenu();
  for (const id of ['crop', 'big-menu', 'osk']) if (el(id).open) el(id).close();
  if (on) playIntro(); else endIntro(true);
  if (!state.user) return on ? select(defaultChoice(el('content'))) : showAuth();
  if (on) { el('content').replaceChildren(); resetBig(); }
  else el('big').replaceChildren();
  shown = null;
  render(true);
}

/* ---------- getting around ---------- */

// Called by go(), so buttons shared with the desktop screens lead to the right place.
function openBig(view, param) {
  const bp = state.bp;
  if (view === 'game' || (view === 'library' && param)) {
    if (!(bp.view === 'game' && bp.game === param)) bp.stack.push({ view: bp.view, game: bp.game, focus: bp.focus });
    Object.assign(bp, { view: 'game', game: param, focus: null });
  } else if (view === 'settings') return openBigMenu();
  else Object.assign(bp, { view: BIG_TABS.some(([name]) => name === view) ? view : 'home', game: null, stack: [], focus: null });
  render();
}
function bigBack() {
  if (!state.user) return el('content').querySelector('.auth-card .link')?.click();
  const previous = state.bp.stack.pop();
  if (previous) { Object.assign(state.bp, previous); render(); }
  else if (state.bp.view !== 'home') openBig('home');
  else openBigMenu();
}
function bigTab(step) {
  const current = state.bp.view === 'game' ? state.bp.stack[0]?.view : state.bp.view;
  const at = Math.max(0, BIG_TABS.findIndex(([name]) => name === current));
  openBig(BIG_TABS[(at + step + BIG_TABS.length) % BIG_TABS.length][0]);
}
// X: the obvious thing to do with whatever is selected.
function bigQuickAction() {
  const node = document.activeElement;
  const game = find(node?.dataset.game || (state.bp.view === 'game' ? state.bp.game : ''));
  if (!game) return;
  const job = working(game.id);
  if (job) {
    if (job.state === 'paused') downloadAction('resume', game.id);
    else if (state.bp.view === 'downloads' && job.state !== 'installing') downloadAction('pause', game.id);
    else openBig('downloads');
  } else if (state.running.has(game.id)) toast(game.title + ' is already running');
  else if (installed(game.id)) play(game);
  else install(game);
}

const bigSearchInput = h('input', { type: 'search', maxlength: 60, 'aria-label': 'Search games' });
// A new search moves the selection to the first result.
bigSearchInput.oninput = () => { Object.assign(state.bp, { query: bigSearchInput.value.trim(), focus: null }); render(); };
function bigSearch() {
  if (state.bp.view !== 'library' && state.bp.view !== 'store') openBig('store');
  openKeyboard(bigSearchInput);
}

function openBigMenu() {
  const dialog = el('big-menu');
  if (dialog.open) return;
  const item = (label, run, kind = '') => h('button', { type: 'button', class: 'btn ' + kind, 'data-key': 'menu:' + label, onclick: () => { dialog.close(); run(); } }, label);
  const toggle = (name, label) => {
    const button = h('button', { type: 'button', class: 'btn toggle', 'data-key': 'menu:' + name, 'aria-pressed': String(!!state.settings[name]) });
    const paint = () => {
      const on = !!state.settings[name];
      button.setAttribute('aria-pressed', String(on));
      button.replaceChildren(h('span', {}, label), h('b', {}, on ? 'On' : 'Off'));
    };
    button.onclick = async () => { await attempt(async () => { state.settings = await api.setPreferences({ [name]: !state.settings[name] }); }); paint(); };
    paint();
    return button;
  };
  dialog.replaceChildren(...[
    h('h2', {}, state.user ? state.user.name : 'Big Picture'),
    item('Resume', () => {}, 'blue'),
    state.user && [toggle('startBigPicture', 'Start in Big Picture'), toggle('notifications', 'Notifications'), toggle('sound', 'Sounds'),
      toggle('uiSounds', 'Controller sounds'), toggle('forceFullscreen', 'Fullscreen games'),
      item('Start-up animation: ' + introChoiceName(), openIntroMenu)],
    item('Exit Big Picture', () => setBigPicture(false)),
    state.user && item('Sign out / switch account', signOut),
    item('Quit launcher', () => window.close())
  ].flat().filter(Boolean));
  dialog.showModal();
  select(defaultChoice(dialog));
}

// The list of start-up animations, shown in place of the menu. Choosing one plays it.
function openIntroMenu() {
  const dialog = el('big-menu');
  const current = introChoice();
  const options = INTRO_CHOICES.map(([id, name]) => {
    const button = h('button', { type: 'button', class: 'btn' + (id === current ? ' blue' : ''), 'data-key': 'menu:intro:' + id, 'aria-pressed': String(id === current),
      onclick: async () => {
        const saved = await chooseIntro(id);
        dialog.close();
        if (saved) playIntro(id);
      } }, name);
    return id === current ? autofocus(button) : button;
  });
  dialog.replaceChildren(h('h2', {}, 'Start-up animation'), h('div', { class: 'intro-options' }, options),
    h('button', { type: 'button', class: 'btn', 'data-key': 'menu:back', onclick: () => { dialog.close(); openBigMenu(); } }, 'Back'));
  dialog.showModal();
  select(defaultChoice(dialog));
}

/* ---------- pieces ---------- */

const autofocus = node => { node.setAttribute('data-autofocus', ''); return node; };
const bigButton = (label, key, onclick, kind = '') => h('button', { type: 'button', class: 'btn ' + kind, 'data-key': key, onclick }, label);

function bigStatus(game) {
  const job = working(game.id);
  if (job) return { paused: 'Paused', queued: 'Queued', installing: 'Installing' }[job.state] || 'Downloading';
  if (state.running.has(game.id)) return 'Running';
  return installed(game.id) ? 'Installed' : inLibrary(game.id) ? 'In library' : '';
}
function bigCard(game, row) {
  const status = bigStatus(game);
  return h('button', { type: 'button', class: 'big-card', 'data-key': row + ':' + game.id, 'data-game': game.id, onclick: () => go('game', game.id) },
    coverFor(game, artwork.get(game.id), 'bp-' + row),
    h('strong', {}, game.title),
    h('small', {}, status || game.genre || 'Game'));
}
function bigRow(title, row, games) {
  return games.length > 0 && h('section', { class: 'big-row' }, h('h2', {}, title),
    h('div', { class: 'big-strip', 'data-scroll': row }, games.map(game => bigCard(game, row))));
}
function bigFacts(game) {
  const entry = state.library[game.id], list = achievementsFor(game.id);
  return [
    game.genre,
    bigStatus(game),
    entry?.playSeconds && playTime(entry.playSeconds) + ' played',
    list.length > 0 && earned(list).length + ' / ' + list.length + ' achievements'
  ].filter(Boolean).join('  ·  ');
}
function bigHero(game) {
  return h('section', { id: 'big-hero', class: 'big-hero' },
    coverFor(game, artwork.get(game.id), 'bp-hero'),
    h('div', {}, h('h1', {}, game.title), h('p', { class: 'facts' }, bigFacts(game)), h('p', {}, game.description || '')));
}

/* ---------- screens ---------- */

function bigHome() {
  const games = allGames();
  const saved = games.filter(game => inLibrary(game.id));
  const recent = saved.filter(game => state.library[game.id].playedAt).sort((a, b) => state.library[b.id].playedAt - state.library[a.id].playedAt).slice(0, 8);
  const others = games.filter(game => !inLibrary(game.id));
  const hero = find(state.bp.hero) || recent[0] || saved[0] || games[0];
  if (!hero) return emptyState('No games yet', 'Add a catalog in desktop mode.');
  state.bp.hero = hero.id;
  const rows = [bigRow('Continue playing', 'recent', recent), bigRow('Your library', 'library', saved), bigRow('From the store', 'store', others)].filter(Boolean);
  const first = rows[0]?.querySelector('.big-card');
  if (first) autofocus(first);
  return [bigHero(hero), h('div', { class: 'big-rows', 'data-scroll': 'rows' }, rows)];
}

function bigGrid(view) {
  const bp = state.bp, store = view === 'store';
  const all = allGames().filter(game => store || inLibrary(game.id));
  const options = store ? genreList() : ['All', 'Installed'];
  const current = store ? bp.genre : bp.filter;
  const games = all.filter(game => matches(game, bp.query) &&
    (current === 'All' || (store ? game.genre === current : installed(game.id))));
  const cards = games.map(game => bigCard(game, 'grid'));
  if (cards.length) autofocus(cards[0]);
  return [
    h('div', { class: 'big-filters' },
      options.map(option => h('button', { type: 'button', class: 'big-chip', 'data-key': 'filter:' + option, 'aria-pressed': String(option === current),
        onclick: () => { bp[store ? 'genre' : 'filter'] = option; render(); } }, option)),
      h('button', { type: 'button', class: 'big-chip search', 'data-key': 'search', onclick: bigSearch }, glyph('y'), bp.query ? 'Search: ' + bp.query : 'Search'),
      bp.query && h('button', { type: 'button', class: 'big-chip', 'data-key': 'clear-search', onclick: () => { bp.query = bigSearchInput.value = ''; render(); } }, 'Clear')),
    cards.length ? h('div', { class: 'big-grid' }, cards)
      : emptyState(all.length ? 'No matches' : 'Your library is empty', all.length ? 'Try another filter or search.' : 'Add games from the store.',
        !all.length && autofocus(bigButton('Browse the store', 'browse', () => go('store'), 'blue')))
  ];
}

function bigGame() {
  const game = find(state.bp.game), { id } = game, entry = state.library[id], job = working(id);
  const main = autofocus(primaryButton(game, 'big-main', 'huge'));
  const list = achievementsFor(id);
  const preview = list.length ? list : (Array.isArray(game.achievements) ? game.achievements : []);
  const stat = (label, value) => value && h('div', { class: 'stat' }, h('span', {}, label), h('strong', {}, value));
  return [
    h('section', { class: 'big-game-head' },
      coverFor(game, artwork.get(id), 'bp-hero'),
      h('div', {}, h('h1', {}, game.title), h('p', { class: 'facts' }, bigFacts(game)))),
    h('div', { class: 'big-actions' },
      main,
      job && job.state !== 'installing' && job.state !== 'paused' && bigButton('Pause', 'big-pause', () => downloadAction('pause', id)),
      job && job.state !== 'installing' && bigButton('Cancel download', 'big-cancel', () => cancelDownload(job)),
      !inLibrary(id) && bigButton('Add to library', 'big-add', () => addToLibrary(game)),
      installed(id) && !state.running.has(id) && !job && bigButton('Uninstall', 'big-uninstall', () => uninstall(game)),
      inLibrary(id) && !job && !state.running.has(id) && bigButton('Remove from library', 'big-remove', () => removeFromLibrary(game)),
      bigButton('Back', 'big-back', bigBack)),
    h('div', { class: 'big-body' },
      jobBlock(id), problemFor(id),
      h('p', {}, game.about || game.description || ''),
      h('div', { class: 'big-stats' }, stat('Last played', entry && day(entry.playedAt)), stat('Play time', entry && playTime(entry.playSeconds)),
        stat('Version', state.installed[id]?.version), stat('License', game.license)),
      preview.length > 0 && [h('h2', {}, 'Achievements'),
        h('div', { class: 'achievement-grid' }, preview.map(item => {
          const card = list.length ? achievementCard(item)
            : h('article', { class: 'achievement-card' }, medal(item), h('div', {}, h('strong', {}, item.name), h('p', {}, item.description || '')));
          card.tabIndex = 0;
          card.setAttribute('data-key', 'achievement:' + item.id);
          return card;
        }))])
  ];
}

function bigJob(job, current) {
  const { id } = job, paused = job.state === 'paused';
  const button = (label, name, run, kind) => {
    const node = bigButton(label, 'bpd-' + name + ':' + id, run, kind);
    node.setAttribute('data-game', id);
    return node;
  };
  const toggle = job.state !== 'installing' && button(paused ? 'Resume' : 'Pause', 'toggle', () => downloadAction(paused ? 'resume' : 'pause', id), current ? 'blue' : '');
  if (current && toggle) autofocus(toggle);
  return h('article', { class: 'big-download' + (current ? ' current' : '') },
    coverFor(job.game, artwork.get(id), current ? 'bp-now' : 'bp-queue'),
    h('div', {}, h('h3', {}, job.title), jobBlock(id), h('small', { 'data-detail': id })),
    h('div', { class: 'row' },
      !current && job.state !== 'installing' && button('Download now', 'top', () => downloadAction('top', id)),
      toggle,
      job.state !== 'installing' && button('Cancel', 'cancel', () => cancelDownload(job))));
}
function bigDownloads() {
  const head = currentJob() || state.queue[0];
  const waiting = state.queue.filter(job => job !== head);
  return [
    h('div', { class: 'big-title' }, h('h1', {}, 'Downloads'), h('span', { 'data-speed': '' })),
    head ? bigJob(head, true) : emptyState('Nothing is downloading', 'Games you install show up here.',
      autofocus(bigButton('Browse the store', 'browse', () => go('store'), 'blue'))),
    waiting.length > 0 && [h('h2', {}, 'Up next'), waiting.map(job => bigJob(job, false))],
    state.past.length > 0 && [h('h2', {}, 'Recent'), state.past.map(entry => h('article', { class: 'big-download ' + entry.state },
      coverFor(entry.game, artwork.get(entry.id), 'bp-past'),
      h('div', {}, h('h3', {}, entry.title), h('small', {}, entry.state === 'failed' ? entry.error : installed(entry.id) ? 'Completed ' + day(entry.finishedAt) : 'Uninstalled')),
      h('div', { class: 'row' }, primaryButton(find(entry.id) || entry.game, 'bpd-past'),
        bigButton('Remove', 'bpd-dismiss:' + entry.id, () => downloadAction('dismiss', entry.id))))),
    bigButton('Clear list', 'bpd-clear', () => downloadAction('clear'))]
  ];
}
function paintBigDownloads() {
  const speed = el('big').querySelector('[data-speed]');
  if (speed) speed.textContent = currentJob() ? rate(currentJob().rate || 0) : '';
  for (const node of el('big').querySelectorAll('[data-detail]')) {
    const job = working(node.dataset.detail);
    if (job) node.textContent = joined(amount(job), eta(job));
  }
}

function bigProfile() {
  const user = state.user, level = Math.floor(state.points / XP_PER_LEVEL);
  const games = allGames().filter(game => inLibrary(game.id));
  const total = games.reduce((sum, game) => sum + (state.library[game.id].playSeconds || 0), 0);
  const stat = (label, value) => h('div', { class: 'stat' }, h('span', {}, label), h('strong', {}, value));
  const ordered = [...state.achievements].sort((a, b) => (b.unlockedAt || 0) - (a.unlockedAt || 0));
  return [
    h('section', { class: 'big-identity' }, banner(user),
      h('div', {}, avatar(user, 'huge'),
        h('div', {}, h('h1', {}, user.name), h('p', {}, user.bio || '')),
        h('div', { class: 'big-stats' }, stat('Level', level), stat('XP', state.points), stat('Games', games.length), stat('Play time', playTime(total))))),
    h('div', { class: 'big-actions' }, autofocus(bigButton('Edit profile in desktop mode', 'edit-profile', () => { setBigPicture(false); go('profile', 'edit'); }))),
    h('div', { class: 'big-body' },
      h('h2', {}, 'Achievements · ' + earned(ordered).length + ' of ' + ordered.length),
      h('div', { class: 'achievement-grid' }, ordered.map(item => {
        const card = achievementCard({ ...item, description: item.gameTitle ? item.gameTitle + ': ' + item.description : item.description });
        card.tabIndex = 0;
        card.setAttribute('data-key', 'achievement:' + item.key);
        return card;
      })))
  ];
}

/* ---------- screen ---------- */

const clockText = () => new Date().toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
setInterval(() => { const clock = document.getElementById('big-clock'); if (clock) clock.textContent = clockText(); }, 5000);

function renderBig() {
  const bp = state.bp, root = el('big');
  if (bp.view === 'game' && !state.loading && !find(bp.game)) Object.assign(bp, { view: 'home', game: null, stack: [] });
  const key = bp.view + ':' + (bp.game || '');
  const changed = bp.shown !== key;
  const scrolls = new Map([...root.querySelectorAll('[data-scroll]')].map(node => [node.dataset.scroll, [node.scrollLeft, node.scrollTop]]));
  const wanted = bp.focus;
  const build = { home: bigHome, library: () => bigGrid('library'), store: () => bigGrid('store'), game: bigGame, downloads: bigDownloads, profile: bigProfile }[bp.view];
  const section = bp.view === 'game' ? bp.stack[0]?.view : bp.view;
  const main = h('main', { id: 'big-main', class: 'big-' + bp.view, 'data-scroll': 'main:' + key }, state.loading ? h('div', { class: 'skeleton' }) : build());
  const hints = [['a', 'Select'], ['b', 'Back'], ['x', 'Play / Install'], ['y', 'Search'], ['start', 'Menu']];
  const job = currentJob();
  root.replaceChildren(
    h('header', { class: 'big-header' },
      glyph('lb'),
      h('nav', { 'aria-label': 'Big Picture sections' }, BIG_TABS.map(([name, label]) =>
        h('button', { type: 'button', 'data-key': 'tab:' + name, 'aria-current': section === name ? 'page' : null, onclick: () => openBig(name) },
          label, name === 'downloads' && state.queue.length > 0 && h('b', {}, state.queue.length)))),
      glyph('rb'),
      pad.plugged && h('span', { class: 'big-pad' }, padLogo(pad.plugged), h('span', {}, PAD_NAMES[pad.plugged])),
      h('span', { id: 'big-clock' }, clockText()),
      h('button', { type: 'button', class: 'big-user', 'data-key': 'user', 'aria-label': 'Menu', onclick: openBigMenu }, avatar(state.user), h('span', {}, state.user.name))),
    main,
    h('footer', { class: 'big-footer' },
      h('div', { class: 'big-activity' }, job ? [h('span', {}, job.title), jobBlock(job.id)] : state.running.size ? 'Playing ' + [...state.running].map(id => find(id)?.title).join(', ') : ''),
      h('div', { class: 'hints' }, hints.map(([button, label]) => h('span', {}, glyph(button), label)))));
  if (!changed) for (const node of root.querySelectorAll('[data-scroll]')) {
    const [left, top] = scrolls.get(node.dataset.scroll) || [0, 0];
    node.scrollLeft = left; node.scrollTop = top;
  }
  if (!state.loading) bp.shown = key;
  paintBigDownloads();
  // A dialog on top keeps the selection until it closes.
  if (!topDialog() && !state.loading) restoreBigFocus(wanted);
}
function restoreBigFocus(wanted = state.bp?.focus) {
  if (!state.big || !state.user) return;
  const items = focusables(el('big'));
  const main = el('big-main');
  select(items.find(node => node.dataset.key === wanted) || (main && defaultChoice(main)) || items[0]);
}

el('big').addEventListener('focusin', event => {
  const node = event.target;
  state.bp.focus = node.dataset.key || null;
  // On the home screen the large banner follows the selection.
  if (state.bp.view === 'home' && node.dataset.game && node.dataset.game !== state.bp.hero) {
    const game = find(node.dataset.game);
    if (game) { state.bp.hero = game.id; el('big-hero')?.replaceWith(bigHero(game)); }
  }
});
// When a dialog closes, put the selection back if the screen was redrawn underneath it.
for (const id of ['confirm', 'big-menu', 'osk']) el(id).addEventListener('close', () => setTimeout(() => {
  if (state.big && state.user && !topDialog() && !el('big').contains(document.activeElement)) restoreBigFocus();
}));

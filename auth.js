// Sign-in and settings screens. Uses `state`, `enter` and `render` from renderer.js.
function avatar(user, variant = '') {
  const node = h('span', { class: 'avatar ' + variant, 'aria-hidden': 'true' });
  if (user.avatarImage) node.append(h('img', { src: user.avatarImage, alt: '' }));
  else node.textContent = Array.from(user.name)[0].toUpperCase();
  node.style.background = user.color;
  return node;
}
function field(label, props) {
  const input = h(props.rows ? 'textarea' : 'input', props);
  return { input, node: h('label', { class: 'field' }, h('span', {}, label), input) };
}
const passwordField = (label, autocomplete) => field(label, { type: 'password', autocomplete, required: true, maxlength: 128 });

// A form that shows its own errors and cannot be sent twice.
function form(fields, submitLabel, submit, extra = [], kind = 'blue') {
  const problem = h('p', { class: 'problem', role: 'alert', hidden: true });
  const button = h('button', { class: 'btn large ' + kind }, submitLabel);
  const node = h('form', { class: 'form', onsubmit: async event => {
    event.preventDefault();
    if (button.disabled) return;
    button.disabled = true; problem.hidden = true;
    try { await submit(); }
    catch (error) { problem.textContent = message(error); problem.hidden = false; }
    finally { button.disabled = false; }
  } }, fields, problem, button, extra);
  return node;
}

/* ---------- sign in ---------- */

async function showAuth(mode, account) {
  let session;
  try { session = await api.session(); }
  catch (error) {
    el('content').className = 'auth-page';
    el('content').replaceChildren(h('div', { class: 'auth-card' }, h('h1', {}, 'Accounts could not be loaded'), h('p', { class: 'problem' }, message(error))));
    return;
  }
  if (!state.booted) {
    state.booted = true;
    state.boot = session.boot;
    if (session.bigPicture) setBigPicture(true);
  }
  if (session.user) return enter(session.user, session.colors);
  // On the desktop the small sign-in window takes over. This screen is Big Picture's.
  if (!state.big) return api.showLogin();
  mode ||= session.accounts.length ? 'pick' : 'create';
  const remember = h('input', { type: 'checkbox', checked: true });
  const rememberRow = h('label', { class: 'check' }, remember, h('span', {}, 'Remember me on this PC'));
  const link = (label, run) => h('button', { type: 'button', class: 'link', onclick: run }, label);
  let card;

  if (mode === 'pick') {
    card = [
      h('h1', {}, 'Who’s playing?'),
      h('div', { class: 'people' },
        session.accounts.map(person => h('button', { type: 'button', class: 'person', onclick: () => showAuth('sign-in', person) },
          avatar(person, 'big'), h('span', {}, person.name))),
        h('button', { type: 'button', class: 'person add', onclick: () => showAuth('create') },
          h('span', { class: 'avatar big', 'aria-hidden': 'true' }, '+'), h('span', {}, 'Add account')))
    ];
  } else if (mode === 'sign-in') {
    const password = passwordField('Password', 'current-password');
    card = [
      avatar(account, 'huge'),
      h('h1', {}, account.name),
      form([password.node, rememberRow], 'Sign in', async () => {
        const user = await api.signIn({ id: account.id, password: password.input.value, remember: remember.checked });
        await enter(user, session.colors);
      }),
      link('← Choose another account', () => showAuth('pick'))
    ];
  } else {
    const name = field('Account name', { type: 'text', autocomplete: 'username', required: true, maxlength: 24, spellcheck: false });
    const password = passwordField('Password (6 characters or more)', 'new-password');
    const repeat = passwordField('Confirm password', 'new-password');
    card = [
      h('h1', {}, 'Create your account'),
      form([name.node, password.node, repeat.node, rememberRow], 'Create account', async () => {
        if (password.input.value !== repeat.input.value) throw new Error('The passwords do not match.');
        const user = await api.createAccount({ name: name.input.value, password: password.input.value, remember: remember.checked });
        await enter(user, session.colors);
      }),
      h('p', { class: 'note' }, 'This account is stored only on this PC. There is no password recovery, so keep your password somewhere safe.'),
      session.accounts.length > 0 && link('← I already have an account', () => showAuth('pick'))
    ];
  }
  if (state.user) return; // Someone signed in while this screen was loading.
  el('content').className = 'auth-page';
  el('content').replaceChildren(h('div', { class: 'auth-card ' + mode }, card));
  el('content').querySelector('input:not([type=checkbox]), .person')?.focus();
}

/* ---------- settings ---------- */

function preference(name, label) {
  const box = h('input', { type: 'checkbox', checked: state.settings[name] !== false, 'data-key': 'preference:' + name });
  box.onchange = () => attempt(async () => { state.settings = await api.setPreferences({ [name]: box.checked }); });
  return h('label', { class: 'check' }, box, h('span', {}, label));
}

function settingsView() {
  const url = field('Catalog address', { type: 'url', placeholder: 'https://example.com/catalog.json', value: state.settings.catalogUrl || '', 'data-key': 'url' });
  return h('div', { class: 'page settings' },
    h('h1', {}, 'Settings'),
    h('section', { class: 'panel' },
      h('h3', {}, 'Remote catalog'),
      h('p', {}, 'Add games from a JSON catalog in the same format as catalog.json. Only use catalogs you trust, because installed games run on your PC. This applies to every account. Leave empty to use the built-in list.'),
      form([url.node], 'Save', async () => {
        await api.setCatalogUrl(url.input.value.trim()); await refresh();
        toast('Settings saved'); render(true);
      }),
      state.loadError && h('p', { class: 'problem' }, state.loadError)),
    h('section', { class: 'panel' },
      h('h3', {}, 'Notifications'),
      h('p', {}, 'Achievements, finished downloads and screenshots appear in the corner of your screen. Games running in exclusive full screen can hide them; use windowed or borderless mode to see them. Everything is also listed under the bell at the top.'),
      preference('notifications', 'Show notifications'),
      preference('sound', 'Play sounds'),
      h('div', {}, h('button', { type: 'button', class: 'btn blue', 'data-key': 'test-notification', onclick: () => attempt(() => api.testNotification()) }, 'Test notification'))),
    overlayPanel(),
    h('section', { class: 'panel' },
      h('h3', {}, 'Games and controller'),
      h('p', {}, 'Games started from here are stretched to fill their screen, without a window border. The Home button (Xbox or PS) opens a controller menu over the game or the launcher. If Windows opens Xbox Game Bar instead, turn that off in Windows Settings → Gaming → Game Bar, or hold View and Menu together.'),
      preference('forceFullscreen', 'Start games in fullscreen'),
      preference('homeButton', 'The Home button opens the controller menu'),
      preference('uiSounds', 'Play sounds when moving with a controller'),
      h('div', {}, h('button', { type: 'button', class: 'btn blue', 'data-key': 'try-menu', onclick: () => attempt(() => api.overlayPreview('pad')) }, 'Try the controller menu'))),
    phonePanel(),
    h('section', { class: 'panel' },
      h('h3', {}, 'Big Picture and controllers'),
      h('p', {}, 'A full-screen view for a TV, driven by an Xbox, PlayStation or similar controller. Press the menu button (Start or Options) or F11 to open it.'),
      preference('startBigPicture', 'Start in Big Picture mode'),
      h('div', {}, h('button', { type: 'button', class: 'btn blue', 'data-key': 'open-big', onclick: () => setBigPicture(true) }, 'Open Big Picture')),
      introPicker()),
    h('section', { class: 'panel' },
      h('h3', {}, 'Storage'),
      h('p', {}, 'Installed games are shared by all accounts and kept in the launcher’s data folder.'),
      h('div', {}, h('button', { type: 'button', class: 'btn', onclick: () => attempt(() => api.openData()) }, 'Open games folder'))),
    h('section', { class: 'panel' },
      h('h3', {}, 'About accounts'),
      h('p', {}, 'Accounts live on this PC. Passwords are stored as salted hashes and keep other users of the launcher out of your profile, but they do not encrypt files on disk.')));
}

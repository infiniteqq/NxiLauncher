// The small sign-in window shown before the launcher, and the "signing in" splash.
// Uses ui.js and the form helpers in auth.js.
const splashName = new URLSearchParams(location.search).get('splash');
let people = [], mode = 'sign-in', codeTimer = null, approved = false;

const remember = h('input', { type: 'checkbox', checked: true });
const canvas = h('canvas', { class: 'qr', role: 'img', 'aria-label': 'Sign-in code for the NXI phone app' });
const codeNote = h('p', { class: 'qr-note', role: 'status' });
const codeBox = h('div', { class: 'qr-box loading' }, canvas, h('div', { class: 'qr-done' }, h('span', {}, '✓'), h('strong', {}, 'Approved')));
const codeSide = h('section', { class: 'qr-side' },
  h('h2', {}, 'Or sign in with QR'), codeBox, codeNote);

// Shows the current code and swaps in a new one when it expires.
async function showCode() {
  clearTimeout(codeTimer);
  if (approved) return;
  try {
    const code = await api.loginCode(remember.checked);
    if (approved) return;
    drawQr(canvas, code.rows);
    codeBox.classList.remove('loading', 'failed');
    codeNote.textContent = 'Scan it with the NXI phone app. Link your phone first in Settings → Phone app.';
    codeTimer = setTimeout(showCode, Math.max(1000, code.expiresIn + 250));
  } catch (error) {
    codeBox.classList.add('failed');
    codeBox.classList.remove('loading');
    codeNote.textContent = message(error);
    codeTimer = setTimeout(showCode, 15000);
  }
}
remember.onchange = showCode;

async function enter(options) {
  clearTimeout(codeTimer);
  await api.enterLauncher(options);
}

function paint(next) {
  mode = next;
  const rememberRow = h('label', { class: 'check' }, remember, h('span', {}, 'Remember me on this PC'));
  const link = (label, run) => h('button', { type: 'button', class: 'link', onclick: run }, label);
  const name = field('Account name', { type: 'text', autocomplete: 'username', required: true, maxlength: 24, spellcheck: false });
  let side;
  if (mode === 'sign-in') {
    const password = passwordField('Password', 'current-password');
    const choose = person => { name.input.value = person.name; password.input.focus(); };
    side = [
      people.length > 0 && h('div', { class: 'faces', role: 'group', 'aria-label': 'Accounts on this PC' }, people.map(person =>
        h('button', { type: 'button', class: 'face', title: person.name, onclick: () => choose(person) }, avatar(person), h('span', {}, person.name)))),
      form([name.node, password.node, rememberRow], 'Sign in', async () => {
        const wanted = name.input.value.trim().toLowerCase();
        const person = people.find(item => item.name.toLowerCase() === wanted);
        if (!person) throw new Error('There is no account with that name on this PC.');
        await api.signIn({ id: person.id, password: password.input.value, remember: remember.checked });
        await enter();
      }),
      h('p', { class: 'switch' }, 'New here? ', link('Create a free account', () => paint('create')))
    ];
    el('login').replaceChildren(h('section', { class: 'login-side' }, side), codeSide, foot());
    if (people.length === 1) choose(people[0]); else name.input.focus();
  } else {
    const password = passwordField('Password (6 characters or more)', 'new-password');
    const repeat = passwordField('Confirm password', 'new-password');
    side = [
      form([name.node, password.node, repeat.node, rememberRow], 'Create account', async () => {
        if (password.input.value !== repeat.input.value) throw new Error('The passwords do not match.');
        await api.createAccount({ name: name.input.value, password: password.input.value, remember: remember.checked });
        await enter();
      }),
      h('p', { class: 'switch' }, people.length
        ? ['Already have an account? ', link('Sign in', () => paint('sign-in'))]
        : 'The account is stored on this PC. There is no password recovery.')
    ];
    el('login').replaceChildren(h('section', { class: 'login-side create' }, side), codeSide, foot());
    name.input.focus();
  }
}
// Carries the logo of a connected controller.
const bigLink = h('button', { type: 'button', class: 'link', onclick: () => enter({ bigPicture: true }) }, 'Use Big Picture mode (controller)');
let plugged = null;
const foot = () => h('footer', {}, bigLink);

function splash(name) {
  document.body.classList.add('splash');
  document.querySelector('.login-top').remove();
  el('login').replaceChildren(h('img', { src: 'assets/logo.png', alt: '' }),
    h('h1', {}, h('b', {}, 'NXI'), 'Launcher'), h('p', {}, 'Signing in as ' + name + '…'), h('div', { class: 'loader' }, h('i')));
}

async function start() {
  if (splashName !== null) return splash(splashName);
  try {
    const session = await api.session();
    if (session.user) return enter();
    people = session.accounts;
  } catch (error) {
    el('login').replaceChildren(h('section', { class: 'login-error' }, h('h1', {}, 'Accounts could not be loaded'), h('p', { class: 'problem' }, message(error))));
    return;
  }
  paint(people.length ? 'sign-in' : 'create');
  showCode();
}

api.onPhoneApproved(name => {
  approved = true;
  clearTimeout(codeTimer);
  codeBox.classList.add('done');
  codeNote.textContent = 'Signed in as ' + name + '.';
});
// A controller's menu button goes to Big Picture, which has its own sign-in.
let menuHeld = true;
setInterval(() => {
  const kind = pluggedPad();
  if (kind !== plugged) {
    plugged = kind;
    bigLink.replaceChildren(...(kind ? [padLogo(kind), PAD_NAMES[kind] + ' connected – open Big Picture'] : ['Use Big Picture mode (controller)']));
  }
  const pressed = [...navigator.getGamepads()].some(device => device?.connected && device.buttons[9]?.pressed);
  if (pressed && !menuHeld && document.hasFocus() && splashName === null) enter({ bigPicture: true });
  menuHeld = pressed;
}, 100);
start();

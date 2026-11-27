// Sign-in from the NXI phone app, over the local network. The protocol is in PHONE-APP.md.
// A phone is linked once by scanning a code that holds a secret key. To sign in later it signs
// the one-time number in the sign-in code with that key, so no password or key crosses the network.
const http = require('node:http');
const os = require('node:os');
const crypto = require('node:crypto');
const qrcode = require('./vendor/qrcode-generator');

const PORT = 47821, LOGIN_MS = 2 * 60 * 1000, PAIR_MS = 3 * 60 * 1000, MAX_DEVICES = 10;
const random = bytes => crypto.randomBytes(bytes).toString('base64url');

function addresses() {
  // Setting this limits sign-in to one address, for example 127.0.0.1 while testing.
  if (process.env.NXI_PHONE_HOST) return [process.env.NXI_PHONE_HOST];
  const virtual = /virtual|vethernet|vmware|vbox|hyper-v|wsl|loopback|docker|tailscale|zerotier|hamachi|vpn/i;
  const all = Object.entries(os.networkInterfaces()).flatMap(([name, list]) => list
    .filter(item => item.family === 'IPv4' && !item.internal && !item.address.startsWith('169.254.'))
    .map(item => ({ name, address: item.address })));
  const real = all.filter(item => !virtual.test(item.name));
  const home = item => item.address.startsWith('192.168.') ? 0 : 1;
  return (real.length ? real : all).sort((a, b) => home(a) - home(b)).slice(0, 3).map(item => item.address);
}

// The code as rows of 0 and 1, ready to be drawn.
function matrix(text) {
  const code = qrcode(0, 'M');
  code.addData(text, 'Byte');
  code.make();
  const size = code.getModuleCount();
  return Array.from({ length: size }, (_, row) => Array.from({ length: size }, (_, column) => code.isDark(row, column) ? '1' : '0').join(''));
}

function proofMatches(secret, text, proof) {
  const expected = crypto.createHmac('sha256', Buffer.from(secret, 'base64url')).update(text).digest();
  const given = Buffer.from(String(proof), 'base64url');
  return given.length === expected.length && crypto.timingSafeEqual(given, expected);
}

module.exports = function createPhoneLink({ accounts, launcherId, signedIn, linked }) {
  let server = null, starting = null, login = null, pairing = null;

  const devices = account => accounts.read(account, 'devices.json', []);
  const publicDevices = account => devices(account).map(({ id, name, addedAt, usedAt }) => ({ id, name, addedAt, usedAt: usedAt || null }));
  function unlink(account, id) {
    accounts.write(account, 'devices.json', devices(account).filter(device => device.id !== id));
  }

  function close() {
    login = pairing = null;
    stopWhenIdle();
  }
  // The port is only open while a code is on screen.
  function stopWhenIdle() {
    if (login || pairing || !server) return;
    server.close();
    server.closeIdleConnections();
    server = null; starting = null;
  }

  function listen(port) {
    return new Promise((resolve, reject) => {
      const next = http.createServer(handle);
      next.requestTimeout = 10000;
      next.headersTimeout = 10000;
      next.once('error', reject);
      next.listen(port, process.env.NXI_PHONE_HOST || '0.0.0.0', () => { next.off('error', reject); next.on('error', () => {}); resolve(next); });
    });
  }
  function start() {
    starting ||= listen(PORT).catch(() => listen(0)).then(next => { server = next; return next; })
      .catch(error => { starting = null; throw error; });
    return starting;
  }

  async function code(kind, extra) {
    const hosts = addresses();
    if (!hosts.length) throw new Error('Connect this PC to a network to use the phone app.');
    const running = await start();
    const query = new URLSearchParams({ v: '1', pc: launcherId(), name: os.hostname().slice(0, 40), h: hosts.join(','), p: String(running.address().port), ...extra });
    const link = 'nxilauncher://' + kind + '?' + query;
    return { link, rows: matrix(link) };
  }

  // Returns the sign-in code, making a new one when the old one has expired or been used.
  async function loginCode(remember) {
    if (!login || login.expires <= Date.now()) login = { challenge: random(24), expires: Date.now() + LOGIN_MS };
    const current = login;
    current.remember = !!remember;
    const result = await code('login', { c: current.challenge });
    return { ...result, expiresIn: current.expires - Date.now() };
  }
  function stopLogin() { login = null; stopWhenIdle(); }

  async function pairCode(account) {
    if (devices(account).length >= MAX_DEVICES) throw new Error('Unlink a phone before adding another.');
    const current = pairing = { account, id: crypto.randomUUID(), secret: random(32), expires: Date.now() + PAIR_MS };
    const result = await code('pair', { id: current.id, secret: current.secret, account: accounts.facts(account).name });
    return { ...result, expiresIn: PAIR_MS };
  }
  function stopPairing() { pairing = null; stopWhenIdle(); }

  function pair(body) {
    const current = pairing;
    if (!current || current.expires <= Date.now()) return [410, 'This code has expired. Show a new one on the PC.'];
    if (body.id !== current.id || !proofMatches(current.secret, `nxi:pair:1:${launcherId()}:${current.id}`, body.proof)) return [403, 'That phone could not be verified.'];
    const facts = accounts.facts(current.account);
    if (!facts) return [410, 'That account no longer exists.'];
    const name = String(body.device || '').replace(/[\x00-\x1f]/g, '').trim().slice(0, 40) || 'Phone';
    accounts.write(current.account, 'devices.json', [...devices(current.account), { id: current.id, secret: current.secret, name, addedAt: Date.now() }]);
    pairing = null;
    setImmediate(() => { linked(current.account, name); stopWhenIdle(); });
    return [200, facts.name];
  }

  function signIn(body) {
    const current = login;
    if (!current || current.expires <= Date.now() || body.challenge !== current.challenge) return [410, 'This code has expired. Scan the new one.'];
    for (const account of accounts.list()) {
      const list = devices(account.id), device = list.find(item => item.id === body.id);
      if (!device) continue;
      if (!proofMatches(device.secret, `nxi:login:1:${launcherId()}:${current.challenge}:${device.id}`, body.proof)) break;
      login = null; // Each code works once.
      device.usedAt = Date.now();
      accounts.write(account.id, 'devices.json', list);
      setImmediate(() => { signedIn(account.id, current.remember); stopWhenIdle(); });
      return [200, account.name];
    }
    return [403, 'This phone is not linked to this PC.'];
  }

  function reply(response, status, value) {
    response.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'Connection': 'close' });
    response.end(JSON.stringify(value));
  }
  function handle(request, response) {
    // Web pages send an Origin header; the phone app does not need to.
    if (request.headers.origin) return reply(response, 403, { ok: false, error: 'Not allowed.' });
    if (request.method === 'GET' && request.url === '/v1/hello') return reply(response, 200, { ok: true, app: 'NXILauncher', v: 1, pc: launcherId() });
    const run = { '/v1/pair': pair, '/v1/login': signIn }[request.url];
    if (request.method !== 'POST' || !run) return reply(response, 404, { ok: false, error: 'Not found.' });
    let text = '';
    request.setEncoding('utf8');
    request.on('data', chunk => { text += chunk; if (text.length > 2048) request.destroy(); });
    request.on('error', () => {});
    request.on('end', () => {
      let body;
      try { body = JSON.parse(text); } catch {}
      if (!body || typeof body !== 'object') return reply(response, 400, { ok: false, error: 'Send JSON.' });
      try {
        const [status, value] = run(body);
        reply(response, status, status === 200 ? { ok: true, account: value } : { ok: false, error: value });
      } catch (error) {
        console.warn('Phone request failed:', error.message);
        reply(response, 500, { ok: false, error: 'The launcher could not complete that.' });
      }
    });
  }

  return { loginCode, stopLogin, pairCode, stopPairing, devices: publicDevices, unlink, close };
};

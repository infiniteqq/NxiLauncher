// Local accounts: each person on this PC gets a password, a profile and their own library.
// Passwords are stored only as salted scrypt hashes.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const scrypt = require('node:util').promisify(crypto.scrypt);

const COLORS = ['#1a9fff', '#5ba32b', '#c2571a', '#8e44ad', '#c0392b', '#16807a', '#b58900', '#5c6b7a'];

module.exports = function createAccounts(baseDir) {
  const indexFile = () => path.join(baseDir(), 'accounts.json');
  const accountDir = id => path.join(baseDir(), 'accounts', id);
  const libraryFile = id => path.join(accountDir(id), 'library.json');
  const failures = new Map();
  let session; // undefined until first read, then an account ID or null

  // A missing file is normal. A damaged one must not be silently replaced.
  function read(file, fallback) {
    let text;
    try { text = fs.readFileSync(file, 'utf8'); }
    catch (error) { if (error.code === 'ENOENT') return fallback; throw error; }
    try { return JSON.parse(text); }
    catch { throw new Error(path.basename(file) + ' is damaged. Move it out of the data folder and try again.'); }
  }
  function write(file, value) {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file + '.tmp', JSON.stringify(value, null, 2));
    fs.renameSync(file + '.tmp', file);
  }
  const index = () => read(indexFile(), { accounts: [], remembered: null });
  function image(a, kind) {
    if (!a[kind]) return null;
    try { return 'data:image/jpeg;base64,' + fs.readFileSync(path.join(accountDir(a.id), kind + '.jpg')).toString('base64'); }
    catch { return null; }
  }
  // Banners are larger and only needed on the signed-in person's own profile.
  const publicProfile = (a, full) => a && { id: a.id, name: a.name, color: a.color, bio: a.bio, favorite: a.favorite || null, createdAt: a.createdAt,
    avatarImage: image(a, 'avatar'), bannerImage: full ? image(a, 'banner') : null };
  const profile = id => publicProfile(index().accounts.find(a => a.id === id), true) || null;

  function currentId() {
    if (session === undefined) {
      const data = index();
      session = data.accounts.some(a => a.id === data.remembered) ? data.remembered : null;
    }
    return session;
  }
  const current = () => profile(currentId());
  // Cheap to call often: no pictures are read.
  function facts(id) {
    const account = index().accounts.find(a => a.id === id);
    return account ? { name: account.name, hasAvatar: !!account.avatar } : null;
  }
  function requireId() {
    const id = currentId();
    if (!id || !index().accounts.some(a => a.id === id)) throw new Error('Sign in first.');
    return id;
  }
  const list = () => index().accounts.map(a => publicProfile(a));

  function checkName(name, accounts, ownId) {
    name = String(name || '').trim().replace(/\s+/g, ' ');
    if (!/^[\p{L}\p{N} _.-]{3,24}$/u.test(name)) throw new Error('Account names are 3 to 24 letters, numbers, spaces, dots, dashes or underscores.');
    if (accounts.some(a => a.id !== ownId && a.name.toLowerCase() === name.toLowerCase())) throw new Error('That account name is already taken.');
    return name;
  }

  function checkPassword(password) {
    if (typeof password !== 'string' || password.length < 6 || password.length > 128) throw new Error('Use a password of 6 to 128 characters.');
  }
  async function secret(password) {
    const salt = crypto.randomBytes(16);
    return { salt: salt.toString('hex'), hash: (await scrypt(password, salt, 64)).toString('hex') };
  }
  async function verify(id, password) {
    const account = index().accounts.find(a => a.id === id);
    if (!account) throw new Error('That account no longer exists.');
    const record = failures.get(id) || { count: 0, until: 0 };
    if (record.until > Date.now()) throw new Error('Too many wrong passwords. Wait ' + Math.ceil((record.until - Date.now()) / 1000) + ' seconds.');
    // Count the attempt before hashing so parallel guesses cannot slip past the limit.
    record.count++;
    if (record.count >= 5) { record.until = Date.now() + 30000; record.count = 0; }
    failures.set(id, record);
    const actual = await scrypt(String(password).slice(0, 128), Buffer.from(account.salt, 'hex'), 64);
    if (!crypto.timingSafeEqual(actual, Buffer.from(account.hash, 'hex'))) throw new Error('Wrong password.');
    failures.delete(id);
  }
  function start(data, id, remember) {
    session = id;
    data.remembered = remember ? id : null;
    write(indexFile(), data);
    return current();
  }

  async function create({ name, password, remember } = {}) {
    checkName(name, index().accounts);
    checkPassword(password);
    const hashed = await secret(password);
    // Read after hashing so a second request cannot overwrite this one.
    const data = index();
    name = checkName(name, data.accounts);
    const account = { id: crypto.randomUUID(), name, ...hashed, color: COLORS[data.accounts.length % COLORS.length], bio: '', createdAt: Date.now() };
    data.accounts.push(account);
    return start(data, account.id, remember);
  }
  async function signIn({ id, password, remember } = {}) {
    await verify(id, password);
    return start(index(), id, remember);
  }
  // Used when a linked phone has already proved who is signing in.
  function signInTrusted(id, remember) {
    const data = index();
    if (!data.accounts.some(a => a.id === id)) throw new Error('That account no longer exists.');
    return start(data, id, remember);
  }
  const checkOwnPassword = password => verify(requireId(), password);
  function signOut() {
    const data = index();
    session = null; data.remembered = null;
    write(indexFile(), data);
  }
  function update({ name, color, bio, favorite } = {}) {
    const id = requireId(), data = index(), account = data.accounts.find(a => a.id === id);
    if (name !== undefined) account.name = checkName(name, data.accounts, id);
    if (COLORS.includes(color)) account.color = color;
    if (typeof bio === 'string') account.bio = bio.trim().slice(0, 200);
    if (favorite !== undefined) account.favorite = typeof favorite === 'string' ? favorite.slice(0, 128) || null : null;
    write(indexFile(), data);
    return profile(id);
  }
  // The window crops and re-encodes pictures, so only a modest JPEG is ever accepted.
  function setImage(kind, bytes) {
    const id = requireId();
    if (!['avatar', 'banner'].includes(kind)) throw new Error('Unknown picture type.');
    const file = path.join(accountDir(id), kind + '.jpg');
    if (bytes) {
      if (!(bytes instanceof Uint8Array) || bytes.length > 2 * 1024 * 1024) throw new Error('That picture is too large.');
      if (bytes[0] !== 0xff || bytes[1] !== 0xd8 || bytes[2] !== 0xff) throw new Error('That picture could not be saved.');
      fs.mkdirSync(accountDir(id), { recursive: true });
      fs.writeFileSync(file + '.tmp', bytes);
      fs.renameSync(file + '.tmp', file);
    } else fs.rmSync(file, { force: true });
    const data = index();
    data.accounts.find(a => a.id === id)[kind] = bytes ? Date.now() : null;
    write(indexFile(), data);
    return profile(id);
  }
  async function changePassword({ oldPassword, newPassword } = {}) {
    const id = requireId();
    checkPassword(newPassword);
    await verify(id, oldPassword);
    const hashed = await secret(newPassword), data = index();
    Object.assign(data.accounts.find(a => a.id === id), hashed);
    write(indexFile(), data);
    // A new password unlinks every phone.
    fs.rmSync(path.join(accountDir(id), 'devices.json'), { force: true });
  }
  async function destroy(password) {
    const id = requireId();
    await verify(id, password);
    const data = index();
    data.accounts = data.accounts.filter(a => a.id !== id);
    data.remembered = null; session = null;
    write(indexFile(), data);
    fs.rmSync(accountDir(id), { recursive: true, force: true });
  }

  const library = id => read(libraryFile(id), {});
  function save(id, gameId, changes) {
    // The account may have been deleted while a download or game was running.
    if (!index().accounts.some(a => a.id === id)) return null;
    const games = library(id);
    games[gameId] = { addedAt: Date.now(), playSeconds: 0, ...games[gameId], ...changes };
    write(libraryFile(id), games);
    return games[gameId];
  }
  function forget(id, gameId) {
    const games = library(id);
    delete games[gameId];
    write(libraryFile(id), games);
  }
  // Local calendar day, used to count how many different days a game was played.
  const today = () => { const d = new Date(); return [d.getFullYear(), d.getMonth() + 1, d.getDate()].join('-'); };
  const withToday = days => [...new Set([...(days || []), today()])].slice(-400);
  function addPlayTime(id, gameId, seconds) {
    const entry = library(id)[gameId];
    if (entry && seconds > 0) save(id, gameId, { playSeconds: (entry.playSeconds || 0) + seconds, playedAt: Date.now(), days: withToday(entry.days) });
  }
  function recordLaunch(id, gameId, game) {
    const entry = library(id)[gameId];
    save(id, gameId, { game, launches: (entry?.launches || 0) + 1, playedAt: Date.now(), days: withToday(entry?.days) });
  }

  // Other per-account files, such as achievements.
  const readFile = (id, name, fallback) => read(path.join(accountDir(id), name), fallback);
  function writeFile(id, name, value) {
    if (index().accounts.some(a => a.id === id)) write(path.join(accountDir(id), name), value);
  }

  return { COLORS, list, current, currentId, facts, profile, requireId, create, signIn, signInTrusted, checkOwnPassword, signOut, update, setImage, changePassword, destroy, library, save, forget,
    addPlayTime, recordLaunch, dir: accountDir, read: readFile, write: writeFile };
};

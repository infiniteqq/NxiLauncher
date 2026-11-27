// Looks up cover artwork on the public Steam store search, matching exact titles only.
const fs = require('node:fs');
const path = require('node:path');
const { app } = require('electron');

const pending = new Map();
const queue = [];
let running = 0, offlineUntil = 0, cache;
const day = 86400000;
function cachePath() { return path.join(app.getPath('userData'), 'artwork.json'); }
function records() {
  if (!cache) {
    try { cache = new Map(JSON.parse(fs.readFileSync(cachePath(), 'utf8'))); }
    catch { cache = new Map(); }
  }
  return cache;
}
// "Luanti (Minetest)" is listed on stores without the part in brackets.
function clean(title) {
  return title.replace(/\s*\([^)]*\)\s*$/, '').trim() || title;
}
function key(title) {
  return title.replace(/[™®©]/g, '').normalize('NFKD').toLowerCase()
    .replace(/&/g,' and ').replace(/[^a-z0-9 ]/g,' ').replace(/\bthe\b/g,' ').replace(/\s+/g,' ').trim();
}
async function resolveTitle(title) {
  const term = clean(title), id = key(term);
  if (!id) return null;
  const saved = records().get(id);
  if (saved?.until > Date.now()) return saved.value;
  if (offlineUntil > Date.now()) return null;
  if (pending.has(id)) return pending.get(id);
  const promise = new Promise(resolve => queue.push({term, id, resolve}));
  pending.set(id, promise); pump(); return promise;
}
function pump() {
  while (running < 3 && queue.length) {
    const job = queue.shift(); running++;
    search(job).then(job.resolve, () => job.resolve(null)).finally(() => {
      pending.delete(job.id); running--; pump();
    });
  }
}
async function search({term, id}) {
  if (offlineUntil > Date.now()) return null;
  try {
    const params = new URLSearchParams({term, l:'english', cc:'US'});
    const response = await fetch('https://store.steampowered.com/api/storesearch/?' + params, {signal:AbortSignal.timeout(6000)});
    if (!response.ok) throw Error('Artwork unavailable');
    const data = await response.json();
    const matches = (data.items || []).filter(item => key(item.name || '') === id && Number.isSafeInteger(item.id));
    const item = matches.length === 1 ? matches[0] : null;
    const base = item && 'https://shared.fastly.steamstatic.com/store_item_assets/steam/apps/' + item.id + '/';
    const value = item ? {image: base + 'header.jpg', hero: base + 'library_hero.jpg', alternateImage: item.tiny_image} : null;
    records().set(id, {value, until:Date.now() + (value ? 30*day : day)});
    try { const file=cachePath(); fs.writeFileSync(file+'.tmp',JSON.stringify([...records()])); fs.renameSync(file+'.tmp',file); } catch {}
    return value;
  } catch { offlineUntil = Date.now()+30000; return null; }
}
module.exports = {resolveTitle};

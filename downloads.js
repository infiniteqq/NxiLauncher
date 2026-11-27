// Download manager: one transfer at a time, with a queue, pause and resume, and a saved history.
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const https = require('node:https');
const { spawn } = require('node:child_process');
const { Transform } = require('node:stream');
const { pipeline } = require('node:stream/promises');

const HISTORY_LIMIT = 50;

// resolve(game) gives {url, version}; unpack(job, archive, signal) installs a finished archive.
module.exports = function createDownloads({ stateDir, resolve, unpack, changed, finished, sampleDisk = true }) {
  let state = null, current = null, sampler = null, diskRate = null, closing = false;
  const stateFile = () => path.join(stateDir(), 'downloads.json');
  const partFile = id => path.join(stateDir(), 'downloads', id + '.part');
  const partSize = id => fs.statSync(partFile(id), { throwIfNoEntry: false })?.size || 0;
  const removePart = id => fs.rmSync(partFile(id), { force: true });

  function data() {
    if (state) return state;
    let saved = {};
    try { saved = JSON.parse(fs.readFileSync(stateFile(), 'utf8')); } catch {}
    state = {
      queue: (Array.isArray(saved.queue) ? saved.queue : []).filter(job => job?.id && job.game),
      history: Array.isArray(saved.history) ? saved.history : []
    };
    // Nothing restarts by itself after the launcher was closed.
    for (const job of state.queue) Object.assign(job, { state: 'paused', rate: null, received: partSize(job.id) });
    return state;
  }
  function save() {
    fs.mkdirSync(stateDir(), { recursive: true });
    fs.writeFileSync(stateFile() + '.tmp', JSON.stringify(data()));
    fs.renameSync(stateFile() + '.tmp', stateFile());
  }
  const find = id => data().queue.find(job => job.id === id);

  function snapshot() {
    const queue = data().queue.map(({ id, game, title, state, label, received, total, rate, version, addedAt }) =>
      ({ id, game, title, state, label, received, total, rate, version, addedAt }));
    const history = data().history.map(({ id, game, title, state, error, total, seconds, version, finishedAt }) =>
      ({ id, game, title, state, error, total, seconds, version, finishedAt }));
    return { queue, history, diskRate };
  }
  function publish(persist = true) {
    if (persist) save();
    changed(snapshot());
  }

  /* ---------- disk speed ---------- */

  function startSampler() {
    if (!sampleDisk || sampler) return;
    const script = "$ErrorActionPreference='Stop'; while ($true) { $s=Get-CimInstance Win32_PerfFormattedData_PerfDisk_PhysicalDisk -Filter \"Name='_Total'\"; if ($null -ne $s.DiskWriteBytesPersec) { [Console]::WriteLine($s.DiskWriteBytesPersec) }; Start-Sleep -Seconds 1 }";
    const child = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], { windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] });
    sampler = child;
    require('node:readline').createInterface({ input: child.stdout }).on('line', line => {
      if (sampler === child && /^\d+$/.test(line)) diskRate = Number(line);
    });
    const closed = () => { if (sampler === child) { sampler = null; diskRate = null; } };
    child.on('error', closed); child.on('close', closed);
  }
  function stopSampler() {
    const child = sampler;
    sampler = null; diskRate = null;
    child?.kill();
  }

  /* ---------- transfer ---------- */

  function request(url, headers, signal, redirects = 6) {
    return new Promise((done, fail) => {
      const lib = url.startsWith('https') ? https : http;
      const req = lib.get(url, { headers, signal, timeout: 30000 }, res => {
        if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
          res.resume();
          if (!redirects) return fail(new Error('Too many redirects'));
          return done(request(new URL(res.headers.location, url).href, headers, signal, redirects - 1));
        }
        done(res);
      });
      req.on('timeout', () => req.destroy(new Error('The server stopped responding.')));
      req.on('error', fail);
    });
  }
  // Only a strong ETag or a date can safely prove that a partial file still matches.
  const validatorOf = headers => (headers.etag && !headers.etag.startsWith('W/') ? headers.etag : headers['last-modified']) || null;

  async function fetchFile(job, signal, mayRestart = true) {
    const part = partFile(job.id);
    fs.mkdirSync(path.dirname(part), { recursive: true });
    let have = partSize(job.id);
    if (job.total && have === job.total) { job.received = have; return; }
    if (!job.validator || (job.total && have > job.total)) have = 0;
    const headers = { 'User-Agent': 'game-launcher' };
    if (have) { headers.Range = 'bytes=' + have + '-'; headers['If-Range'] = job.validator; }
    const res = await request(job.url, headers, signal);
    const validator = validatorOf(res.headers);
    const range = /^bytes (\d+)-\d+\/(\d+)$/.exec(res.headers['content-range'] || '');
    const restart = () => {
      res.destroy(); removePart(job.id); job.validator = null; job.total = null;
      if (!mayRestart) throw new Error('The server could not resume this download.');
      return fetchFile(job, signal, false);
    };
    if (res.statusCode === 416) return restart();
    if (res.statusCode === 206) {
      if (!have || !range || Number(range[1]) !== have || (validator && validator !== job.validator)) return restart();
      job.total = Number(range[2]);
    } else if (res.statusCode === 200) {
      have = 0;
      job.total = Number(res.headers['content-length']) || null;
      job.validator = validator;
    } else {
      res.destroy();
      throw new Error('Download failed: HTTP ' + res.statusCode);
    }
    job.received = have; job.label = 'Downloading'; job.rate = null;
    publish();
    let previous = have, last = Date.now();
    const tick = setInterval(() => {
      const now = Date.now();
      job.rate = (job.received - previous) * 1000 / Math.max(1, now - last);
      previous = job.received; last = now;
      publish(false);
    }, 1000);
    const count = new Transform({ transform(chunk, _encoding, next) { job.received += chunk.length; next(null, chunk); } });
    try { await pipeline(res, count, fs.createWriteStream(part, { flags: have ? 'a' : 'w' }), { signal }); }
    finally { clearInterval(tick); }
    if (job.total && job.received !== job.total) throw new Error('The download was incomplete.');
    job.total = job.received;
  }

  function settle(job, status, error) {
    const list = data();
    list.queue.splice(list.queue.indexOf(job), 1);
    const { id, game, title, account, url, validator, total, version } = job;
    const entry = { id, game, title, account, url, validator, total, version, state: status, error, seconds: (job.seconds || 0) + (Date.now() - job.activeSince) / 1000, finishedAt: Date.now() };
    list.history = [entry, ...list.history.filter(old => old.id !== id)].slice(0, HISTORY_LIMIT);
    publish();
    finished(entry);
  }

  async function run(job, signal) {
    try {
      if (!job.url || job.stale) {
        job.label = 'Finding latest version';
        publish();
        const next = await resolve(job.game);
        signal.throwIfAborted();
        // A newer release means the partial file belongs to something else.
        if (next.url !== job.url) { removePart(job.id); job.validator = null; job.total = null; job.received = 0; }
        job.url = next.url; job.version = next.version; job.stale = false;
      }
      await fetchFile(job, signal);
      signal.throwIfAborted();
      job.state = 'installing'; job.label = 'Installing'; job.rate = null;
      publish();
      try { await unpack(job, partFile(job.id), signal); }
      catch (error) { if (!signal.aborted) removePart(job.id); throw error; }
      removePart(job.id);
      settle(job, 'complete');
    } catch (error) {
      if (!signal.aborted) return settle(job, 'failed', error.message || String(error));
      // Paused jobs keep their partial file; cancelled jobs have left the queue.
      if (!data().queue.some(other => other.id === job.id)) removePart(job.id);
      // Bytes still in memory were dropped, so report what is really on disk.
      else job.received = partSize(job.id);
    }
  }

  function pump() {
    if (current || closing) return;
    const job = data().queue.find(item => item.state === 'queued');
    if (!job) return stopSampler();
    const controller = new AbortController();
    job.state = 'active'; job.activeSince = Date.now(); job.label = 'Starting'; job.rate = null;
    current = { job, controller };
    startSampler();
    publish();
    current.done = run(job, controller.signal)
      .catch(error => console.error('Download manager:', error))
      .finally(() => {
        if (controller.signal.aborted) job.seconds = (job.seconds || 0) + (Date.now() - job.activeSince) / 1000;
        current = null;
        pump();
        publish();
      });
  }

  function interrupt(job, nextState) {
    job.state = nextState; job.rate = null;
    if (current?.job === job) current.controller.abort();
  }

  /* ---------- commands ---------- */

  function enqueue(game, account, previous = {}) {
    const existing = find(game.id);
    if (existing) { if (existing.state === 'paused') resume(game.id); return; }
    const { url, validator, total, version } = previous;
    data().history = data().history.filter(entry => entry.id !== game.id);
    data().queue.push({ id: game.id, game, title: game.title, account, state: 'queued', label: 'Queued', received: partSize(game.id), total: total || null,
      url, validator, version, stale: !!url, addedAt: Date.now() });
    publish(); pump();
  }
  function pause(id) {
    const job = find(id);
    if (!job) return;
    if (job.state === 'installing') throw new Error('Installing cannot be paused.');
    job.label = 'Paused';
    interrupt(job, 'paused');
    publish();
  }
  function resume(id) {
    const job = find(id);
    if (!job || job.state !== 'paused') return;
    job.state = 'queued'; job.label = 'Queued';
    publish(); pump();
  }
  // Moves a job to the front and starts it now; whatever was running goes back in line.
  function prioritize(id) {
    const job = find(id);
    if (!job || job.state === 'installing' || job.state === 'active') return;
    const { queue } = data();
    queue.splice(queue.indexOf(job), 1);
    queue.unshift(job);
    job.state = 'queued'; job.label = 'Queued';
    if (current?.job.state === 'active') { current.job.label = 'Queued'; interrupt(current.job, 'queued'); }
    publish(); pump();
  }
  function cancel(id) {
    const job = find(id);
    if (!job) return;
    if (job.state === 'installing') throw new Error('Installing cannot be cancelled.');
    data().queue.splice(data().queue.indexOf(job), 1);
    if (current?.job === job) current.controller.abort(); else removePart(id);
    publish();
  }
  function retry(id, account) {
    const entry = data().history.find(item => item.id === id && item.state === 'failed');
    if (entry) enqueue(entry.game, account, entry);
  }
  function dismiss(id) {
    data().history = data().history.filter(entry => entry.id !== id);
    if (!find(id)) removePart(id);
    publish();
  }
  function clear() {
    for (const entry of data().history) if (!find(entry.id)) removePart(entry.id);
    data().history = [];
    publish();
  }
  function stop() {
    closing = true; // Nothing further in the queue may start.
    if (current) { current.job.label = 'Paused'; interrupt(current.job, 'paused'); }
    stopSampler();
    if (state) save();
  }

  return { snapshot, enqueue, pause, resume, prioritize, cancel, retry, dismiss, clear, stop, has: id => !!find(id), idle: () => current?.done };
};

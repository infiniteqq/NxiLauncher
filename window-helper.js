// Keeps window-helper.ps1 running while the launcher is open. Every question has a time limit and
// answers null if it cannot be answered, so the launcher still works without it.
const path = require('node:path');
const { spawn } = require('node:child_process');

module.exports = function createWindowHelper(onEvent = () => {}) {
  let child = null, ready = false, count = 0;
  const waiting = new Map();

  function finish(target) {
    if (child !== target) return;
    child = null; ready = false;
    for (const done of waiting.values()) done(null);
  }
  function start() {
    if (child || process.platform !== 'win32') return;
    const shell = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
    const next = child = spawn(shell, ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', path.join(__dirname, 'window-helper.ps1')],
      { windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'] });
    let buffer = '';
    next.stdout.setEncoding('utf8');
    next.stdout.on('data', text => {
      buffer += text;
      const lines = buffer.split(/\r?\n/);
      buffer = lines.pop();
      for (const line of lines) {
        if (line === 'ready') { ready = true; continue; }
        const [number, ...values] = line.split(' ');
        if (number === 'event') onEvent(values[0]);
        else waiting.get(Number(number))?.(values);
      }
    });
    next.stdin.on('error', () => {});
    next.once('error', error => { console.warn('Window helper unavailable:', error.message); finish(next); });
    next.once('exit', () => finish(next));
  }
  function stop() {
    const target = child;
    if (!target) return;
    finish(target);
    target.stdin.end();
    setTimeout(() => target.kill(), 1000).unref();
  }
  function ask(command, limit = 500) {
    if (!ready) return Promise.resolve(null);
    return new Promise(resolve => {
      const number = ++count;
      const timer = setTimeout(() => done(null), limit);
      const done = values => { clearTimeout(timer); waiting.delete(number); resolve(values); };
      waiting.set(number, done);
      child.stdin.write(number + ' ' + command + '\n');
    });
  }
  // The window in front, as { handle, rect } in screen pixels.
  async function foreground() {
    const values = await ask('foreground');
    if (!values || values.length < 5) return null;
    const [handle, left, top, right, bottom] = values.map(Number);
    return handle ? { handle, rect: { left, top, right, bottom } } : null;
  }
  const focus = async handle => (await ask('focus ' + handle))?.[0] === 'True';
  // Makes a game's window cover its screen: 'none', 'waiting', 'filled', 'full' or null.
  const fill = async process => (await ask('fill ' + process, 1500))?.[0] ?? null;
  const volume = async change => (await ask('volume ' + change))?.[0] === 'True';

  return { start, stop, foreground, focus, fill, volume };
};

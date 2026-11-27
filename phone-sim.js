// Stands in for the phone app, for testing and as an example of the protocol (see PHONE-APP.md).
//   node phone-sim.js "nxilauncher://pair?..."     link this "phone" to an account
//   node phone-sim.js "nxilauncher://login?..."    sign in with it
// The linked keys are kept in phone-sim.json beside where you run it (or the file in NXI_SIM_FILE).
const fs = require('node:fs');
const crypto = require('node:crypto');

const store = process.env.NXI_SIM_FILE || 'phone-sim.json';
const read = () => { try { return JSON.parse(fs.readFileSync(store, 'utf8')); } catch { return {}; } };
const sign = (secret, text) => crypto.createHmac('sha256', Buffer.from(secret, 'base64url')).update(text).digest('base64url');

async function post(hosts, port, path, body) {
  let last;
  for (const host of hosts) {
    try {
      const response = await fetch(`http://${host}:${port}${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(5000) });
      return await response.json();
    } catch (error) { last = error; }
  }
  throw new Error('Could not reach the PC: ' + last.message);
}

async function main(text) {
  const link = new URL(text);
  const q = Object.fromEntries(link.searchParams), hosts = q.h.split(','), known = read();
  if (link.hostname === 'pair') {
    const result = await post(hosts, q.p, '/v1/pair', { id: q.id, device: 'Test phone', proof: sign(q.secret, `nxi:pair:1:${q.pc}:${q.id}`) });
    if (result.ok) {
      known[q.pc] = { id: q.id, secret: q.secret, account: result.account };
      fs.writeFileSync(store, JSON.stringify(known, null, 2));
    }
    return result;
  }
  if (link.hostname === 'login') {
    const key = known[q.pc];
    if (!key) throw new Error('This phone has not been linked to that PC yet.');
    return post(hosts, q.p, '/v1/login', { id: key.id, challenge: q.c, proof: sign(key.secret, `nxi:login:1:${q.pc}:${q.c}:${key.id}`) });
  }
  throw new Error('Not an NXILauncher code.');
}

main(process.argv[2] || '').then(result => console.log(JSON.stringify(result)))
  .catch(error => { console.error(error.message); process.exitCode = 1; });

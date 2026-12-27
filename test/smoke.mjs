// Smoke test: npm test. Starts its own `wrangler dev` with a throwaway database, so your local data is not touched.
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const PORT = 8797;
const B = `http://localhost:${PORT}`;
const USER = 'smoke-admin', PASS = crypto.randomUUID();
const WRANGLER = 'node_modules/wrangler/bin/wrangler.js';
const dir = mkdtempSync(join(tmpdir(), 'dev-monitor-'));
execFileSync(process.execPath, [WRANGLER, 'd1', 'migrations', 'apply', 'DB', '--local', '--persist-to', dir], { env: { ...process.env, CI: '1' } });
const server = spawn(process.execPath, [WRANGLER, 'dev', '--test-scheduled', '--port', String(PORT), '--persist-to', dir], { stdio: 'ignore', detached: process.platform !== 'win32' });
process.on('exit', () => {
  // wrangler starts child processes: stop the whole tree
  try {
    if (process.platform === 'win32') execFileSync('taskkill', ['/pid', String(server.pid), '/t', '/f'], { stdio: 'ignore' });
    else process.kill(-server.pid);
  } catch {} // already stopped
  try { rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); } catch {} // still locked: it is in the temp folder anyway
});

let cookie = '';
const call = async (path, { method = 'GET', body, headers = {} } = {}) => {
  const r = await fetch(B + path, { method, headers: { cookie, 'content-type': 'application/json', ...headers }, body: body && JSON.stringify(body) });
  const set = r.headers.get('set-cookie');
  if (set) cookie = set.split(';')[0];
  return { status: r.status, data: await r.json().catch(() => null) };
};
for (let i = 0; ; i++) {
  assert.equal(server.exitCode, null, 'wrangler dev stopped');
  try { await fetch(B); break; } catch (e) { if (i === 60) throw e; await new Promise((r) => setTimeout(r, 1000)); }
}

// ---- login ----
assert.equal((await call('/admin/api/state')).status, 401);
assert.equal((await call('/auth/status')).data.needsSetup, true);
assert.equal((await call('/auth/setup', { method: 'POST', body: { username: USER, password: 'short' } })).status, 400);
assert.equal((await call('/auth/setup', { method: 'POST', body: { username: USER, password: PASS } })).status, 200);
assert.equal((await call('/auth/setup', { method: 'POST', body: { username: 'x', password: 'xxxxxxxxxxxx' } })).status, 409); // closed once an admin exists
assert.equal((await call('/auth/login', { method: 'POST', body: { username: USER, password: PASS } })).status, 200);
assert.equal((await call('/auth/logout', { method: 'POST' })).status, 200);
assert.equal((await call('/admin/api/state')).status, 401);
assert.equal((await call('/auth/login', { method: 'POST', body: { username: USER, password: 'wrong-password' } })).status, 401);
assert.equal((await call('/auth/login', { method: 'POST', body: { username: USER, password: PASS }, headers: { origin: 'https://evil.example' } })).status, 403);
assert.equal((await call('/auth/login', { method: 'POST', body: { username: USER, password: PASS } })).status, 200);
assert.match(cookie, /^dm_session=[0-9a-f]{64}$/);
assert.deepEqual((await call('/auth/status')).data, { needsSetup: false, signedIn: true, username: USER });
const page = await (await fetch(B + '/')).text();
assert.match(page, /Dev Monitor/);
for (const [, src] of page.matchAll(/(?:src|href)="(\/[^"]+)"/g)) assert.equal((await fetch(B + src)).status, 200, src);

const FAKE = '123456789:AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA';
let r = await call('/admin/api/config', { method: 'PUT', body: {
  channels: [{ id: 'new-1', name: 'ops-telegram', chat_id: '-100123', bot_token: FAKE }],
  monitors: [
    { id: 'new-2', name: 'self', url: B + '/index.html', method: 'GET', expect: '200', keyword: 'Dev Monitor', interval_min: 1, fail_threshold: 1, timeout_s: 5, enabled: true, channel_ids: ['new-1'] },
    { id: 'new-3', name: 'missing', url: B + '/nope', method: 'GET', expect: '200', keyword: '', interval_min: 1, fail_threshold: 2, timeout_s: 5, enabled: true, channel_ids: ['new-1'] },
  ],
  keys: [],
} });
assert.equal(r.status, 200, JSON.stringify(r.data));
const st = r.data;
assert.equal(st.channels[0].token_hint, 'AAAA');
assert.ok(!JSON.stringify(st).includes(FAKE), 'bot token must never be returned');
const ch = st.channels[0].id;
assert.deepEqual(st.monitors.find((m) => m.name === 'self').channel_ids, [ch]);

// validation
r = await call('/admin/api/config', { method: 'PUT', body: { ...st, monitors: [{ ...st.monitors[0], url: 'ftp://x' }], keys: [] } });
assert.equal(r.status, 400);

// cron run
await fetch(B + '/__scheduled?cron=*+*+*+*+*');
await new Promise((res) => setTimeout(res, 3000));
r = await call('/admin/api/state');
const self = r.data.monitors.find((m) => m.name === 'self'), miss = r.data.monitors.find((m) => m.name === 'missing');
assert.equal(self.status, 'up', JSON.stringify(self));
assert.equal(miss.status, 'degraded', JSON.stringify(miss)); // 1 of 2 failures
assert.equal(miss.last_error, 'HTTP 404');
r = await call(`/admin/api/monitors/${miss.id}/check`, { method: 'POST' });
const miss2 = r.data.monitors.find((m) => m.name === 'missing');
assert.equal(miss2.status, 'down'); assert.equal(miss2.alerted, 1); assert.equal(miss2.history, 'dd');
const hist = async (id) => (await call(`/admin/api/monitors/${id}/history`)).data.checks;
assert.deepEqual((await hist(miss.id)).map((c) => c.error), ['HTTP 404', 'HTTP 404']);
assert.deepEqual((await hist(self.id)).map((c) => c.error), [null]);

// keys
r = await call('/admin/api/keys', { method: 'POST', body: { name: 'ci-deploy', channel_ids: [ch] } });
assert.equal(r.status, 200); const key = r.data.key;
assert.match(key, /^[0-9a-f]{48}$/);
assert.ok(!JSON.stringify(r.data.state).includes(key));
assert.equal((await call('/api/send', { method: 'POST', headers: { 'x-api-key': 'nope' }, body: { text: 'hi' } })).status, 401);
assert.equal((await call('/api/send', { method: 'POST', headers: { 'x-api-key': key }, body: { channel: 'other', text: 'hi' } })).status, 403);
assert.equal((await call('/api/send', { method: 'POST', headers: { 'x-api-key': key }, body: {} })).status, 400);
r = await call('/api/send', { method: 'POST', headers: { 'x-api-key': key }, body: { text: 'hi' } });
assert.equal(r.status, 502, JSON.stringify(r.data)); // fake bot token: Telegram rejects it
assert.ok(!JSON.stringify(r.data).includes(FAKE));
console.log('send error shown to caller:', r.data.error);

// rate limit per key (empty bodies, so nothing is sent to Telegram); 41 calls reach 20/min even across a window change
const until429 = async (k, max) => {
  for (let i = 0; i < max; i++) {
    const x = await call('/api/send', { method: 'POST', headers: { 'x-api-key': k }, body: {} });
    if (x.status === 429) return x.data.error;
  }
};
assert.match(await until429(key, 41), /this API key/);

// rotate: old key stops working
const kid = (await call('/admin/api/state')).data.keys[0].id;
r = await call(`/admin/api/keys/${kid}/rotate`, { method: 'POST' });
assert.equal((await call('/api/send', { method: 'POST', headers: { 'x-api-key': key }, body: { text: 'hi' } })).status, 401);

// save without channels: channel deleted, removed from key and monitors, key kept
const s = (await call('/admin/api/state')).data;
r = await call('/admin/api/config', { method: 'PUT', body: { channels: [], monitors: s.monitors, keys: s.keys } });
assert.equal(r.status, 200);
assert.deepEqual(r.data.keys[0].channel_ids, []); assert.deepEqual(r.data.monitors[0].channel_ids, []);
// deleting a monitor deletes its history
await call('/admin/api/config', { method: 'PUT', body: { channels: [], monitors: [], keys: [] } });
assert.deepEqual(await hist(miss.id), []);
// rate limit per IP: guessing keys is throttled too
assert.match(await until429('nope', 121), /this IP/);
// 5 wrong passwords lock sign-in
cookie = '';
for (let i = 0; i < 5; i++) await call('/auth/login', { method: 'POST', body: { username: USER, password: 'nope-' + i } });
assert.equal((await call('/auth/login', { method: 'POST', body: { username: USER, password: PASS } })).status, 429);
console.log('smoke ok');
process.exit(); // runs the clean-up above

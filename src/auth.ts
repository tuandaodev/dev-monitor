// Admin sign-in: one account, cookie sessions.
import type { AdminRow } from './types';
import { HttpError, bad, enc, hex, json, now, readJson, sha256, str } from './util';

const unhex = (s: string) => new Uint8Array(s.match(/../g)!.map((x) => parseInt(x, 16)));
// compare hashes so lengths match for timingSafeEqual
const sameSecret = async (a: string, b: string) => crypto.subtle.timingSafeEqual(enc.encode(await sha256(a)), enc.encode(await sha256(b)));

const PBKDF2_ITER = 100000; // the most Workers' WebCrypto allows
async function pbkdf2(password: string, salt: Uint8Array, iterations: number) {
  const key = await crypto.subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveBits']);
  return hex(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations }, key, 256));
}

const SESSION_DAYS = 7;
const COOKIE = 'dm_session';
function cookieOf(req: Request) {
  const m = (req.headers.get('cookie') || '').match(new RegExp(`(?:^|;\\s*)${COOKIE}=([0-9a-f]{64})`));
  return m && m[1];
}
function setCookie(res: Response, value: string, maxAge: number) {
  res.headers.append('set-cookie', `${COOKIE}=${value}; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=${maxAge}`);
  return res;
}

export async function session(req: Request, env: Env) {
  const c = cookieOf(req);
  if (!c) return false;
  return !!(await env.DB.prepare('SELECT 1 FROM sessions WHERE hash = ? AND expires_at > ?').bind(await sha256(c), now()).first());
}

async function startSession(env: Env) {
  const value = hex(crypto.getRandomValues(new Uint8Array(32)));
  await env.DB.batch([
    env.DB.prepare('DELETE FROM sessions WHERE expires_at <= ?').bind(now()),
    env.DB.prepare('INSERT INTO sessions (hash, expires_at) VALUES (?, ?)').bind(await sha256(value), now() + SESSION_DAYS * 86400000),
  ]);
  return setCookie(json({ ok: true }), value, SESSION_DAYS * 86400);
}

const MAX_FAILS = 5, LOCK_MS = 15 * 60000;

export async function authApi(req: Request, env: Env, url: URL) {
  const path = url.pathname.slice('/auth/'.length);
  const admin = await env.DB.prepare('SELECT * FROM admins WHERE id = 1').first<AdminRow>();

  if (path === 'status' && req.method === 'GET') {
    const signedIn = !!admin && (await session(req, env));
    return json({ needsSetup: !admin, signedIn, username: signedIn ? admin.username : null });
  }

  // First visit only: whoever opens the site while no admin exists creates the one account. Closed afterwards.
  if (path === 'setup' && req.method === 'POST') {
    if (admin) throw new HttpError(409, 'An admin account already exists');
    const b = await readJson(req);
    const username = str(b.username, 'Username', 60);
    const password = typeof b.password === 'string' ? b.password : '';
    if (password.length < 10) bad('Password must be at least 10 characters');
    if (password.length > 200) bad('Password is longer than 200 characters');
    const salt = crypto.getRandomValues(new Uint8Array(16));
    const r = await env.DB.prepare('INSERT OR IGNORE INTO admins (id, username, pass_hash, salt, iterations, created_at) VALUES (1, ?, ?, ?, ?, ?)')
      .bind(username, await pbkdf2(password, salt, PBKDF2_ITER), hex(salt), PBKDF2_ITER, now()).run();
    if (!r.meta.changes) throw new HttpError(409, 'An admin account already exists'); // lost a race with another setup
    return startSession(env);
  }

  if (path === 'login' && req.method === 'POST') {
    if (!admin) throw new HttpError(409, 'No admin account yet. Reload the page to create it');
    if (admin.locked_until > now()) throw new HttpError(429, `Too many failed sign-ins. Try again in ${Math.ceil((admin.locked_until - now()) / 60000)} min`);
    const b = await readJson(req);
    const hash = await pbkdf2(typeof b.password === 'string' ? b.password : '', unhex(admin.salt), admin.iterations);
    // always compare both, so timing does not reveal which one was wrong
    const userOk = await sameSecret(String(b.username || ''), admin.username);
    const passOk = await sameSecret(hash, admin.pass_hash);
    if (!userOk || !passOk) {
      const failed = admin.failed + 1;
      await env.DB.prepare('UPDATE admins SET failed = ?, locked_until = ? WHERE id = 1')
        .bind(failed >= MAX_FAILS ? 0 : failed, failed >= MAX_FAILS ? now() + LOCK_MS : 0).run();
      throw new HttpError(401, 'Wrong username or password');
    }
    await env.DB.prepare('UPDATE admins SET failed = 0, locked_until = 0 WHERE id = 1').run();
    return startSession(env);
  }

  if (path === 'logout' && req.method === 'POST') {
    const c = cookieOf(req);
    if (c) await env.DB.prepare('DELETE FROM sessions WHERE hash = ?').bind(await sha256(c)).run();
    return setCookie(json({ ok: true }), '', 0);
  }

  throw new HttpError(404, 'Not found');
}

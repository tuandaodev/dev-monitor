// Dev Monitor: uptime checks + a key-safe notification proxy (Telegram for now).
// Secrets (bot tokens) live only in D1 and are never returned by any endpoint.
import { adminApi } from './admin';
import { authApi, session } from './auth';
import { runDueChecks } from './monitors';
import { apiSend } from './send';
import { HttpError, json } from './util';

export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    try {
      if (url.pathname === '/api/send') {
        if (req.method !== 'POST') throw new HttpError(405, 'Use POST');
        return await apiSend(req, env);
      }
      if (url.pathname.startsWith('/auth/') || url.pathname.startsWith('/admin/api/')) {
        // cookie auth: refuse cross-site writes (SameSite=Strict covers browsers, this covers the rest)
        const origin = req.headers.get('origin');
        if (req.method !== 'GET' && origin && origin !== url.origin) throw new HttpError(403, 'Cross-site request refused');
      }
      if (url.pathname.startsWith('/auth/')) return await authApi(req, env, url);
      if (url.pathname.startsWith('/admin/api/')) {
        if (!(await session(req, env))) throw new HttpError(401, 'Please sign in');
        return await adminApi(req, env, url.pathname.slice('/admin/api/'.length));
      }
    } catch (e) {
      if (e instanceof HttpError) return json({ error: e.message }, e.status);
      console.error(e);
      return json({ error: 'Internal error' }, 500);
    }
    return env.ASSETS.fetch(req);
  },

  async scheduled(_event, env, ctx) {
    ctx.waitUntil(runDueChecks(env));
  },
} satisfies ExportedHandler<Env>;

// Public proxy: POST /api/send
import { sendTelegram } from './telegram';
import type { ApiKeyRow, ChannelRow } from './types';
import { HttpError, bad, esc, ids, json, now, readJson, sha256 } from './util';

export async function apiSend(req: Request, env: Env) {
  // before the key lookup, so guessing keys is throttled without touching D1
  const ip = await env.SEND_IP_LIMIT.limit({ key: req.headers.get('cf-connecting-ip') || 'unknown' });
  if (!ip.success) throw new HttpError(429, 'Too many requests from this IP. Try again in a minute');
  const key = req.headers.get('x-api-key') || (req.headers.get('authorization') || '').replace(/^Bearer\s+/i, '');
  if (!key) throw new HttpError(401, 'Missing X-API-Key header');
  const row = await env.DB.prepare('SELECT * FROM api_keys WHERE hash = ?').bind(await sha256(key)).first<ApiKeyRow>();
  if (!row) throw new HttpError(401, 'Unknown API key');
  // by row id: rotating a key does not reset its limit
  if (!(await env.SEND_KEY_LIMIT.limit({ key: row.id })).success) throw new HttpError(429, 'Too many requests with this API key. Try again in a minute');

  const body = await readJson(req);
  const text = typeof body.text === 'string' ? body.text.trim() : '';
  if (!text) bad('"text" is required');
  if (text.length > 3800) bad('"text" is longer than 3800 characters');

  const allowed = ids(row.channel_ids);
  if (!allowed.length) throw new HttpError(403, 'This key has no allowed channels');
  const { results: chans } = await env.DB.prepare(
    `SELECT * FROM channels WHERE id IN (${allowed.map(() => '?').join(',')})`).bind(...allowed).all<ChannelRow>();
  let ch: ChannelRow | undefined;
  if (body.channel) {
    ch = chans.find((c) => c.name === body.channel);
    if (!ch) throw new HttpError(403, `This key may not send to "${String(body.channel).slice(0, 60)}"`);
  } else {
    if (chans.length !== 1) bad('"channel" is required: this key may send to several channels');
    ch = chans[0];
  }

  const title = typeof body.title === 'string' && body.title.trim() ? ` <b>${esc(body.title.trim().slice(0, 200))}</b>` : '';
  const error = await sendTelegram(env, ch, `<b>[${esc(row.name)}]</b>${title}\n${esc(text)}`);
  await env.DB.prepare('UPDATE api_keys SET last_used_at = ? WHERE id = ?').bind(now(), row.id).run();
  if (error) return json({ ok: false, error: `Delivery to "${ch.name}" failed: ${error}` }, 502);
  return json({ ok: true, channel: ch.name });
}

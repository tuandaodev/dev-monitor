// Admin API: everything under /admin/api/. The caller must already be signed in.
import { HISTORY_MS, checkMonitor } from './monitors';
import { sendTelegram } from './telegram';
import type { ApiKeyRow, ChannelRow, Input, MonitorRow } from './types';
import { HttpError, bad, esc, hex, ids, int, json, now, readJson, sha256, str } from './util';

type ChannelView = Omit<ChannelRow, 'bot_token'> & { token_hint: string };

async function newKey() {
  const key = hex(crypto.getRandomValues(new Uint8Array(24)));
  return { key, hash: await sha256(key), hint: key.slice(0, 4) + '…' + key.slice(-4) };
}

type State = Awaited<ReturnType<typeof state>>;
async function state(env: Env) {
  const [c, m, k] = await env.DB.batch([
    env.DB.prepare('SELECT id, name, type, chat_id, substr(bot_token, -4) AS token_hint, last_error, last_sent_at FROM channels ORDER BY name'),
    env.DB.prepare('SELECT * FROM monitors ORDER BY name'),
    env.DB.prepare('SELECT id, name, hint, channel_ids, created_at, last_used_at FROM api_keys ORDER BY created_at'),
  ]);
  return {
    channels: c.results as ChannelView[],
    monitors: (m.results as MonitorRow[]).map((x) => ({ ...x, enabled: !!x.enabled, channel_ids: ids(x.channel_ids) })),
    keys: (k.results as Omit<ApiKeyRow, 'hash'>[]).map((x) => ({ ...x, channel_ids: ids(x.channel_ids) })),
  };
}

const isTemp = (id: unknown) => typeof id !== 'string' || !id || id.startsWith('new-');

type ChannelList = (list: unknown) => string;

// Each of these validates one part of the configuration and returns the writes that bring D1 in line with it.

function channelWrites(env: Env, cur: State, input: unknown) {
  const curCh = new Set(cur.channels.map((c) => c.id));
  const idMap: Record<string, string> = {}; // id from the browser (maybe temporary) -> real id
  const stmts: D1PreparedStatement[] = [];
  const channels: Input[] = Array.isArray(input) ? input : bad('channels must be a list');
  const names = new Set<string>();
  for (const c of channels) {
    const name = str(c.name, 'Channel name', 60);
    if (names.has(name)) bad(`Two channels are named "${name}"`);
    names.add(name);
    const chatId = str(c.chat_id, `Chat ID of "${name}"`, 64);
    const token = typeof c.bot_token === 'string' ? c.bot_token.trim() : '';
    if (token && !/^\d+:[\w-]{20,}$/.test(token)) bad(`Bot token of "${name}" does not look like a Telegram bot token`);
    if (isTemp(c.id) || !curCh.has(c.id)) {
      if (!token) bad(`Bot token of "${name}" is required`);
      const id = crypto.randomUUID();
      idMap[c.id] = id;
      stmts.push(env.DB.prepare('INSERT INTO channels (id, name, type, bot_token, chat_id) VALUES (?, ?, ?, ?, ?)').bind(id, name, 'telegram', token, chatId));
    } else {
      idMap[c.id] = c.id;
      stmts.push(token
        ? env.DB.prepare('UPDATE channels SET name = ?, chat_id = ?, bot_token = ?, last_error = NULL WHERE id = ?').bind(name, chatId, token, c.id)
        : env.DB.prepare('UPDATE channels SET name = ?, chat_id = ? WHERE id = ?').bind(name, chatId, c.id));
    }
  }
  const keptCh = channels.filter((c) => !isTemp(c.id) && curCh.has(c.id)).map((c) => c.id);
  for (const c of cur.channels) if (!keptCh.includes(c.id)) stmts.unshift(env.DB.prepare('DELETE FROM channels WHERE id = ?').bind(c.id));
  return { stmts, idMap };
}

function monitorWrites(env: Env, cur: State, input: unknown, chanList: ChannelList) {
  const stmts: D1PreparedStatement[] = [];
  const curMon = new Set(cur.monitors.map((m) => m.id));
  const monitors: Input[] = Array.isArray(input) ? input : bad('monitors must be a list');
  const keptMon: string[] = [];
  for (const m of monitors) {
    const name = str(m.name, 'Monitor name', 60);
    const url = str(m.url, `URL of "${name}"`, 2000);
    let u: URL;
    try { u = new URL(url); } catch { bad(`URL of "${name}" is not a valid URL`); }
    if (!/^https?:$/.test(u.protocol)) bad(`URL of "${name}" must start with http:// or https://`);
    const method = ['GET', 'HEAD', 'POST'].includes(m.method) ? m.method : bad(`Method of "${name}" must be GET, HEAD or POST`);
    const expect = String(m.expect ?? '200').replace(/\s/g, '');
    if (!/^\d{3}(,\d{3})*$/.test(expect)) bad(`Expected status of "${name}" must be codes like 200 or 200,204`);
    const keyword = typeof m.keyword === 'string' && m.keyword.trim() ? m.keyword.trim().slice(0, 200) : null;
    const vals = [name, url, method, expect, keyword,
      int(m.interval_min, `Interval of "${name}"`, 1, 1440),
      int(m.fail_threshold, `Alert after N failures of "${name}"`, 1, 20),
      int(m.timeout_s, `Timeout of "${name}"`, 1, 30),
      m.enabled ? 1 : 0, chanList(m.channel_ids)];
    if (isTemp(m.id) || !curMon.has(m.id)) {
      stmts.push(env.DB.prepare(
        'INSERT INTO monitors (id, name, url, method, expect, keyword, interval_min, fail_threshold, timeout_s, enabled, channel_ids) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
      ).bind(crypto.randomUUID(), ...vals));
    } else {
      keptMon.push(m.id);
      // a disabled monitor resets its failure streak so re-enabling starts clean
      stmts.push(env.DB.prepare(
        `UPDATE monitors SET name = ?, url = ?, method = ?, expect = ?, keyword = ?, interval_min = ?, fail_threshold = ?, timeout_s = ?, enabled = ?, channel_ids = ?,
         fails = CASE WHEN ?9 = 0 THEN 0 ELSE fails END, alerted = CASE WHEN ?9 = 0 THEN 0 ELSE alerted END WHERE id = ?11`
      ).bind(...vals, m.id));
    }
  }
  for (const m of cur.monitors) if (!keptMon.includes(m.id)) stmts.push(env.DB.prepare('DELETE FROM monitors WHERE id = ?').bind(m.id));
  return stmts;
}

function keyWrites(env: Env, cur: State, input: unknown, chanList: ChannelList) {
  const stmts: D1PreparedStatement[] = [];
  const keys: Input[] = Array.isArray(input) ? input : bad('keys must be a list');
  const keptKeys: string[] = [];
  for (const k of keys) {
    if (!cur.keys.some((x) => x.id === k.id)) continue; // keys are only created through POST /keys
    keptKeys.push(k.id);
    stmts.push(env.DB.prepare('UPDATE api_keys SET name = ?, channel_ids = ? WHERE id = ?').bind(str(k.name, 'Key name', 60), chanList(k.channel_ids), k.id));
  }
  for (const k of cur.keys) if (!keptKeys.includes(k.id)) stmts.push(env.DB.prepare('DELETE FROM api_keys WHERE id = ?').bind(k.id));
  return stmts;
}

// Saves the whole configuration at once (channels, monitors, API key settings), like the page's Save button.
async function saveConfig(env: Env, body: Input) {
  const cur = await state(env);
  const channels = channelWrites(env, cur, body.channels);
  const chanList: ChannelList = (list) =>
    JSON.stringify([...new Set((Array.isArray(list) ? list : []).map((id) => channels.idMap[id]).filter(Boolean))]);
  const stmts = [
    ...channels.stmts,
    ...monitorWrites(env, cur, body.monitors, chanList),
    ...keyWrites(env, cur, body.keys, chanList),
  ];
  try {
    if (stmts.length) await env.DB.batch(stmts); // one transaction: all or nothing
  } catch (e) {
    if (/UNIQUE/i.test(String(e))) bad('Names must be unique (channels and API keys)');
    throw e;
  }
  return state(env);
}

export async function adminApi(req: Request, env: Env, path: string) {
  const m = req.method;
  let p;
  if (path === 'state' && m === 'GET') return json(await state(env));
  if (path === 'config' && m === 'PUT') return json(await saveConfig(env, await readJson(req)));

  if ((p = path.match(/^channels\/([\w-]+)\/test$/)) && m === 'POST') {
    const ch = await env.DB.prepare('SELECT * FROM channels WHERE id = ?').bind(p[1]).first<ChannelRow>();
    if (!ch) throw new HttpError(404, 'Channel not found');
    const error = await sendTelegram(env, ch, `✅ Test message from <b>Dev Monitor</b> to ${esc(ch.name)}`);
    return json({ error, state: await state(env) }, error ? 502 : 200);
  }

  if ((p = path.match(/^monitors\/([\w-]+)\/check$/)) && m === 'POST') {
    const mon = await env.DB.prepare('SELECT * FROM monitors WHERE id = ?').bind(p[1]).first<MonitorRow>();
    if (!mon) throw new HttpError(404, 'Monitor not found');
    await checkMonitor(env, mon);
    return json(await state(env));
  }

  if ((p = path.match(/^monitors\/([\w-]+)\/history$/)) && m === 'GET') {
    const { results } = await env.DB.prepare('SELECT checked_at, error FROM checks WHERE monitor_id = ? AND checked_at >= ? ORDER BY checked_at')
      .bind(p[1], now() - HISTORY_MS).all<{ checked_at: number; error: string | null }>();
    return json({ checks: results });
  }

  if (path === 'keys' && m === 'POST') {
    const body = await readJson(req);
    const name = str(body.name, 'Key name', 60);
    const chans = new Set((await state(env)).channels.map((c) => c.id));
    const list = (Array.isArray(body.channel_ids) ? body.channel_ids : []).filter((id) => chans.has(id));
    const { key, hash, hint } = await newKey();
    try {
      await env.DB.prepare('INSERT INTO api_keys (id, name, hash, hint, channel_ids, created_at) VALUES (?, ?, ?, ?, ?, ?)')
        .bind(crypto.randomUUID(), name, hash, hint, JSON.stringify(list), now()).run();
    } catch (e) {
      if (/UNIQUE/i.test(String(e))) bad(`A key named "${name}" already exists`);
      throw e;
    }
    return json({ key, name, state: await state(env) }); // the only time the full key leaves the server
  }

  if ((p = path.match(/^keys\/([\w-]+)\/rotate$/)) && m === 'POST') {
    const row = await env.DB.prepare('SELECT name FROM api_keys WHERE id = ?').bind(p[1]).first<{ name: string }>();
    if (!row) throw new HttpError(404, 'Key not found');
    const { key, hash, hint } = await newKey();
    await env.DB.prepare('UPDATE api_keys SET hash = ?, hint = ?, last_used_at = NULL WHERE id = ?')
      .bind(hash, hint, p[1]).run();
    return json({ key, name: row.name, state: await state(env) });
  }

  throw new HttpError(404, 'Not found');
}

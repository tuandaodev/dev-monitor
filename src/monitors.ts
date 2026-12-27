// Uptime checks, run by the cron trigger.
import { sendTelegram } from './telegram';
import type { ChannelRow, MonitorRow } from './types';
import { esc, ids, now } from './util';

export const HISTORY_MS = 7 * 86400_000;

export async function runDueChecks(env: Env) {
  const { results } = await env.DB.prepare(
    // 15 s slack so a 1-minute monitor is not skipped when cron fires slightly early
    'SELECT * FROM monitors WHERE enabled = 1 AND (last_checked_at IS NULL OR last_checked_at + interval_min * 60000 - 15000 <= ?)'
  ).bind(now()).all<MonitorRow>();
  await Promise.all(results.map((m) => checkMonitor(env, m)));
}

// Returns null when the check passed, otherwise the reason it failed.
async function probe(m: MonitorRow): Promise<string | null> {
  try {
    const r = await fetch(m.url, {
      method: m.method,
      headers: { 'user-agent': 'DevMonitor/1.0' },
      signal: AbortSignal.timeout(m.timeout_s * 1000),
    });
    const codes = m.expect.split(',').map((s) => s.trim());
    if (!codes.includes(String(r.status))) { r.body?.cancel(); return `HTTP ${r.status}`; }
    if (m.keyword && m.method !== 'HEAD') {
      if (!(await r.text()).includes(m.keyword)) return `Keyword "${m.keyword}" not found`;
    } else r.body?.cancel();
    return null;
  } catch (e) {
    return (e as Error)?.name === 'TimeoutError' ? `Timeout after ${m.timeout_s}s` : 'Connection failed';
  }
}

export async function checkMonitor(env: Env, m: MonitorRow) {
  const error = await probe(m);
  const ok = !error;
  const fails = ok ? 0 : m.fails + 1;
  // failing but not yet at the alert threshold shows as degraded
  const status = ok ? 'up' : fails >= m.fail_threshold ? 'down' : 'degraded';
  const history = (m.history + (ok ? 'u' : 'd')).slice(-30);
  let alerted = m.alerted;
  let message: string | null = null;
  if (!ok && !alerted && fails >= m.fail_threshold) {
    alerted = 1;
    message = `🔴 <b>${esc(m.name)}</b> DOWN · ${esc(error)} · ${fails} failed checks\n${esc(m.url)}`;
  } else if (ok && alerted) {
    alerted = 0;
    message = `🟢 <b>${esc(m.name)}</b> UP again\n${esc(m.url)}`;
  }
  const at = now();
  await env.DB.batch([
    env.DB.prepare(
      'UPDATE monitors SET status = ?, fails = ?, alerted = ?, history = ?, last_checked_at = ?, last_error = ? WHERE id = ?'
    ).bind(status, fails, alerted, history, at, error, m.id),
    // SELECT from monitors: inserts nothing if the monitor was deleted while the check ran
    env.DB.prepare('INSERT OR REPLACE INTO checks (monitor_id, checked_at, error) SELECT id, ?, ? FROM monitors WHERE id = ?').bind(at, error, m.id),
    env.DB.prepare('DELETE FROM checks WHERE monitor_id = ? AND checked_at < ?').bind(m.id, at - HISTORY_MS),
  ]);

  const chIds = ids(m.channel_ids);
  if (message && chIds.length) {
    const { results } = await env.DB.prepare(
      `SELECT * FROM channels WHERE id IN (${chIds.map(() => '?').join(',')})`).bind(...chIds).all<ChannelRow>();
    await Promise.all(results.map((ch) => sendTelegram(env, ch, message)));
  }
}

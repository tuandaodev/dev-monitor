import type { ChannelRow } from './types';
import { now } from './util';

// Returns null when delivered, otherwise an error that is safe to show (it never contains the token).
export async function sendTelegram(env: Env, ch: ChannelRow, html: string): Promise<string | null> {
  let error: string | null = null;
  try {
    const r = await fetch(`https://api.telegram.org/bot${ch.bot_token}/sendMessage`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ chat_id: ch.chat_id, text: html.slice(0, 4096), parse_mode: 'HTML', disable_web_page_preview: true }),
    });
    if (!r.ok) {
      const body = await r.json<{ description?: string }>().catch(() => ({ description: undefined }));
      // Telegram's description never contains the token; keep it short anyway
      error = `Telegram ${r.status}: ${String(body.description || r.statusText).slice(0, 200)}`;
    }
  } catch {
    error = 'Could not reach Telegram'; // never surface the fetch error: its message can contain the URL with the token
  }
  await env.DB.prepare('UPDATE channels SET last_error = ?, last_sent_at = ? WHERE id = ?')
    .bind(error, error ? null : now(), ch.id).run();
  return error;
}

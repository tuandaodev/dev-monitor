import type { Input } from './types';

export class HttpError extends Error {
  constructor(public status: number, message: string) { super(message); }
}
export const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' } });
export function bad(msg: string): never { throw new HttpError(400, msg); }
export const now = () => Date.now();
export const enc = new TextEncoder();

export const hex = (buf: ArrayBuffer | Uint8Array) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
export const sha256 = async (text: string) => hex(await crypto.subtle.digest('SHA-256', enc.encode(text)));

export const esc = (s: unknown) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
export const ids = (s: string): string[] => { try { const v = JSON.parse(s); return Array.isArray(v) ? v : []; } catch { return []; } };

export async function readJson(req: Request): Promise<Input> {
  try { return await req.json(); } catch { bad('Body must be JSON'); }
}

export const str = (v: unknown, field: string, max = 200) => {
  const s = typeof v === 'string' ? v.trim() : '';
  if (!s) bad(`${field} is required`);
  if (s.length > max) bad(`${field} is longer than ${max} characters`);
  return s;
};
export const int = (v: unknown, field: string, min: number, max: number) => {
  const n = Number(v);
  if (!Number.isInteger(n) || n < min || n > max) bad(`${field} must be a whole number from ${min} to ${max}`);
  return n;
};

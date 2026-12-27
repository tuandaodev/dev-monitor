// Rows as stored in D1 (see migrations/).
export interface ChannelRow {
  id: string;
  name: string;
  type: string;
  bot_token: string;
  chat_id: string;
  last_error: string | null;
  last_sent_at: number | null;
}

export interface MonitorRow {
  id: string;
  name: string;
  url: string;
  method: string;
  expect: string;
  keyword: string | null;
  interval_min: number;
  fail_threshold: number;
  timeout_s: number;
  enabled: number;
  channel_ids: string; // JSON list of channel ids
  status: string;
  fails: number;
  alerted: number;
  history: string;
  last_checked_at: number | null;
  last_error: string | null;
}

export interface ApiKeyRow {
  id: string;
  name: string;
  hash: string;
  hint: string;
  channel_ids: string; // JSON list of channel ids
  created_at: number;
  last_used_at: number | null;
}

export interface AdminRow {
  id: number;
  username: string;
  pass_hash: string;
  salt: string;
  iterations: number;
  failed: number;
  locked_until: number;
  created_at: number;
}

// Parsed JSON from a request: nothing in it is trusted until validated.
export type Input = Record<string, any>;

import { createClient } from '@supabase/supabase-js';

const url = import.meta.env.VITE_SUPABASE_URL || '';
const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY || import.meta.env.VITE_SUPABASE_ANON_KEY || '';
export const LOCAL_API = (import.meta.env.VITE_LOCAL_API_URL || 'http://localhost:3001').replace(/\/$/, '');

const isPlaceholder = (v) => !v || /your-|placeholder/i.test(v);
export const supabaseReady = !isPlaceholder(url) && !isPlaceholder(key);
export const supabase = supabaseReady ? createClient(url, key) : null;

export class ApiError extends Error {
  constructor(status, message, body) {
    super(message);
    this.status = status;
    this.body = body;
  }
  get offline() {
    return this.status === 0 || this.body?.code === 'AI_OFFLINE';
  }
}

/** Call the local gateway with the user's Supabase access token. */
export async function api(path, { method = 'GET', json, form, signal } = {}) {
  const { data } = await supabase.auth.getSession();
  const headers = { Authorization: `Bearer ${data.session?.access_token || ''}` };
  let body;
  if (json !== undefined) {
    headers['Content-Type'] = 'application/json';
    body = JSON.stringify(json);
  } else if (form) body = form;
  let res;
  try {
    res = await fetch(`${LOCAL_API}${path}`, { method, headers, body, signal });
  } catch (err) {
    if (err.name === 'AbortError') throw err;
    throw new ApiError(0, 'Local gateway offline (is start-local.bat running on the laptop?)');
  }
  const out = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError(res.status, out.error || `HTTP ${res.status}`, out);
  return out;
}

const pad = (n) => String(n).padStart(2, '0');
export const today = () => {
  const d = new Date();
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};
export const dayRange = (date) => {
  const [y, m, d] = date.split('-').map(Number);
  return { start: new Date(y, m - 1, d).toISOString(), end: new Date(y, m - 1, d + 1).toISOString() };
};
export const fmtTime = (iso) => new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
export const fmtDateTime = (iso) => new Date(iso).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' });

export const TYPE_LABEL = { NO_HELMET: 'No helmet', NO_VEST: 'No vest' };
export const COLORS = { NO_HELMET: '#ef4444', NO_VEST: '#f59e0b', helmet: '#22c55e', vest: '#3b82f6', head: '#ef4444', person: '#94a3b8', face: '#a855f7' };

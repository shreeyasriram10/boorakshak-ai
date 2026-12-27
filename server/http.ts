import { createHmac, timingSafeEqual } from 'node:crypto';
import { HttpError, read, secrets, storeReady } from './store.js';

export type Role = 'viewer' | 'operator' | 'commander';
export type User = { id: string; email: string; name: string; role: Role; hash: string; salt: string; created: number; version: number; disabled?: boolean };
export type Invite = { code: string; role: Role; by: string; expires: number };
export type Accounts = { users: User[]; invites: Invite[] };
export const NO_ACCOUNTS: Accounts = { users: [], invites: [] };
const RANK: Record<Role, number> = { viewer: 0, operator: 1, commander: 2 };

export const json = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...headers } });

/** Turns thrown errors into plain messages. Unexpected ones are logged, not shown. */
export const route = (run: (req: Request) => Promise<Response>) => async (req: Request) => {
  try { return await run(req); } catch (e) {
    if (e instanceof HttpError) return json({ error: e.message }, e.status);
    console.error(e instanceof Error ? `${e.name}: ${e.message}` : 'Unknown error');
    return json({ error: 'The server could not finish this request. Try again in a moment.' }, 500);
  }
};

export async function body(req: Request, limit = 20000): Promise<Record<string, unknown>> {
  if (!/^application\/json/i.test(req.headers.get('content-type') ?? '')) throw new HttpError(415, 'Send JSON.');
  const origin = req.headers.get('origin'); const host = req.headers.get('x-forwarded-host') ?? req.headers.get('host');
  if (origin && host && new URL(origin).host !== host) throw new HttpError(403, 'This request came from another site.');
  const text = await req.text(); if (text.length > limit) throw new HttpError(413, 'That is too long.');
  try { const v = JSON.parse(text); if (v && typeof v === 'object' && !Array.isArray(v)) return v; } catch { /* below */ }
  throw new HttpError(400, 'The request could not be read.');
}
/** A trimmed string of limited length. */
export function str(v: unknown, label: string, max: number, min = 0): string {
  const t = typeof v === 'string' ? v.trim() : '';
  if (t.length < min) throw new HttpError(400, min > 1 ? `${label} needs at least ${min} characters.` : `${label} is missing.`);
  if (t.length > max) throw new HttpError(400, `${label} is too long.`);
  return t;
}
export function num(v: unknown, label: string, lo: number, hi: number): number {
  if (typeof v !== 'number' || !Number.isFinite(v) || v < lo || v > hi) throw new HttpError(400, `${label} is not valid.`);
  return v;
}

const hits = new Map<string, number[]>();
/** A simple limit per server instance. It slows abuse down; it is not a full firewall. */
export function limit(req: Request, name: string, max: number, perMs: number, extra = '') {
  const ip = (req.headers.get('x-real-ip') ?? req.headers.get('x-forwarded-for') ?? 'local').split(',')[0].trim(); const key = `${name}|${ip}|${extra}`; const now = Date.now();
  const list = (hits.get(key) ?? []).filter((t) => now - t < perMs);
  if (list.length >= max) throw new HttpError(429, 'Too many tries. Wait a while and try again.');
  list.push(now); hits.set(key, list); if (hits.size > 5000) hits.clear();
}

const DAYS = 7;
const sign = (text: string, key: string) => createHmac('sha256', key).update(text).digest('base64url');
export async function sessionCookie(req: Request, u: User | null) {
  const flags = `Path=/; HttpOnly; SameSite=Strict${new URL(req.url).protocol === 'https:' || process.env.VERCEL ? '; Secure' : ''}`;
  if (!u) return `br_session=; Max-Age=0; ${flags}`;
  const payload = Buffer.from(JSON.stringify({ id: u.id, v: u.version, exp: Date.now() + DAYS * 864e5 })).toString('base64url');
  return `br_session=${payload}.${sign(payload, (await secrets()).session)}; Max-Age=${DAYS * 86400}; ${flags}`;
}
export async function currentUser(req: Request): Promise<User | null> {
  const raw = (req.headers.get('cookie') ?? '').split(/;\s*/).find((c) => c.startsWith('br_session='))?.slice(11);
  if (!raw || !storeReady()) return null;
  const [payload, mac] = raw.split('.'); if (!payload || !mac) return null;
  const a = Buffer.from(mac); const b = Buffer.from(sign(payload, (await secrets()).session));
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  try {
    const p = JSON.parse(Buffer.from(payload, 'base64url').toString()); if (!(p.exp > Date.now())) return null;
    const u = (await read<Accounts>('accounts', NO_ACCOUNTS)).users.find((x) => x.id === p.id);
    return u && !u.disabled && u.version === p.v ? u : null;
  } catch { return null; }
}
export async function need(req: Request, role: Role): Promise<User> {
  const u = await currentUser(req); if (!u) throw new HttpError(401, 'Sign in to continue.');
  if (RANK[u.role] < RANK[role]) throw new HttpError(403, role === 'commander' ? 'Only a commander can do this.' : 'Your account can view but not change this.');
  return u;
}

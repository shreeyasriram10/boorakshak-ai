import { randomBytes, randomUUID, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { body, currentUser, json, limit, need, NO_ACCOUNTS, route, sessionCookie, str, type Accounts, type Role, type User } from '../server/http.js';
import { HttpError, read, storeReady, update } from '../server/store.js';

const kdf = promisify(scrypt) as (p: string, s: string, n: number) => Promise<Buffer>;
const hash = async (p: string, salt: string) => (await kdf(p, salt, 64)).toString('base64url');
const same = (a: string, b: string) => { const x = Buffer.from(a); const y = Buffer.from(b); return x.length === y.length && timingSafeEqual(x, y); };
const show = (u: User) => ({ id: u.id, name: u.name, email: u.email, role: u.role });
const ROLES: Role[] = ['viewer', 'operator', 'commander'];
const setupCode = () => process.env.ADMIN_SETUP_CODE?.trim() ?? '';

export const GET = route(async (req) => {
  if (!storeReady()) return json({ ready: false, user: null });
  const u = await currentUser(req);
  const acc = await read<Accounts>('accounts', NO_ACCOUNTS);
  const out: Record<string, unknown> = { ready: true, claimed: acc.users.length > 0, user: u ? show(u) : null };
  if (u?.role === 'commander') { out.users = acc.users.map((x) => ({ ...show(x), disabled: !!x.disabled })); out.invites = acc.invites.filter((i) => i.expires > Date.now()); }
  return json(out);
});

export const POST = route(async (req) => {
  const b = await body(req, 4000); const action = b.action;
  if (action === 'signout') return json({ user: null }, 200, { 'set-cookie': await sessionCookie(req, null) });

  if (action === 'signin') {
    limit(req, 'signin', 10, 15 * 60e3); const email = str(b.email, 'Email', 120, 3).toLowerCase(); limit(req, 'signin-email', 6, 15 * 60e3, email);
    const u = (await read<Accounts>('accounts', NO_ACCOUNTS, 0)).users.find((x) => x.email === email);
    const got = await hash(str(b.password, 'Password', 200, 1), u?.salt ?? 'no-such-user'); // same work either way
    if (!u || u.disabled || !same(got, u.hash)) throw new HttpError(401, 'The email or password is wrong.');
    return json({ user: show(u) }, 200, { 'set-cookie': await sessionCookie(req, u) });
  }

  if (action === 'register') {
    limit(req, 'register', 8, 60 * 60e3);
    const email = str(b.email, 'Email', 120, 3).toLowerCase(); if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new HttpError(400, 'Enter a full email address.');
    const name = str(b.name, 'Name', 80, 2); const password = str(b.password, 'Password', 200, 10); const code = str(b.code, 'Invite code', 80, 1);
    const salt = randomBytes(16).toString('base64url'); const h = await hash(password, salt);
    const u = await update<Accounts, User>('accounts', NO_ACCOUNTS, (acc) => {
      let role: Role;
      if (!acc.users.length) { // the first account needs the setup code from the Vercel project
        if (!setupCode() || !same(code, setupCode())) throw new HttpError(403, 'That setup code is not right.');
        role = 'commander';
      } else {
        const i = acc.invites.findIndex((x) => x.expires > Date.now() && same(x.code, code)); if (i < 0) throw new HttpError(403, 'That invite code is wrong, used or expired.');
        role = acc.invites[i].role; if (acc.users.some((x) => x.email === email)) throw new HttpError(409, 'There is already an account with that email.'); acc.invites.splice(i, 1);
      }
      if (acc.users.length >= 100) throw new HttpError(409, 'This team is full.');
      const n: User = { id: randomUUID(), email, name, role, salt, hash: h, created: Date.now(), version: 1 }; acc.users.push(n); return n;
    });
    return json({ user: show(u) }, 201, { 'set-cookie': await sessionCookie(req, u) });
  }

  if (action === 'password') {
    const me = await need(req, 'viewer'); limit(req, 'password', 6, 60 * 60e3, me.id); if (!same(await hash(str(b.current, 'Current password', 200, 1), me.salt), me.hash)) throw new HttpError(401, 'The current password is wrong.');
    const salt = randomBytes(16).toString('base64url'); const h = await hash(str(b.password, 'New password', 200, 10), salt);
    const u = await update<Accounts, User>('accounts', NO_ACCOUNTS, (acc) => { const x = acc.users.find((y) => y.id === me.id)!; Object.assign(x, { salt, hash: h, version: x.version + 1 }); return x; });
    return json({ user: show(u) }, 200, { 'set-cookie': await sessionCookie(req, u) });
  }

  const me = await need(req, 'commander');
  if (action === 'invite') {
    const role = b.role as Role; if (!ROLES.includes(role)) throw new HttpError(400, 'Choose a role.');
    const code = randomBytes(9).toString('base64url');
    await update<Accounts, void>('accounts', NO_ACCOUNTS, (acc) => { acc.invites = acc.invites.filter((i) => i.expires > Date.now()).slice(-19); acc.invites.push({ code, role, by: me.name, expires: Date.now() + 7 * 864e5 }); });
    return json({ code });
  }
  if (action === 'member') {
    await update<Accounts, void>('accounts', NO_ACCOUNTS, (acc) => {
      const x = acc.users.find((u) => u.id === b.id); if (!x) throw new HttpError(404, 'That person was not found.'); if (x.id === me.id) throw new HttpError(400, 'You cannot change your own access.');
      if (ROLES.includes(b.role as Role)) x.role = b.role as Role; if (typeof b.disabled === 'boolean') { x.disabled = b.disabled; x.version++; }
    });
    return json({ ok: true });
  }
  throw new HttpError(400, 'Unknown action.');
});

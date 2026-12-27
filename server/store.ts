import { randomBytes } from 'node:crypto';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { BlobPreconditionFailedError, get, put } from '@vercel/blob';
import * as webpush from 'web-push';

/**
 * Small JSON collections in a private Vercel Blob store.
 * The free plan includes 10,000 reads and 2,000 writes a month, so reads are kept
 * in memory for a short time and every write replaces one whole collection.
 * STORE_DIR switches to plain files, for local development and tests only.
 */
const LOCAL = process.env.STORE_DIR && !process.env.VERCEL ? process.env.STORE_DIR : '';
export const storeReady = () => !!(LOCAL || process.env.BLOB_STORE_ID || process.env.BLOB_READ_WRITE_TOKEN);
export class HttpError extends Error { constructor(public status: number, message: string) { super(message); } }

type Doc<T> = { value: T; etag?: string; at: number };
const memory = new Map<string, Doc<unknown>>();

async function load<T>(name: string, empty: T): Promise<Doc<T>> {
  if (LOCAL) {
    try { return { value: JSON.parse(await fs.readFile(path.join(LOCAL, `${name}.json`), 'utf8')), at: Date.now() }; } catch { return { value: empty, at: Date.now() }; }
  }
  const r = await get(`${name}.json`, { access: 'private', useCache: false });
  if (!r || r.statusCode !== 200 || !r.stream) return { value: empty, at: Date.now() };
  return { value: JSON.parse(await new Response(r.stream).text()) as T, etag: r.blob.etag, at: Date.now() };
}

export async function read<T>(name: string, empty: T, maxAge = 15000): Promise<T> {
  if (!storeReady()) throw new HttpError(503, 'The shared database is not set up on this deployment.');
  const hit = memory.get(name) as Doc<T> | undefined;
  if (hit && Date.now() - hit.at < maxAge) return hit.value;
  const d = await load(name, empty); memory.set(name, d); return d.value;
}

let queue: Promise<unknown> = Promise.resolve();
/** Read, change, write. Retries if somebody else saved in between. `change` may throw to cancel. */
export function update<T, R>(name: string, empty: T, change: (value: T) => R): Promise<R> {
  const run = async (): Promise<R> => {
    if (!storeReady()) throw new HttpError(503, 'The shared database is not set up on this deployment.');
    for (let attempt = 0; attempt < 5; attempt++) {
      const d = await load(name, structuredClone(empty)); const result = change(d.value); const text = JSON.stringify(d.value);
      if (LOCAL) { await fs.mkdir(LOCAL, { recursive: true }); await fs.writeFile(path.join(LOCAL, `${name}.json`), text); memory.set(name, { value: d.value, at: Date.now() }); return result; }
      try {
        const saved = await put(`${name}.json`, text, { access: 'private', contentType: 'application/json', cacheControlMaxAge: 60, ...(d.etag ? { allowOverwrite: true, ifMatch: d.etag } : { allowOverwrite: false }) });
        memory.set(name, { value: d.value, etag: saved.etag, at: Date.now() }); return result;
      } catch (e) {
        const clash = e instanceof BlobPreconditionFailedError || /already exists/i.test(String(e));
        if (!clash || attempt === 4) throw e;
        await new Promise((r) => setTimeout(r, 60 + Math.random() * 200 * (attempt + 1)));
      }
    }
    throw new HttpError(409, 'Somebody else saved at the same time. Try again.');
  };
  const p = queue.then(run, run); queue = p.catch(() => undefined); return p;
}

export type Secrets = { session: string; vapidPublic: string; vapidPrivate: string };
/** Created by the server on first use and kept in the private store. They never leave it. */
export async function secrets(): Promise<Secrets> {
  const now = await read<Partial<Secrets>>('secrets', {}, 3600e3);
  if (now.session && now.vapidPublic && now.vapidPrivate) return now as Secrets;
  return update<Partial<Secrets>, Secrets>('secrets', {}, (s) => {
    if (!s.session || !s.vapidPublic || !s.vapidPrivate) { const k = webpush.generateVAPIDKeys(); Object.assign(s, { session: randomBytes(48).toString('base64url'), vapidPublic: k.publicKey, vapidPrivate: k.privateKey }); }
    return s as Secrets;
  });
}

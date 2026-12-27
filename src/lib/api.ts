export class ApiError extends Error { constructor(public status: number, message: string) { super(message); } }

/** Calls this app's own server. A body makes it a POST. */
export async function call<T>(name: string, body?: Record<string, unknown>, headers: Record<string, string> = {}): Promise<T> {
  let r: Response;
  try { r = await fetch(`/api/${name}`, { method: body ? 'POST' : 'GET', headers: body ? { 'content-type': 'application/json', ...headers } : headers, body: body ? JSON.stringify(body) : undefined, credentials: 'same-origin', signal: AbortSignal.timeout(30000) }); } catch { throw new ApiError(0, 'The server could not be reached. Check your connection.'); }
  const type = r.headers.get('content-type') ?? ''; const j = type.includes('json') ? await r.json().catch(() => ({})) : {};
  if (!r.ok || !type.includes('json')) throw new ApiError(r.status, (j as { error?: string }).error ?? 'The server could not finish this request.');
  return j as T;
}

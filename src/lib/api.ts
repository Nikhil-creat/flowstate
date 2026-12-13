export const API = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:4000';
export const getToken = () => (typeof window === 'undefined' ? '' : localStorage.getItem('fs_token') ?? '');
export const setToken = (t: string | null) => (t ? localStorage.setItem('fs_token', t) : localStorage.removeItem('fs_token'));

export async function api<T = any>(path: string, opts: { method?: string; body?: unknown } = {}): Promise<T> {
  const res = await fetch(API + path, {
    method: opts.method ?? 'GET',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${getToken()}` },
    body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(json.error ?? `Request failed (${res.status})`);
  return json as T;
}

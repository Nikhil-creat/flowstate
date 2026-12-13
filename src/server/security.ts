import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';

/* ---------- AES-256-GCM secret encryption ---------- */
function key(): Buffer {
  const k = process.env.SECRET_KEY;
  if (!k || !/^[0-9a-fA-F]{64}$/.test(k)) throw new Error('SECRET_KEY must be 64 hex chars (openssl rand -hex 32)');
  return Buffer.from(k, 'hex');
}
export function encrypt(plain: string): string {
  const iv = randomBytes(12);
  const c = createCipheriv('aes-256-gcm', key(), iv);
  const enc = Buffer.concat([c.update(plain, 'utf8'), c.final()]);
  return [iv, c.getAuthTag(), enc].map((b) => b.toString('base64')).join('.');
}
export function decrypt(blob: string): string {
  const [iv, tag, enc] = blob.split('.').map((x) => Buffer.from(x, 'base64'));
  const d = createDecipheriv('aes-256-gcm', key(), iv);
  d.setAuthTag(tag);
  return Buffer.concat([d.update(enc), d.final()]).toString('utf8');
}

/* ---------- prompt-injection guard ---------- */
const PATTERNS: [RegExp, string][] = [
  [/ignore (all |any )?(previous|prior|above|earlier) (instructions|prompts?|rules)/i, 'override-instructions'],
  [/disregard (the |all )?(system|previous|prior) (prompt|instructions)/i, 'override-instructions'],
  [/you are now (in )?(dan|developer mode|unrestricted)/i, 'jailbreak'],
  [/(reveal|print|show|leak) (me )?(your |the )?(system prompt|hidden instructions|api key|secrets?)/i, 'exfiltration'],
  [/<\s*\/?\s*(system|assistant)\s*>/i, 'role-tag-injection'],
];

export function scanInjection(text: string): { flagged: boolean; hits: string[] } {
  const hits = PATTERNS.filter(([r]) => r.test(text)).map(([, n]) => n);
  return { flagged: hits.length > 0, hits };
}
/** Removes known injection phrases and any <data> tags so untrusted text cannot close its own fence. */
export function neutralize(text: string): string {
  return PATTERNS.reduce((t, [r]) => t.replace(new RegExp(r.source, 'gi'), '[filtered]'), text).replace(/<\/?\s*data\s*>/gi, '');
}

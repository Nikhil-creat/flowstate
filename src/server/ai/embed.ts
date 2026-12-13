export const DIM = 768;

/** Deterministic offline embedding (hashed bag-of-words). Used when no Gemini key is set. */
export function hashEmbed(text: string): number[] {
  const v = new Array<number>(DIM).fill(0);
  for (const tok of text.toLowerCase().match(/[a-z0-9]+/g) ?? []) {
    let h = 2166136261;
    for (const ch of tok) { h ^= ch.charCodeAt(0); h = Math.imul(h, 16777619); }
    v[(h >>> 0) % DIM] += 1;
  }
  const n = Math.hypot(...v) || 1;
  return v.map((x) => x / n);
}

export async function embed(text: string, env: Record<string, string | undefined> = process.env): Promise<number[]> {
  if (env.GEMINI_API_KEY) {
    try {
      const res = await fetch('https://generativelanguage.googleapis.com/v1beta/openai/embeddings', {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: `Bearer ${env.GEMINI_API_KEY}` },
        body: JSON.stringify({ model: 'text-embedding-004', input: text.slice(0, 8000) }),
        signal: AbortSignal.timeout(20000),
      });
      const emb = res.ok ? ((await res.json()) as any).data?.[0]?.embedding : null;
      if (Array.isArray(emb) && emb.length === DIM) return emb;
    } catch { /* fall back */ }
  }
  return hashEmbed(text);
}

export function chunkText(text: string, size = 800, overlap = 100): string[] {
  const clean = text.replace(/\s+/g, ' ').trim();
  const out: string[] = [];
  for (let i = 0; i < clean.length; i += size - overlap) {
    out.push(clean.slice(i, i + size));
    if (i + size >= clean.length) break;
  }
  return out;
}

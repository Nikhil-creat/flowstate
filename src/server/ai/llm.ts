export interface Msg { role: 'system' | 'user' | 'assistant'; content: string }
export interface ChatOpts { json?: boolean; model?: string; temperature?: number; onToken?: (t: string) => void }
export interface LLM { chat(messages: Msg[], opts?: ChatOpts): Promise<string> }

/** One OpenAI-compatible client for Groq (preferred, free tier) or Gemini. */
export function makeLLM(env: Record<string, string | undefined> = process.env): LLM {
  const cfg = env.GROQ_API_KEY
    ? { url: 'https://api.groq.com/openai/v1/chat/completions', key: env.GROQ_API_KEY, model: env.GROQ_MODEL ?? 'llama-3.3-70b-versatile' }
    : env.GEMINI_API_KEY
      ? { url: 'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions', key: env.GEMINI_API_KEY, model: env.GEMINI_MODEL ?? 'gemini-2.0-flash' }
      : null;

  return {
    async chat(messages, o = {}) {
      if (!cfg) throw new Error('No LLM key configured: set GROQ_API_KEY or GEMINI_API_KEY');
      const body: Record<string, unknown> = { model: o.model ?? cfg.model, messages, temperature: o.temperature ?? 0.2, stream: !!o.onToken };
      if (o.json) body.response_format = { type: 'json_object' };
      const res = await fetch(cfg.url, {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: `Bearer ${cfg.key}` },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(60000),
      });
      if (!res.ok) throw new Error(`LLM ${res.status}: ${(await res.text()).slice(0, 300)}`);
      if (!o.onToken) return ((await res.json()) as any).choices?.[0]?.message?.content ?? '';

      const reader = res.body!.getReader();
      const dec = new TextDecoder();
      let buf = '', out = '';
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        buf += dec.decode(value, { stream: true });
        const lines = buf.split('\n');
        buf = lines.pop()!;
        for (const l of lines) {
          if (!l.startsWith('data:')) continue;
          const d = l.slice(5).trim();
          if (d === '[DONE]') continue;
          try { const t = JSON.parse(d).choices?.[0]?.delta?.content; if (t) { out += t; o.onToken(t); } } catch { /* partial chunk */ }
        }
      }
      return out;
    },
  };
}

/** Parses JSON from an LLM reply, tolerating code fences and surrounding prose. */
export function parseJSON(text: string): any {
  const t = text.replace(/```(?:json)?/gi, '').trim();
  try { return JSON.parse(t); } catch { /* fall through */ }
  const a = t.indexOf('{'), b = t.lastIndexOf('}');
  if (a >= 0 && b > a) { try { return JSON.parse(t.slice(a, b + 1)); } catch { /* fall through */ } }
  throw new Error('model did not return valid JSON');
}

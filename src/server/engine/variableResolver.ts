export interface Scope {
  nodes: Record<string, any>;
  trigger: any;
  secrets: Record<string, string>;
  item?: any;
  index?: number;
}

const PURE = /^\{\{\s*([^{}]+?)\s*\}\}$/;
const ANY = /\{\{\s*([^{}]+?)\s*\}\}/g;

function lookup(path: string, scope: Scope): any {
  let cur: any = scope;
  for (const p of path.split('.')) {
    if (cur == null || typeof cur !== 'object' || !Object.prototype.hasOwnProperty.call(cur, p)) return undefined;
    cur = cur[p];
  }
  return cur;
}

const str = (v: any) => (v == null ? '' : typeof v === 'object' ? JSON.stringify(v) : String(v));

/** Resolves {{path}} expressions. A string that is exactly one expression keeps its original type. */
export function resolve(value: any, scope: Scope): any {
  if (typeof value === 'string') {
    const m = PURE.exec(value);
    if (m) return lookup(m[1], scope);
    return value.replace(ANY, (_, p) => str(lookup(p, scope)));
  }
  if (Array.isArray(value)) return value.map((v) => resolve(v, scope));
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, resolve(v, scope)]));
  return value;
}

/** Like resolve() for strings, but lets the caller transform each interpolated value (used to fence untrusted data in prompts). */
export function interpolate(template: string, scope: Scope, wrap: (v: any) => string): string {
  return template.replace(ANY, (_, p) => wrap(lookup(p, scope)));
}

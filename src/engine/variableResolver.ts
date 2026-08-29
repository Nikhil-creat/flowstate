/**
 * FlowState — Dynamic Variable Resolver
 * ----------------------------------------------------------------------------
 * Resolves `{{ nodes.<nodeClientId>.<dot.path> }}` tokens (and `{{ trigger.* }}`,
 * `{{ secrets.* }}`) against the live ExecutionContext. Supports:
 *   - Deep dot-path lookup with array indices: nodes.http1.data.items[0].id
 *   - Recursive interpolation inside nested objects/arrays/strings
 *   - Graceful fallback (returns the raw token) when a path can't be resolved,
 *     rather than throwing — a missing upstream field shouldn't crash a
 *     workflow branch that doesn't depend on it.
 */

import type { ExecutionContext } from "../types/execution";

const TOKEN_REGEX = /\{\{\s*([a-zA-Z0-9_.\[\]]+)\s*\}\}/g;

/** Splits "nodes.http1.data.items[0].id" into ["nodes","http1","data","items","0","id"] */
function tokenizePath(path: string): string[] {
  return path
    .replace(/\[(\d+)\]/g, ".$1")
    .split(".")
    .filter(Boolean);
}

function resolvePath(root: unknown, path: string): unknown {
  const segments = tokenizePath(path);
  let current: any = root;
  for (const segment of segments) {
    if (current === null || current === undefined) return undefined;
    current = current[segment];
  }
  return current;
}

/**
 * Resolves a single string value. If the entire string is exactly one token
 * (e.g. "{{nodes.http1.data}}"), the resolved value's native type is
 * preserved (object/array/number/etc). Otherwise tokens are stringified and
 * substituted inline (e.g. "Bearer {{nodes.auth.data.token}}").
 */
export function resolveStringValue(
  raw: string,
  context: ExecutionContext
): unknown {
  const exactMatch = raw.trim().match(/^\{\{\s*([a-zA-Z0-9_.\[\]]+)\s*\}\}$/);
  if (exactMatch) {
    const resolved = resolvePath(context, exactMatch[1]);
    return resolved === undefined ? raw : resolved;
  }

  return raw.replace(TOKEN_REGEX, (fullMatch, path) => {
    const resolved = resolvePath(context, path);
    if (resolved === undefined) return fullMatch;
    return typeof resolved === "object"
      ? JSON.stringify(resolved)
      : String(resolved);
  });
}

/**
 * Deep-walks an arbitrary node config value (string | object | array) and
 * resolves every embedded token. Used to hydrate a node's `config` before
 * execution (URLs, headers, JSON bodies, condition expressions, etc).
 */
export function resolveDeep<T = unknown>(
  value: T,
  context: ExecutionContext
): T {
  if (typeof value === "string") {
    return resolveStringValue(value, context) as unknown as T;
  }
  if (Array.isArray(value)) {
    return value.map((item) => resolveDeep(item, context)) as unknown as T;
  }
  if (value !== null && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [key, val] of Object.entries(value)) {
      out[key] = resolveDeep(val, context);
    }
    return out as unknown as T;
  }
  return value;
}

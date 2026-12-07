export type PayloadChange = { path: string; before: string; after: string };

const show = (value: unknown) =>
  value === undefined ? "(none)" : JSON.stringify(value);

/** Leaf paths of a JSON value: `modes.drift_duel.auto_enabled` → true. */
const flatten = (
  value: unknown,
  prefix: string,
  out: Map<string, unknown>,
): Map<string, unknown> => {
  if (Array.isArray(value)) {
    if (value.length === 0) out.set(prefix, []);
    value.forEach((item, index) => flatten(item, `${prefix}[${index}]`, out));
  } else if (value && typeof value === "object") {
    const entries = Object.entries(value as Record<string, unknown>);
    if (entries.length === 0) out.set(prefix, {});
    for (const [key, inner] of entries) {
      flatten(inner, prefix ? `${prefix}.${key}` : key, out);
    }
  } else {
    out.set(prefix, value);
  }
  return out;
};

/** Every leaf that differs between two payloads, in path order. */
export const diffPayloads = (before: unknown, after: unknown): PayloadChange[] => {
  const a = flatten(before, "", new Map());
  const b = flatten(after, "", new Map());
  const paths = [...new Set([...a.keys(), ...b.keys()])].sort();
  return paths
    .filter((path) => JSON.stringify(a.get(path)) !== JSON.stringify(b.get(path)))
    .map((path) => ({ path: path || "(value)", before: show(a.get(path)), after: show(b.get(path)) }));
};

const FIELD = /{{\s*([a-z][a-z0-9_]*)\s*}}/g;

export type MergeValues = Record<string, string | null | undefined>;

/** Replace `{{field}}` tokens, escaping each value. Missing/null values become "". */
export function renderMergeFields(
  template: string,
  values: MergeValues,
  escape: (s: string) => string,
): { text: string; unknownFields: string[] } {
  const unknown = new Set<string>();
  const text = template.replace(FIELD, (_m, name: string) => {
    const known = Object.hasOwn(values, name);
    if (!known) unknown.add(name);
    const v = known ? values[name] : undefined;
    return v == null ? "" : escape(v);
  });
  return { text, unknownFields: [...unknown] };
}

export function escapeHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export function escapeMarkdown(s: string): string {
  return s
    .replace(/[\\*_[\]()#+\-.!|>~`]/g, "\\$&")
    .replace(/^(\s*\d+)\./gm, "$1\\.");
}

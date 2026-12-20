export type ClozePart =
  | { kind: "text"; value: string }
  | { kind: "blank"; answer: string; index: number };

const CLOZE_RE = /\{\{([^}]+)\}\}/g;

/** Split a cloze prompt into literal text segments and {{blank}} targets. */
export function parseCloze(src: string | null | undefined): ClozePart[] {
  const input = src ?? "";
  const parts: ClozePart[] = [];
  let last = 0;
  let index = 0;
  CLOZE_RE.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = CLOZE_RE.exec(input))) {
    if (m.index > last) {
      parts.push({ kind: "text", value: input.slice(last, m.index) });
    }
    parts.push({ kind: "blank", answer: m[1].trim(), index });
    index += 1;
    last = m.index + m[0].length;
  }
  if (last < input.length) {
    parts.push({ kind: "text", value: input.slice(last) });
  }
  return parts;
}

/** Extract all blank answers from a cloze prompt. */
export function clozeBlanks(src: string | null | undefined): string[] {
  return parseCloze(src)
    .filter((p): p is { kind: "blank"; answer: string; index: number } => p.kind === "blank")
    .map((p) => p.answer);
}

/** Case-insensitive, whitespace-normalized match for typed cloze answers. */
export function matchClozeAnswer(typed: string, expected: string): boolean {
  const norm = (s: string) => s.trim().replace(/\s+/g, " ").toLowerCase();
  return norm(typed) !== "" && norm(typed) === norm(expected);
}

/** Convert {{blank}} tokens into highlighted markdown for card-list previews. */
export function clozePreviewMarkdown(src: string | null | undefined): string {
  return (src ?? "").replace(CLOZE_RE, (_m, ans: string) => `==${ans.trim()}==`);
}

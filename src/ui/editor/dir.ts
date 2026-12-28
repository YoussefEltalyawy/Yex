export const TINT_KEYS = ["sky", "mint", "butter", "peach", "lilac", "rose", "sand", "teal"] as const;
export type TintKey = (typeof TINT_KEYS)[number];

export const TEXT_COLORS = ["default", "muted", "sky", "mint", "butter", "peach", "lilac", "rose", "teal"] as const;
export type TextColorKey = (typeof TEXT_COLORS)[number];

export const HIGHLIGHT_COLORS = ["butter", "mint", "sky", "peach", "lilac", "rose"] as const;
export type HighlightColorKey = (typeof HIGHLIGHT_COLORS)[number];

export const HEX_COLOR_RE = /^#[0-9a-f]{6}$/i;
export function isHexColor(v: string | null | undefined): v is string {
  return typeof v === "string" && HEX_COLOR_RE.test(v);
}

const RTL_CHAR = /[\u0591-\u07FF\u200F\u202B\u202E\uFB1D-\uFDFD\uFE70-\uFEFC]/;
const LTR_CHAR = /[A-Za-z\u00C0-\u02B8\u0300-\u0590\u0800-\u1FFF\u2C00-\uFB1C\uFE00-\uFE6F\uFEFD-\uFFFF]/;

/** Detect the strong base direction ("rtl" | "ltr") of a piece of text, or null if neutral/empty. */
export function detectDir(text: string | null | undefined): "rtl" | "ltr" | null {
  if (!text) return null;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (RTL_CHAR.test(ch)) return "rtl";
    if (LTR_CHAR.test(ch)) return "ltr";
  }
  return null;
}

/** The side a whole list reads from: what most of its lines do, so its boxes and times stay in one column. A tie goes to the title above it. */
export function listDir(lines: string[], title?: string | null): "rtl" | "ltr" {
  const dirs = lines.map(detectDir);
  const lead = dirs.filter((d) => d === "rtl").length - dirs.filter((d) => d === "ltr").length;
  return lead ? (lead > 0 ? "rtl" : "ltr") : (detectDir(title) ?? "ltr");
}

const CALLOUT_TAG_MAP: Record<string, TintKey> = {
  note: "sky",
  info: "sky",
  abstract: "sky",
  summary: "sky",
  tldr: "sky",
  todo: "sky",
  tip: "mint",
  hint: "mint",
  success: "mint",
  check: "mint",
  done: "mint",
  example: "lilac",
  important: "lilac",
  question: "peach",
  help: "peach",
  faq: "peach",
  warning: "butter",
  warn: "butter",
  attention: "butter",
  highlight: "butter",
  caution: "rose",
  danger: "rose",
  error: "rose",
  bug: "rose",
  failure: "rose",
  fail: "rose",
  quote: "sand",
  cite: "sand",
};

/** Map a callout tag (tint key, GFM alert or Obsidian type) to a tint; unknown tags fall back to sky. */
export function normalizeTint(raw: string | null | undefined): TintKey {
  if (!raw) return "sky";
  const k = raw.toLowerCase();
  return (TINT_KEYS as readonly string[]).includes(k) ? (k as TintKey) : (CALLOUT_TAG_MAP[k] ?? "sky");
}

/** Start of a callout header line: `> [!tag]` (tag may contain letters, digits, dashes). */
export const CALLOUT_START_RE = /(?:^|\n)[ \t]{0,3}>[ \t]*\[![a-z][\w-]*\]/i;
const CALLOUT_HEADER_RE = /^[ \t]{0,3}>[ \t]*\[!([a-z][\w-]*)\][+-]?[ \t]*([^\n]*?)[ \t]*(?:\r?\n|$)/i;

/**
 * Lenient callout parser shared by the editor and read-only renderer. Accepts
 * `> [!tip]`, `> [!tip] Title on the same line`, Obsidian fold markers `[!note]-`/`[!note]+`.
 * A same-line title becomes a bold first line of the body.
 */
export function parseCallout(src: string): { raw: string; tint: TintKey; body: string } | null {
  const header = CALLOUT_HEADER_RE.exec(src);
  if (!header) return null;
  let rest = src.slice(header[0].length);
  let consumed = header[0].length;
  const bodyLines: string[] = [];
  while (rest.length > 0) {
    const lineEnd = rest.indexOf("\n");
    const line = lineEnd === -1 ? rest : rest.slice(0, lineEnd);
    if (!/^[ \t]{0,3}>/.test(line)) break;
    bodyLines.push(line.replace(/^[ \t]{0,3}>[ \t]?/, "").replace(/\r$/, ""));
    const taken = lineEnd === -1 ? rest.length : lineEnd + 1;
    consumed += taken;
    rest = rest.slice(taken);
  }
  const title = header[2].trim();
  const body = [title ? `**${title.replace(/^\*\*(.*)\*\*$/, "$1")}**` : "", ...bodyLines].filter((l, i) => i > 0 || l).join("\n").trimEnd();
  return { raw: src.slice(0, consumed), tint: normalizeTint(header[1]), body };
}

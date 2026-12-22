import { isMathAnswer, scoreMathAnswer } from "./mathAnswer";

export type ClozePart =
  | { kind: "text"; value: string }
  | { kind: "blank"; answer: string; index: number };

// Braces may nest inside an answer, as in {{$\frac{1}{2}$}}.
const CLOZE_RE = /\{\{((?:[^{}]|\{(?:[^{}]|\{(?:[^{}]|\{[^{}]*\})*\})*\})+)\}\}/g;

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

/**
 * Replace each blank, keeping the Markdown around it valid: a blank inside a formula ("$x = {{2}}$")
 * closes the formula first and reopens it after, and its answer is handed over as math.
 */
export function fillCloze(src: string | null | undefined, fill: (answer: string, index: number) => string): string {
  let out = "";
  let inMath = false;
  for (const p of parseCloze(src)) {
    if (p.kind === "text") {
      const dollars = p.value.replace(/\\\$/g, "").match(/\$/g)?.length ?? 0;
      let text = p.value;
      if (inMath) text = /^\s*\$/.test(text) ? text.replace(/^\s*\$/, "") : `$${text.trimStart()}`;
      if (dollars % 2) inMath = !inMath;
      if (inMath) text = /\$\s*$/.test(text) ? text.replace(/\$\s*$/, "") : `${text.trimEnd()}$ `;
      out += text;
    } else out += fill(inMath && !p.answer.includes("$") ? `$${p.answer}$` : p.answer, p.index);
  }
  return out;
}

/* ---------------- Forgiving answer scoring ---------------- */

// Arabic harakat/tanween/shadda/sukun, superscript alef, Quranic marks, tatweel.
const AR_MARKS = /[\u0610-\u061A\u064B-\u065F\u0670\u06D6-\u06ED\u0640]/g;
const AR_INDIC = "٠١٢٣٤٥٦٧٨٩";
const FA_INDIC = "۰۱۲۳۴۵۶۷۸۹";

/** Fold away differences that shouldn't cost marks: case, diacritics, letter variants, digits, punctuation. */
export function normalizeAnswer(s: string): string {
  return s
    .normalize("NFKC")
    .toLowerCase()
    .replace(AR_MARKS, "")
    .replace(/[أإآٱ]/g, "ا")
    .replace(/ى/g, "ي")
    .replace(/ؤ/g, "و")
    .replace(/ئ/g, "ي")
    .replace(/ة/g, "ه")
    .replace(/[٠-٩]/g, (d) => String(AR_INDIC.indexOf(d)))
    .replace(/[۰-۹]/g, (d) => String(FA_INDIC.indexOf(d)))
    .replace(/٫/g, ".")
    .replace(/٬/g, "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "") // Latin accents
    .replace(/(\d)[.,](\d)/g, "$1\u0000$2") // keep decimal points inside numbers
    .replace(/[^\p{L}\p{N}\u0000\s]+/gu, " ")
    .replace(/\u0000/g, ".")
    .replace(/\s+/g, " ")
    .trim();
}

/** Split an answer into its listed parts: commas (، ,), semicolons, slashes, newlines, "and"/"و"/"or"/"أو". */
function splitItems(raw: string): string[] {
  return raw
    .split(/[,،;؛/\n|]+|\s+(?:and|or|&|و|او|أو)\s+/i)
    .map(normalizeAnswer)
    .filter(Boolean);
}

function editDistance(a: string, b: string): number {
  if (a === b) return 0;
  const prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    let diag = prev[0];
    prev[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const tmp = prev[j];
      prev[j] = Math.min(prev[j] + 1, prev[j - 1] + 1, diag + (a[i - 1] === b[j - 1] ? 0 : 1));
      diag = tmp;
    }
  }
  return prev[b.length];
}

/** Typos allowed for a word of this length: none for short words, 1 for medium, 2 for long. */
const allowedEdits = (len: number) => (len <= 3 ? 0 : len <= 7 ? 1 : 2);

/** Does a typed piece match an expected piece (ignoring spaces, allowing small typos and a leading "و")? */
function closeEnough(typed: string, expected: string): boolean {
  const t = typed.replace(/\s/g, "");
  const e = expected.replace(/\s/g, "");
  if (!t || !e) return false;
  const tol = allowedEdits(e.length);
  if (editDistance(t, e) <= tol) return true;
  // Arabic "و" glued to the next word ("واتخذ").
  return t.length > 2 && t.startsWith("و") && editDistance(t.slice(1), e) <= tol;
}

/** Fraction of `expected` pieces found among `typed` pieces (each typed piece used once, any order). */
function coverage(typed: string[], expected: string[]): number {
  if (!expected.length) return 0;
  const left = [...typed];
  let hit = 0;
  for (const e of expected) {
    const i = left.findIndex((t) => closeEnough(t, e));
    if (i >= 0) {
      hit++;
      left.splice(i, 1);
    }
  }
  return hit / expected.length;
}

/**
 * Score a typed cloze answer from 0 to 1. Forgiving about diacritics, letter variants, punctuation,
 * separators (، , و and), order of listed items and small typos, and gives partial credit:
 * "جعل" for "جَعَلَ، اتَّخَذَ" scores 0.5.
 */
export function scoreClozeAnswer(typed: string, expected: string): number {
  if (isMathAnswer(expected)) return scoreMathAnswer(typed, expected);
  const t = normalizeAnswer(typed);
  const e = normalizeAnswer(expected);
  if (!t || !e) return 0;
  if (t === e || closeEnough(t, e)) return 1;

  const expItems = splitItems(expected);
  const typedItems = splitItems(typed);
  let best = 0;
  if (expItems.length > 1) best = coverage(typedItems, expItems);

  // Word-level fallback: half an answer earns half the marks.
  const expWords = e.split(" ");
  if (expWords.length > 1) {
    const typedWords = t.split(" ").flatMap((w) => (w.length > 2 && w.startsWith("و") ? [w, w.slice(1)] : [w]));
    best = Math.max(best, coverage(typedWords, expWords));
  }
  return Math.round(best * 100) / 100;
}

/** Back-compat boolean: is the typed answer fully correct? */
export function matchClozeAnswer(typed: string, expected: string): boolean {
  return scoreClozeAnswer(typed, expected) >= 1;
}

/** Convert {{blank}} tokens into highlighted markdown for card-list previews. */
export function clozePreviewMarkdown(src: string | null | undefined): string {
  return fillCloze(src, (answer) => `==${answer}==`);
}

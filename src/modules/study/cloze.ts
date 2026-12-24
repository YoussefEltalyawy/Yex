import { isMathAnswer, plainMath, scoreMathAnswer } from "./mathAnswer";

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

/** Words that carry no knowledge, so leaving them out costs nothing. */
const FILLER = new Set(["the", "a", "an", "is", "are", "was", "were"]);
const withoutThe = (s: string) => s.replace(/\bthe\b/g, "");

const FORMULA = /\$[^$]+\$/g;
const JOINERS = new Set(["thus", "so", "and", "then", "hence", "therefore", "or", "و", "او"]);
const PIECES = /[,;،؛\n]|=>|[⇒→∴]|\s+(?:thus|so|and|then|hence|therefore|or|و|او|أو)\s+/i;

/** An answer with formulas in it: one formula, several joined ("X_L = X_C, thus Z = R"), or a phrase with symbols. */
function scoreFormulas(typed: string, expected: string): number {
  const whole = scoreMathAnswer(typed, expected);
  const formulas = expected.match(FORMULA) ?? [];
  const words = normalizeAnswer(expected.replace(FORMULA, " ")).split(" ").filter((w) => w && !JOINERS.has(w));
  if (whole >= 1 || (!words.length && formulas.length < 2)) return whole;
  if (!words.length) {
    const left = typed.split(PIECES).filter((p) => p.trim());
    let sum = 0;
    for (const f of formulas) {
      const scores = left.map((p) => scoreMathAnswer(p, f));
      const best = Math.max(0, ...scores);
      if (best) left.splice(scores.indexOf(best), 1);
      sum += best;
    }
    return Math.max(whole, Math.round((sum / formulas.length) * 100) / 100);
  }
  // Word matching ignores signs and operators, so it may only judge formulas that are plain symbols.
  const plain = (s: string) => plainMath(s).replace(/_/g, "");
  return formulas.some((f) => /[-+*/^=<>|]/.test(plain(f))) ? whole : Math.max(whole, scoreWords(plain(typed), plain(expected)));
}

/**
 * Score a typed cloze answer from 0 to 1. Forgiving about diacritics, letter variants, punctuation,
 * separators (، , و and), order of listed items and small typos, and gives partial credit:
 * "جعل" for "جَعَلَ، اتَّخَذَ" scores 0.5.
 */
export function scoreClozeAnswer(typed: string, expected: string): number {
  return isMathAnswer(expected) ? scoreFormulas(typed, expected) : scoreWords(typed, expected);
}

function scoreWords(typed: string, expected: string): number {
  const t = normalizeAnswer(typed);
  const e = normalizeAnswer(expected);
  if (!t || !e) return 0;
  if (t === e || closeEnough(t, e) || closeEnough(withoutThe(t), withoutThe(e))) return 1;

  const expItems = splitItems(expected);
  const typedItems = splitItems(typed);
  let best = 0;
  if (expItems.length > 1) best = coverage(typedItems, expItems);

  // Word-level fallback: half an answer earns half the marks.
  const allWords = e.split(" ");
  const content = allWords.filter((w) => !FILLER.has(w));
  const expWords = content.length > 1 ? content : allWords;
  if (expWords.length > 1) {
    const typedWords = t.split(" ").flatMap((w) => (w.length > 2 && w.startsWith("و") ? [w, w.slice(1)] : [w]));
    best = Math.max(best, coverage(typedWords, expWords));
  }
  return Math.round(best * 100) / 100;
}

/**
 * Which answer each blank is marked against. Normally its own; with `anyOrder` the typed answers are paired
 * with the expected ones for the best total, each used once, staying in place on a tie. Port: `Cloze.order` on iOS.
 */
export function clozeOrder(inputs: string[], expected: string[], anyOrder: boolean): number[] {
  const own = expected.map((_, i) => i);
  if (!anyOrder || expected.length < 2) return own;
  const s = own.map((i) => expected.map((e) => scoreClozeAnswer(inputs[i] ?? "", e)));
  const pairs = own.flatMap((i) => own.map((j) => [i, j] as const));
  pairs.sort(([a, b], [c, d]) => s[c][d] - s[a][b] || Number(c === d) - Number(a === b) || a - c || b - d);
  const order: number[] = own.map(() => -1);
  const used = new Set<number>();
  for (const [i, j] of pairs) {
    if (order[i] >= 0 || used.has(j)) continue;
    order[i] = j;
    used.add(j);
  }
  // The best single pair can cost a better total; trade answers while that helps.
  for (let better = true; better; ) {
    better = false;
    for (const a of own)
      for (const b of own.slice(a + 1))
        if (s[a][order[b]] + s[b][order[a]] > s[a][order[a]] + s[b][order[b]] + 1e-9) {
          [order[a], order[b]] = [order[b], order[a]];
          better = true;
        }
  }
  return order;
}

/** Back-compat boolean: is the typed answer fully correct? */
export function matchClozeAnswer(typed: string, expected: string): boolean {
  return scoreClozeAnswer(typed, expected) >= 1;
}

/** Convert {{blank}} tokens into highlighted markdown for card-list previews. */
export function clozePreviewMarkdown(src: string | null | undefined): string {
  return fillCloze(src, (answer) => `==${answer}==`);
}

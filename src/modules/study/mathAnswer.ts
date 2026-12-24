/**
 * Typed math answers. Reads both LaTeX and plain typing ("1/2 sin 2θ", "tan x + c"), compares by value
 * instead of spelling, and turns what was typed back into LaTeX for display. Port: `MathAnswer` in ios/YEX/Flashcards.swift.
 */
const FUNCS: Record<string, (x: number) => number> = {
  sin: Math.sin,
  cos: Math.cos,
  tan: Math.tan,
  sec: (x) => 1 / Math.cos(x),
  csc: (x) => 1 / Math.sin(x),
  cosec: (x) => 1 / Math.sin(x),
  cot: (x) => 1 / Math.tan(x),
  arcsin: Math.asin,
  arccos: Math.acos,
  arctan: Math.atan,
  ln: Math.log,
  log: Math.log10,
  exp: Math.exp,
  sqrt: Math.sqrt,
};
const INVERSE: Record<string, (x: number) => number> = { sin: Math.asin, cos: Math.acos, tan: Math.atan };
const GREEK: Record<string, string> = { θ: "theta", α: "alpha", β: "beta", γ: "gamma", δ: "delta", λ: "lambda", μ: "mu", π: "pi", ρ: "rho", σ: "sigma", φ: "phi", ϕ: "phi", ω: "omega", ε: "epsilon", τ: "tau" };
const GREEK_NAMES = Object.values(GREEK);
const NAMES = [...Object.keys(FUNCS), ...GREEK_NAMES].sort((a, b) => b.length - a.length);
const SUPERS = "⁰¹²³⁴⁵⁶⁷⁸⁹";

export const isMathAnswer = (expected: string) => /\$|\\[a-z]/i.test(expected);

/** LaTeX or typed text as one plain line: `\frac{1}{2}\sin 2\theta` becomes `((1)/(2))sin 2theta`. */
export function plainMath(src: string): string {
  let s = src
    .replace(/\$/g, "")
    .replace(/[⁻⁰¹²³⁴-⁹]+/g, (m) => `^(${[...m].map((c) => (c === "⁻" ? "-" : SUPERS.indexOf(c))).join("")})`)
    .replace(/[٠-٩]/g, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d)))
    .replace(/٫/g, ".")
    .replace(/\\(?:left|right|[bB]igg?[lr]?|displaystyle|limits)(?![a-zA-Z])\.?/g, " ")
    .replace(/\\(?:quad|qquad)(?![a-zA-Z])|\\[,;:! ]/g, " ")
    .replace(/\\(?:cdot|times)(?![a-zA-Z])|[×·⋅∙]/g, "*")
    .replace(/÷/g, "/")
    .replace(/[−–]/g, "-")
    .replace(/\\[lr]?vert(?![a-zA-Z])/g, "|")
    .replace(/\\var(?=epsilon|phi|theta)/g, "\\")
    .replace(/\^\s*(?:\{\s*\\circ\s*\}|\\circ(?![a-zA-Z]))/g, "°")
    .replace(/\\[dtc]?frac\s*(\d)\s*(\d)/g, "(($1)/($2))")
    .replace(/√/g, "sqrt")
    .replace(/[θαβγδλμπρσφϕωετ]/g, (c) => ` ${GREEK[c]} `);
  for (let before = ""; before !== s; ) {
    before = s;
    s = s
      .replace(/\\[dtc]?frac\s*\{([^{}]*)\}\s*\{([^{}]*)\}/g, "(($1)/($2))")
      .replace(/\\sqrt\s*\{([^{}]*)\}/g, "sqrt($1)")
      .replace(/\\(?:text|mathrm|operatorname|mathbf|ce)\s*\{([^{}]*)\}/g, " $1 ")
      .replace(/([\^_])\s*\{([^{}]*)\}/g, "$1($2)");
  }
  return s.replace(/[\\{}]/g, "").replace(/\s+/g, " ").trim().toLowerCase();
}

interface Node {
  /** Value at sample point k. */
  v: (k: number) => number;
  tex: string;
  /** LaTeX without its own brackets, for fractions and powers. */
  bare?: string;
}

/** A fixed pseudo-random value per variable; odd points are negative so |x| and x differ. */
function sample(name: string, k: number): number {
  let h = 7;
  for (const c of name) h = (h * 31 + c.charCodeAt(0)) % 9973;
  const r = Math.abs(Math.sin(h * 12.9898 + (k >> 1) * 78.233) * 43758.5453) % 1;
  return (0.3 + r) * (k % 2 ? -1 : 1);
}

export function parseMath(src: string): Node | null {
  const tokens: string[] = [];
  let rest = plainMath(src);
  while (rest) {
    const m = /^(?:\s+|\d+(?:\.\d+)?|\.\d+|[-+*/^_()|°])/.exec(rest);
    const t = m?.[0] ?? NAMES.find((n) => rest.startsWith(n)) ?? /^[a-z]/.exec(rest)?.[0];
    if (!t) return null;
    if (t.trim()) tokens.push(t);
    rest = rest.slice(t.length);
  }
  let i = 0;
  let inAbs = false;
  const peek = () => tokens[i];
  const isFunc = (t: string | undefined) => !!t && Object.hasOwn(FUNCS, t);
  const startsFactor = (t: string | undefined) => !!t && (/^[\d.a-z(°]/.test(t) || (t === "|" && !inAbs));
  const fail = (): never => {
    throw new Error("not math");
  };
  const group = (close: string): Node => {
    const outer = inAbs;
    inAbs = close === "|";
    i++;
    const e = expr();
    if (tokens[i++] !== close) fail();
    inAbs = outer;
    return e;
  };
  const power = (base: Node): Node => {
    if (peek() !== "^") return base;
    i++;
    const neg = peek() === "-" && !!++i;
    const p = atom();
    return { v: (k) => Math.pow(base.v(k), neg ? -p.v(k) : p.v(k)), tex: `${base.tex}^{${neg ? "-" : ""}${p.bare ?? p.tex}}` };
  };
  const atom = (): Node => {
    const t = peek();
    if (!t) return fail();
    if (t === "(") {
      const e = group(")");
      return { v: e.v, tex: `\\left(${e.tex}\\right)`, bare: e.tex };
    }
    if (t === "|" && !inAbs) {
      const e = group("|");
      return { v: (k) => Math.abs(e.v(k)), tex: `\\left|${e.tex}\\right|` };
    }
    if (isFunc(t)) return func();
    i++;
    if (/^[\d.]/.test(t)) return { v: () => Number(t), tex: t };
    if (t === "°") return { v: () => Math.PI / 180, tex: "^{\\circ}" };
    if (!/^[a-z]/.test(t)) return fail();
    let name = t;
    let tex = GREEK_NAMES.includes(t) ? `\\${t} ` : t;
    if (peek() === "_") {
      i++;
      const paren = peek() === "(";
      if (paren) i++;
      const sub = tokens[i++] ?? fail();
      if (paren && tokens[i++] !== ")") fail();
      name += `_${sub}`;
      tex = `${tex}_{${sub}}`;
    }
    return { v: name === "pi" ? () => Math.PI : name === "e" ? () => Math.E : (k) => sample(name, k), tex };
  };
  const func = (): Node => {
    const name = tokens[i++];
    let exp: Node | null = null;
    let inverse = false;
    if (peek() === "^") {
      i++;
      const neg = peek() === "-" && !!++i;
      const p = atom();
      exp = neg ? { v: (k) => -p.v(k), tex: `-${p.bare ?? p.tex}` } : { v: p.v, tex: p.bare ?? p.tex };
      inverse = !!INVERSE[name] && exp.v(0) === -1;
    }
    let arg: Node;
    if (peek() === "(" || peek() === "|" || isFunc(peek())) arg = atom();
    else {
      // "sin 2θ cos θ": the argument runs until an operator, a bracket or the next function.
      if (!startsFactor(peek())) fail();
      arg = power(atom());
      while (name !== "sqrt" && startsFactor(peek()) && !isFunc(peek()) && peek() !== "(" && peek() !== "|") {
        const a = arg;
        const b = power(atom());
        arg = { v: (k) => a.v(k) * b.v(k), tex: a.tex + b.tex };
      }
    }
    const f = inverse ? INVERSE[name] : FUNCS[name];
    const e = exp;
    const v = e && !inverse ? (k: number) => Math.pow(f(arg.v(k)), e.v(k)) : (k: number) => f(arg.v(k));
    if (name === "sqrt") return { v, tex: `\\sqrt{${arg.bare ?? arg.tex}}` };
    return { v, tex: `${name === "cosec" ? "\\csc" : `\\${name}`}${e ? `^{${e.tex}}` : ""} ${arg.tex}` };
  };
  const factor = () => power(atom());
  const term = (): Node => {
    let a = factor();
    for (;;) {
      const op = peek();
      if (op === "*" || op === "/") i++;
      else if (!startsFactor(op)) return a;
      const l = a;
      const r = factor();
      a =
        op === "/"
          ? { v: (k) => l.v(k) / r.v(k), tex: `\\frac{${l.bare ?? l.tex}}{${r.bare ?? r.tex}}` }
          : { v: (k) => l.v(k) * r.v(k), tex: `${l.tex}${op === "*" ? "\\cdot " : ""}${r.tex}` };
    }
  };
  const expr = (): Node => {
    let sign = 1;
    let lead = "";
    if (peek() === "-" || peek() === "+") {
      if (tokens[i++] === "-") {
        sign = -1;
        lead = "-";
      }
    }
    const first = term();
    let a: Node = { v: (k) => sign * first.v(k), tex: lead + first.tex };
    while (peek() === "+" || peek() === "-") {
      const op = tokens[i++];
      const l = a;
      const r = term();
      a = { v: (k) => (op === "+" ? l.v(k) + r.v(k) : l.v(k) - r.v(k)), tex: `${l.tex} ${op} ${r.tex}` };
    }
    return a;
  };
  try {
    const e = expr();
    return i === tokens.length ? e : null;
  } catch {
    return null;
  }
}

/** Same value everywhere we look. `positive` ignores the sign cases, so ln x passes for ln|x|. */
function same(a: Node, b: Node, positive = false): boolean {
  let hits = 0;
  for (let k = 0; k < 12; k++) {
    if (positive && k % 2) continue;
    const x = a.v(k);
    const y = b.v(k);
    if (!Number.isFinite(x) && !Number.isFinite(y)) continue;
    if (!(Math.abs(x - y) <= 1e-7 * Math.max(1, Math.abs(x), Math.abs(y)))) return false;
    hits++;
  }
  return hits >= 3;
}

/** 1 when equal in value; 0.5 when only the "+ c" or the absolute-value bars are missing. */
export function scoreMathAnswer(typed: string, expected: string): number {
  if (!typed.trim()) return 0;
  // An equation matches side by side, either way round.
  const want = expected.split("=");
  if (want.length > 1) {
    const sides = typed.split("=");
    if (sides.length !== want.length) return 0;
    const score = (list: string[]) => Math.min(...list.map((side, i) => scoreMathAnswer(side, want[i])));
    return Math.max(score(sides), score([...sides].reverse()));
  }
  // Subscripts are typed without the underscore: "XL" is X_L.
  const spelled = (s: string) => plainMath(s).replace(/_\(([^()]*)\)/g, "$1").replace(/[\s_]/g, "");
  if (spelled(typed) === spelled(expected)) return 1;
  const flat = (s: string) => plainMath(s).replace(/[\s()_]/g, "");
  const t = parseMath(typed);
  const e = parseMath(expected);
  if (!t || !e) return flat(typed) === flat(expected) ? 1 : 0;
  if (same(t, e)) return 1;
  if (same(t, e, true)) return 0.5;
  const plusC = parseMath(`${typed} + c`);
  return /\+c$/.test(flat(expected)) && plusC && same(plusC, e, true) ? 0.5 : 0;
}

/** What was typed, as LaTeX, or null when it isn't math we understand. */
export const typedToLatex = (typed: string): string | null => (typed.trim() ? (parseMath(typed)?.tex ?? null) : null);

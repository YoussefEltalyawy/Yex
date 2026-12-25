import katex from "katex";
import "katex/dist/katex.min.css";
import "katex/contrib/mhchem";

/** The same formulas come back on every card, list and page, and drawing one is the slowest part of showing text. */
const drawn = new Map<string, string>();
const KEEP = 2000;

/** Render LaTeX (including mhchem `\ce{...}` chemistry equations) safely via KaTeX. */
export function renderLatex(latex: string, displayMode: boolean): string {
  const src = (latex ?? "").trim();
  if (!src) return "";
  const key = (displayMode ? "d" : "i") + src;
  const known = drawn.get(key);
  if (known !== undefined) return known;
  try {
    const html = katex.renderToString(src, {
      displayMode,
      throwOnError: false,
      strict: false,
      trust: false,
    });
    if (drawn.size >= KEEP) drawn.delete(drawn.keys().next().value!);
    drawn.set(key, html);
    return html;
  } catch {
    return src.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
  }
}

/** `$x$`. A space before the closing `$` is accepted when the content is clearly math (`$\cos 2\theta = $`), so prices stay text. */
export const INLINE_MATH_RE = /^\$(?!\$)(?!\s)([^$\n]*?(?:[^\s\\]|[\\^_=][^$\n]*?\s+))\$(?!\d)/;
/** `$$x$$` in the middle of a line. */
export const INLINE_DISPLAY_MATH_RE = /^\$\$([^$\n]+?)\$\$/;
export const DISPLAY_MATH_BLOCK_RE = /^\$\$\s*\r?\n([\s\S]*?)\r?\n\$\$(?:\r?\n|$)/;
export const DISPLAY_MATH_SINGLE_RE = /^\$\$([^\n]+?)\$\$(?:\r?\n|$)/;

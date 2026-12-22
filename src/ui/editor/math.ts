import katex from "katex";
import "katex/dist/katex.min.css";
import "katex/contrib/mhchem";

/** Render LaTeX (including mhchem `\ce{...}` chemistry equations) safely via KaTeX. */
export function renderLatex(latex: string, displayMode: boolean): string {
  const src = (latex ?? "").trim();
  if (!src) return "";
  try {
    return katex.renderToString(src, {
      displayMode,
      throwOnError: false,
      strict: false,
      trust: false,
    });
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

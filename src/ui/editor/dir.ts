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

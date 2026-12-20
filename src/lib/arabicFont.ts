import ar400 from "@fontsource/ibm-plex-sans-arabic/files/ibm-plex-sans-arabic-arabic-400-normal.woff2?url";
import ar500 from "@fontsource/ibm-plex-sans-arabic/files/ibm-plex-sans-arabic-arabic-500-normal.woff2?url";
import ar600 from "@fontsource/ibm-plex-sans-arabic/files/ibm-plex-sans-arabic-arabic-600-normal.woff2?url";
import ar700 from "@fontsource/ibm-plex-sans-arabic/files/ibm-plex-sans-arabic-arabic-700-normal.woff2?url";

/**
 * "YEX Arabic": IBM Plex Sans Arabic scaled up via `size-adjust`, limited to Arabic code points.
 * Arabic glyphs sit visually smaller than Latin at the same font-size; this enlarges only them,
 * everywhere (UI, notes, cards) without touching Latin text or layout metrics.
 */
export type ArabicScale = "normal" | "large" | "larger";
export const ARABIC_SCALES: Record<ArabicScale, number> = { normal: 1, large: 1.14, larger: 1.26 };
const KEY = "yex-arabic-scale";
const RANGE = "U+0600-06FF, U+0750-077F, U+0870-08FF, U+FB50-FDFF, U+FE70-FEFC";

let faces: FontFace[] = [];

export const getArabicScale = (): ArabicScale => {
  const v = localStorage.getItem(KEY);
  return v === "normal" || v === "larger" ? v : "large";
};

export function applyArabicScale(scale: ArabicScale = getArabicScale()) {
  localStorage.setItem(KEY, scale);
  for (const f of faces) document.fonts.delete(f);
  const sizeAdjust = `${Math.round(ARABIC_SCALES[scale] * 100)}%`;
  faces = (
    [
      ["400", ar400],
      ["500", ar500],
      ["600", ar600],
      ["700", ar700],
    ] as const
  ).map(([weight, url]) => {
    // sizeAdjust is supported by Chromium/WebView2 but missing from TS's DOM typings.
    const desc = { weight, unicodeRange: RANGE, sizeAdjust, display: "swap" } as FontFaceDescriptors;
    return new FontFace("YEX Arabic", `url(${url}) format("woff2")`, desc);
  });
  for (const f of faces) {
    document.fonts.add(f);
    void f.load().catch(() => {});
  }
}

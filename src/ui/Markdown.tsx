import { XIcon } from "@phosphor-icons/react";
import { Marked, type Tokens } from "marked";
import { memo, useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { backend } from "@/lib/backend";
import { cn } from "@/lib/utils";
import { Icon } from "./core";
import { usePresence } from "./Motion";
import { POP_OUT_MS } from "./overlay";
import { CALLOUT_START_RE, detectDir, isHexColor, parseCallout, TEXT_COLORS, TINT_KEYS } from "./editor/dir";
import { DISPLAY_MATH_BLOCK_RE, DISPLAY_MATH_SINGLE_RE, INLINE_DISPLAY_MATH_RE, INLINE_MATH_RE, renderLatex } from "./editor/math";

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
const safeHref = (h: string) => (/^(https?:|mailto:|#)/i.test(h) ? h : "#");

const highlightExt = {
  name: "yexHighlight",
  level: "inline" as const,
  start(src: string) {
    return src.indexOf("==");
  },
  tokenizer(this: { lexer: { inlineTokens: (s: string) => Tokens.Generic[] } }, src: string) {
    if (!src.startsWith("==") || src.startsWith("===")) return undefined;
    const m = /^==(?![\s=])([^\n]*?[^\s=])==(?!=)/.exec(src);
    if (!m) return undefined;
    return {
      type: "yexHighlight",
      raw: m[0],
      text: m[1],
      tokens: this.lexer.inlineTokens(m[1]),
    };
  },
  renderer(this: { parser: { parseInline: (t: Tokens.Generic[]) => string } }, token: Tokens.Generic) {
    return `<mark class="yex-mark yex-mark-butter">${this.parser.parseInline(token.tokens ?? [])}</mark>`;
  },
};

const subExt = {
  name: "yexSub",
  level: "inline" as const,
  start(src: string) {
    return src.toLowerCase().indexOf("<sub>");
  },
  tokenizer(this: { lexer: { inlineTokens: (s: string) => Tokens.Generic[] } }, src: string) {
    const m = /^<sub>([\s\S]+?)<\/sub>/i.exec(src);
    if (!m) return undefined;
    return { type: "yexSub", raw: m[0], tokens: this.lexer.inlineTokens(m[1]) };
  },
  renderer(this: { parser: { parseInline: (t: Tokens.Generic[]) => string } }, token: Tokens.Generic) {
    return `<sub>${this.parser.parseInline(token.tokens ?? [])}</sub>`;
  },
};

const supExt = {
  name: "yexSup",
  level: "inline" as const,
  start(src: string) {
    return src.toLowerCase().indexOf("<sup>");
  },
  tokenizer(this: { lexer: { inlineTokens: (s: string) => Tokens.Generic[] } }, src: string) {
    const m = /^<sup>([\s\S]+?)<\/sup>/i.exec(src);
    if (!m) return undefined;
    return { type: "yexSup", raw: m[0], tokens: this.lexer.inlineTokens(m[1]) };
  },
  renderer(this: { parser: { parseInline: (t: Tokens.Generic[]) => string } }, token: Tokens.Generic) {
    return `<sup>${this.parser.parseInline(token.tokens ?? [])}</sup>`;
  },
};

// Rendered formulas wait here while the rest is parsed, so their markup never affects text direction.
const MATH_SLOT_RE = /\uE010(\d+)\uE011/g;
let mathSlots: string[] = [];
const mathSlot = (html: string) => `\uE010${mathSlots.push(html) - 1}\uE011`;

const displayMathExt = {
  name: "yexDisplayMath",
  level: "block" as const,
  start(src: string) {
    return src.indexOf("$$");
  },
  tokenizer(src: string) {
    const multi = DISPLAY_MATH_BLOCK_RE.exec(src);
    if (multi) return { type: "yexDisplayMath", raw: multi[0], latex: multi[1].trim() };
    const single = DISPLAY_MATH_SINGLE_RE.exec(src);
    if (single) return { type: "yexDisplayMath", raw: single[0], latex: single[1].trim() };
    return undefined;
  },
  renderer(token: Tokens.Generic) {
    return mathSlot(`<div class="yex-math-block my-2 rounded-xl bg-surface-2/60 px-4 py-3 text-center" dir="ltr">${renderLatex(String(token.latex ?? ""), true)}</div>`);
  },
};

const inlineMathExt = {
  name: "yexInlineMath",
  level: "inline" as const,
  start(src: string) {
    const m = /\$(?!\s)/.exec(src);
    return m ? m.index : -1;
  },
  tokenizer(src: string) {
    const m = INLINE_DISPLAY_MATH_RE.exec(src) ?? INLINE_MATH_RE.exec(src);
    if (!m) return undefined;
    if (/^\d+(?:[.,]\d+)?\s+[a-z]+\s*$/i.test(m[1])) return undefined;
    return { type: "yexInlineMath", raw: m[0], latex: m[1].trim() };
  },
  renderer(token: Tokens.Generic) {
    return mathSlot(`<span class="yex-inline-math" dir="ltr">${renderLatex(String(token.latex ?? ""), false)}</span>`);
  },
};

type InlineThis = { lexer: { inlineTokens: (s: string) => Tokens.Generic[] } };
type InlineParser = { parser: { parseInline: (t: Tokens.Generic[]) => string } };
type BlockThis = { lexer: { blockTokens: (s: string) => Tokens.Generic[] } };
type BlockParser = { parser: { parse: (t: Tokens.Generic[]) => string } };

/** Agents write `> [!tip] Title` callouts; render them as tinted cards (never raw `[!tip]`). */
const calloutExt = {
  name: "yexCallout",
  level: "block" as const,
  start(src: string) {
    const m = CALLOUT_START_RE.exec(src);
    return m ? (m[0].startsWith("\n") ? m.index + 1 : m.index) : -1;
  },
  tokenizer(this: BlockThis, src: string) {
    const c = parseCallout(src);
    if (!c) return undefined;
    return { type: "yexCallout", raw: c.raw, tint: c.tint, tokens: this.lexer.blockTokens(c.body) };
  },
  renderer(this: BlockParser, token: Tokens.Generic) {
    return `<div class="yex-callout tint-${token.tint}"><div class="yex-callout-body">${this.parser.parse(token.tokens ?? [])}</div></div>`;
  },
};

const tintedMarkExt = {
  name: "yexMarkTag",
  level: "inline" as const,
  start(src: string) {
    return src.toLowerCase().indexOf("<mark");
  },
  tokenizer(this: InlineThis, src: string) {
    const m = /^<mark(?:\s+data-tint=["'](#[0-9a-f]{6}|[a-z]+)["'])?[^>]*>([\s\S]+?)<\/mark>/i.exec(src);
    if (!m) return undefined;
    const raw = (m[1] ?? "butter").toLowerCase();
    const tint = isHexColor(raw) || (TINT_KEYS as readonly string[]).includes(raw) ? raw : "butter";
    return { type: "yexMarkTag", raw: m[0], tint, tokens: this.lexer.inlineTokens(m[2]) };
  },
  renderer(this: InlineParser, token: Tokens.Generic) {
    const inner = this.parser.parseInline(token.tokens ?? []);
    const tint = String(token.tint);
    return isHexColor(tint)
      ? `<mark class="yex-mark" style="--mark: ${tint}; --mark-k: 0.6">${inner}</mark>`
      : `<mark class="yex-mark yex-mark-${tint}">${inner}</mark>`;
  },
};

const textColorExt = {
  name: "yexTextColor",
  level: "inline" as const,
  start(src: string) {
    return src.toLowerCase().indexOf("<span data-color=");
  },
  tokenizer(this: InlineThis, src: string) {
    const m = /^<span\s+data-color=["'](#[0-9a-f]{6}|[a-z]+)["']>([\s\S]+?)<\/span>/i.exec(src);
    if (!m) return undefined;
    const color = m[1].toLowerCase();
    if (!isHexColor(color) && !(TEXT_COLORS as readonly string[]).includes(color)) return undefined;
    return { type: "yexTextColor", raw: m[0], color, tokens: this.lexer.inlineTokens(m[2]) };
  },
  renderer(this: InlineParser, token: Tokens.Generic) {
    const inner = this.parser.parseInline(token.tokens ?? []);
    const color = String(token.color);
    if (color === "default") return inner;
    return isHexColor(color) ? `<span style="color: ${color}">${inner}</span>` : `<span class="yex-color-${color}">${inner}</span>`;
  },
};

const underlineExt = {
  name: "yexUnderline",
  level: "inline" as const,
  start(src: string) {
    return src.toLowerCase().indexOf("<u>");
  },
  tokenizer(this: InlineThis, src: string) {
    const m = /^<u>([\s\S]+?)<\/u>/i.exec(src);
    return m ? { type: "yexUnderline", raw: m[0], tokens: this.lexer.inlineTokens(m[1]) } : undefined;
  },
  renderer(this: InlineParser, token: Tokens.Generic) {
    return `<u>${this.parser.parseInline(token.tokens ?? [])}</u>`;
  },
};

/** `<details open><summary>Title</summary>…</details>` toggles from the editor. */
const detailsExt = {
  name: "yexDetails",
  level: "block" as const,
  start(src: string) {
    return src.toLowerCase().indexOf("<details");
  },
  tokenizer(this: BlockThis & InlineThis, src: string) {
    const m = /^<details(\s+open)?\s*>\s*<summary>([\s\S]*?)<\/summary>([\s\S]*?)<\/details>[ \t]*(?:\n|$)/i.exec(src);
    if (!m) return undefined;
    return { type: "yexDetails", raw: m[0], open: !!m[1], summary: this.lexer.inlineTokens(m[2].trim()), tokens: this.lexer.blockTokens(m[3].trim()) };
  },
  renderer(this: BlockParser & InlineParser, token: Tokens.Generic) {
    return `<details class="yex-details"${token.open ? " open" : ""}><summary>${this.parser.parseInline(token.summary ?? [])}</summary>${this.parser.parse(token.tokens ?? [])}</details>`;
  },
};

const md = new Marked({
  gfm: true,
  breaks: true,
  extensions: [calloutExt, detailsExt, displayMathExt, inlineMathExt, subExt, supExt, highlightExt, tintedMarkExt, textColorExt, underlineExt],
  renderer: {
    // Raw HTML is shown as text: notes may come from AI agents, never trust markup.
    html: ({ text }: Tokens.HTML | Tokens.Tag) => esc(text),
    link({ href, title, tokens }: Tokens.Link) {
      return `<a href="${esc(safeHref(href))}" target="_blank" rel="noreferrer"${title ? ` title="${esc(title)}"` : ""}>${this.parser.parseInline(tokens)}</a>`;
    },
    image({ href, text }: Tokens.Image) {
      return `<img src="${esc(backend().fileUrl(href))}" alt="${esc(text)}" loading="lazy" class="cursor-zoom-in" />`;
    },
  },
});

const stripTags = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/[\uE000\uE010]\d+[\uE001\uE011]/g, " ").replace(/&[a-z#0-9]+;/gi, " ");

function applyAutoDir(html: string): string {
  return html.replace(/<(ul|ol|li|blockquote|p|h[1-6]|td|th)>([\s\S]*?)(?=<\/\1>)/gi, (_m, tag: string, inner: string) => {
    const dir = detectDir(stripTags(inner));
    return `<${tag} dir="${dir ?? "auto"}">${inner}`;
  });
}

const fillMath = (html: string) => html.replace(MATH_SLOT_RE, (_m, i: string) => mathSlots[Number(i)] ?? "");

export function renderMarkdown(src: string) {
  mathSlots = [];
  const raw = md.parse(src) as string;
  let out = raw.replace(/<(ul|ol|li|blockquote|p|h[1-6]|td|th)>/gi, (_m, tag: string) => `<${tag.toLowerCase()}>`);
  // Two passes ensure nested lists/paragraphs/quotes all receive accurate explicit dir attrs.
  out = applyAutoDir(out);
  out = applyAutoDir(out);
  // Fill-in-the-blank cards leave a numbered marker where each blank is mounted.
  return fillMath(out).replace(/\uE000(\d+)\uE001/g, '<span data-blank="$1"></span>');
}

/** One line of Markdown (math, bold, highlights), with no paragraphs around it. */
export function renderInlineMarkdown(src: string) {
  mathSlots = [];
  return fillMath(md.parseInline(src) as string);
}

/** The first line worth showing in a list row: no heading or list marks, images named instead of drawn. */
export function previewLine(src: string | null | undefined): string {
  const lines = (src ?? "").replace(/!\[[^\]]*\]\([^)]*\)/g, " ").split("\n");
  const line = lines.map((l) => l.replace(/^\s*(?:#{1,6}\s+|>\s*(?:\[![\w-]+\][+-]?\s*)?|[-*+]\s+)/, "").trim()).find((l) => l && l !== "$$");
  return line ?? (src?.includes("![") ? "Image question" : "");
}

export function ImageLightbox({ src, onClose }: { src: string | null; onClose: () => void }) {
  useEffect(() => {
    if (!src) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        onClose();
      }
    };
    document.addEventListener("keydown", onKey, true);
    return () => document.removeEventListener("keydown", onKey, true);
  }, [src, onClose]);

  const p = usePresence(!!src, src, POP_OUT_MS);
  if (!p) return null;
  return createPortal(
    <div
      onClick={onClose}
      inert={p.closing}
      className={cn(p.closing ? "anim-fade-out" : "anim-fade", "fixed inset-0 z-[70] flex items-center justify-center bg-black/75 p-6 backdrop-blur-sm")}
    >
      <button
        type="button"
        onClick={onClose}
        aria-label="Close preview"
        className="absolute right-5 top-5 grid size-9 place-items-center rounded-full bg-white/15 text-white transition-colors hover:bg-white/25"
      >
        <Icon icon={XIcon} size={18} />
      </button>
      <img
        src={p.content ?? undefined}
        alt=""
        onClick={(e) => e.stopPropagation()}
        className="anim-pop max-h-[88vh] max-w-[92vw] rounded-xl bg-white object-contain shadow-pop"
      />
    </div>,
    document.body,
  );
}

export const Markdown = memo(function Markdown({ source, className, compact = true }: { source: string | null | undefined; className?: string; compact?: boolean }) {
  const html = useMemo(() => renderMarkdown(source ?? ""), [source]);
  const [zoom, setZoom] = useState<string | null>(null);
  return (
    <>
      <div
        className={cn("prose-yex selectable", compact && "compact", className)}
        dangerouslySetInnerHTML={{ __html: html }}
        onClick={(e) => {
          const t = e.target as HTMLElement;
          if (t.tagName === "IMG") {
            e.stopPropagation();
            setZoom((t as HTMLImageElement).src);
          }
        }}
      />
      <ImageLightbox src={zoom} onClose={() => setZoom(null)} />
    </>
  );
});

/** Short text that may hold math: choices, hints, key points, titles, list rows. Use it instead of printing the string. */
export const InlineMarkdown = memo(function InlineMarkdown({ source, className }: { source: string | null | undefined; className?: string }) {
  const html = useMemo(() => renderInlineMarkdown(source ?? ""), [source]);
  return <span dir="auto" className={cn("prose-inline", className)} dangerouslySetInnerHTML={{ __html: html }} />;
});

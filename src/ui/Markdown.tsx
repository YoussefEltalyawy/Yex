import { XIcon } from "@phosphor-icons/react";
import { Marked, type Tokens } from "marked";
import { memo, useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { backend } from "@/lib/backend";
import { cn } from "@/lib/utils";
import { Icon } from "./core";
import { detectDir } from "./editor/dir";
import { DISPLAY_MATH_BLOCK_RE, DISPLAY_MATH_SINGLE_RE, INLINE_MATH_RE, renderLatex } from "./editor/math";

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
    return `<div class="yex-math-block my-2 rounded-xl bg-surface-2/60 px-4 py-3 text-center" dir="ltr">${renderLatex(String(token.latex ?? ""), true)}</div>`;
  },
};

const inlineMathExt = {
  name: "yexInlineMath",
  level: "inline" as const,
  start(src: string) {
    const m = /\$(?!\$)(?!\s)/.exec(src);
    return m ? m.index : -1;
  },
  tokenizer(src: string) {
    const m = INLINE_MATH_RE.exec(src);
    if (!m) return undefined;
    if (/^\d+(?:[.,]\d+)?\s+[a-z]+\s*$/i.test(m[1])) return undefined;
    return { type: "yexInlineMath", raw: m[0], latex: m[1].trim() };
  },
  renderer(token: Tokens.Generic) {
    return `<span class="yex-inline-math" dir="ltr">${renderLatex(String(token.latex ?? ""), false)}</span>`;
  },
};

const md = new Marked({
  gfm: true,
  breaks: true,
  extensions: [displayMathExt, inlineMathExt, subExt, supExt, highlightExt],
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

const stripTags = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/&[a-z#0-9]+;/gi, " ");

function applyAutoDir(html: string): string {
  return html.replace(/<(ul|ol|li|blockquote|p|h[1-6]|td|th)>([\s\S]*?)(?=<\/\1>)/gi, (_m, tag: string, inner: string) => {
    const dir = detectDir(stripTags(inner));
    return `<${tag} dir="${dir ?? "auto"}">${inner}`;
  });
}

export function renderMarkdown(src: string) {
  const raw = md.parse(src) as string;
  let out = raw.replace(/<(ul|ol|li|blockquote|p|h[1-6]|td|th)>/gi, (_m, tag: string) => `<${tag.toLowerCase()}>`);
  // Two passes ensure nested lists/paragraphs/quotes all receive accurate explicit dir attrs.
  out = applyAutoDir(out);
  out = applyAutoDir(out);
  return out;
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

  if (!src) return null;
  return createPortal(
    <div
      onClick={onClose}
      className="anim-fade fixed inset-0 z-[70] flex items-center justify-center bg-black/75 p-6 backdrop-blur-sm"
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
        src={src}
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

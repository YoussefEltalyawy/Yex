import { Cancel01Icon } from "@hugeicons/core-free-icons";
import { Marked, type Tokens } from "marked";
import { memo, useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { backend } from "@/lib/backend";
import { cn } from "@/lib/utils";
import { Icon } from "./core";

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
const safeHref = (h: string) => (/^(https?:|mailto:|#)/i.test(h) ? h : "#");

const md = new Marked({
  gfm: true,
  breaks: true,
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

export function renderMarkdown(src: string) {
  return (md.parse(src) as string).replace(/<(p|li|h[1-6]|blockquote|td|th)>/g, '<$1 dir="auto">');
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
        <Icon icon={Cancel01Icon} size={18} />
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

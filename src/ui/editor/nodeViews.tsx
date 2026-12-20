import { CaretRightIcon, FlaskIcon, TrashIcon } from "@phosphor-icons/react";
import { NodeViewContent, NodeViewWrapper, type ReactNodeViewProps } from "@tiptap/react";
import { useEffect, useRef, useState } from "react";
import { cn } from "@/lib/utils";
import { Icon } from "@/ui/core";
import { detectDir, TINT_KEYS, type TintKey } from "./dir";
import { renderLatex } from "./math";

export function CalloutNodeView({ node, updateAttributes, selected }: ReactNodeViewProps) {
  const tint = (TINT_KEYS.includes(node.attrs.tint as TintKey) ? node.attrs.tint : "sky") as TintKey;
  const explicitDir = node.attrs.dir === "ltr" || node.attrs.dir === "rtl" ? node.attrs.dir : null;
  const dir = explicitDir ?? detectDir(node.textContent) ?? undefined;

  return (
    <NodeViewWrapper
      className={cn("yex-callout group/callout relative my-2.5", `tint-${tint}`, selected && "ring-2 ring-accent/50")}
      data-callout={tint}
      dir={dir}
    >
      <div
        contentEditable={false}
        className="yex-callout-dots pointer-events-none absolute -top-3.5 end-3 z-20 flex items-center gap-2 rounded-full bg-[rgb(var(--surface-rgb))] px-2.5 py-1.5 opacity-0 shadow-pop transition-opacity duration-150 after:absolute after:inset-x-0 after:top-full after:h-2 group-hover/callout:pointer-events-auto group-hover/callout:opacity-100 group-focus-within/callout:pointer-events-auto group-focus-within/callout:opacity-100"
      >
        {TINT_KEYS.map((k) => (
          <button
            key={k}
            type="button"
            title={`Color: ${k}`}
            onMouseDown={(e) => {
              e.preventDefault();
              e.stopPropagation();
            }}
            onClick={(e) => {
              e.stopPropagation();
              updateAttributes({ tint: k });
            }}
            className={cn(
              "size-3.5 rounded-full transition-transform duration-150 hover:scale-125",
              `tint-${k} tint-solid`,
              tint === k && "ring-[1.5px] ring-fg/45 ring-offset-2 ring-offset-[rgb(var(--surface-rgb))]",
            )}
          />
        ))}
      </div>
      <NodeViewContent className="yex-callout-body min-w-0" />
    </NodeViewWrapper>
  );
}

export function ToggleNodeView({ node, updateAttributes, editor, getPos, selected }: ReactNodeViewProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const summary = (node.attrs.summary as string) ?? "";
  const open = node.attrs.open !== false;
  const explicitDir = node.attrs.dir === "ltr" || node.attrs.dir === "rtl" ? node.attrs.dir : null;
  const dir = explicitDir ?? detectDir(summary) ?? detectDir(node.textContent) ?? "ltr";

  const focusBody = () => {
    const pos = typeof getPos === "function" ? getPos() : undefined;
    if (pos == null) return;
    const target = Math.min(pos + 2, editor.state.doc.content.size);
    editor.chain().focus(target).run();
  };

  return (
    <NodeViewWrapper
      className={cn("yex-toggle my-1.5", selected && "rounded-lg ring-2 ring-accent/40")}
      data-toggle=""
      data-open={open ? "true" : "false"}
      dir={dir}
    >
      <div className="yex-toggle-header flex items-center gap-1.5" contentEditable={false}>
        <button
          type="button"
          aria-label={open ? "Collapse toggle" : "Expand toggle"}
          onMouseDown={(e) => {
            e.preventDefault();
            e.stopPropagation();
          }}
          onClick={(e) => {
            e.stopPropagation();
            updateAttributes({ open: !open });
          }}
          className="grid size-6 shrink-0 place-items-center rounded-md text-fg-3 transition-colors hover:bg-hover hover:text-fg"
        >
          <Icon
            icon={CaretRightIcon}
            size={13}
            weight="bold"
            className={cn(
              "transition-transform duration-150",
              dir === "rtl" ? (open ? "rotate-90" : "rotate-180") : open && "rotate-90",
            )}
          />
        </button>
        <input
          ref={inputRef}
          type="text"
          dir="auto"
          value={summary}
          placeholder="Toggle heading…"
          onMouseDown={(e: React.MouseEvent) => e.stopPropagation()}
          onChange={(e) => updateAttributes({ summary: e.target.value })}
          onKeyDown={(e) => {
            e.stopPropagation();
            if (e.key === "Enter") {
              e.preventDefault();
              if (!open) updateAttributes({ open: true });
              requestAnimationFrame(focusBody);
            } else if (e.key === "ArrowDown" && open) {
              e.preventDefault();
              focusBody();
            }
          }}
          className="yex-toggle-input min-w-0 flex-1 bg-transparent font-semibold text-fg outline-none placeholder:font-normal placeholder:text-fg-4"
        />
      </div>
      <NodeViewContent className={cn("yex-toggle-body", !open && "hidden")} />
    </NodeViewWrapper>
  );
}

const MATH_CHIPS: Array<{ label: string; snippet: string }> = [
  { label: "a/b", snippet: "\\frac{a}{b}" },
  { label: "√x", snippet: "\\sqrt{x}" },
  { label: "x²", snippet: "^{2}" },
  { label: "xₙ", snippet: "_{n}" },
  { label: "∫", snippet: "\\int_{a}^{b} " },
  { label: "∑", snippet: "\\sum_{i=1}^{n} " },
  { label: "→", snippet: "\\ce{->}" },
  { label: "⇌", snippet: "\\ce{<=>}" },
  { label: "→Δ", snippet: "\\ce{->[\\Delta]}" },
];

export function InlineMathNodeView({ node, updateAttributes, deleteNode, selected }: ReactNodeViewProps) {
  const latex = (node.attrs.latex as string) ?? "";
  const [editing, setEditing] = useState(() => !latex.trim());
  const [draft, setDraft] = useState(latex);
  const popRef = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    if (!editing) setDraft(latex);
  }, [latex, editing]);

  const commit = () => {
    const trimmed = draft.trim();
    if (!trimmed) {
      deleteNode();
      return;
    }
    updateAttributes({ latex: trimmed });
    setEditing(false);
  };

  useEffect(() => {
    if (!editing) return;
    const onDown = (e: MouseEvent) => {
      if (!popRef.current?.contains(e.target as Node)) commit();
    };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editing, draft]);

  const html = renderLatex(latex || "\\text{…}", false);
  const previewHtml = renderLatex(draft || "\\text{Preview}", false);

  return (
    <NodeViewWrapper
      as="span"
      className="yex-inline-math-wrap relative inline-block align-baseline"
      contentEditable={false}
    >
      <span
        dir="ltr"
        role="button"
        tabIndex={0}
        onMouseDown={(e: React.MouseEvent) => e.stopPropagation()}
        onClick={(e) => {
          e.stopPropagation();
          setDraft(latex);
          setEditing(true);
        }}
        className={cn(
          "yex-inline-math cursor-pointer rounded px-1 py-0.5 transition-colors hover:bg-hover",
          selected && "ring-2 ring-accent/50",
          !latex.trim() && "text-fg-4",
        )}
        dangerouslySetInnerHTML={{ __html: html }}
      />
      {editing && (
        <span
          ref={popRef}
          dir="ltr"
          onMouseDown={(e: React.MouseEvent) => e.stopPropagation()}
          className="anim-pop absolute start-0 top-full z-50 mt-1.5 block w-72 rounded-xl bg-[rgb(var(--surface-rgb))] p-2.5 text-start shadow-pop"
        >
          <div
            className="mb-2 flex min-h-[28px] items-center justify-center overflow-x-auto rounded-lg bg-surface-2 px-2 py-1 text-fg"
            dangerouslySetInnerHTML={{ __html: previewHtml }}
          />
          <input
            type="text"
            autoFocus
            dir="ltr"
            value={draft}
            placeholder="E = mc^2  or  \ce{H2SO4}"
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              e.stopPropagation();
              if (e.key === "Enter") {
                e.preventDefault();
                commit();
              } else if (e.key === "Escape") {
                e.preventDefault();
                if (!latex.trim()) deleteNode();
                else setEditing(false);
              }
            }}
            className="w-full rounded-lg bg-surface-2 px-2.5 py-1.5 font-mono text-[12px] text-fg outline-none ring-1 ring-stroke focus:ring-accent"
          />
          <div className="mt-2 flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setDraft((d) => (d.includes("\\ce{") ? d : `\\ce{${d}}`))}
              className="flex h-6 items-center gap-1 rounded-md bg-surface-2 px-2 text-[11px] font-medium text-fg-2 hover:bg-hover hover:text-fg"
            >
              <Icon icon={FlaskIcon} size={11} />
              Chem \ce&#123;&#125;
            </button>
            <div className="flex-1" />
            <button
              type="button"
              onClick={commit}
              className="h-6 rounded-md bg-accent px-2.5 text-[11px] font-medium text-accent-fg hover:opacity-90"
            >
              Done
            </button>
          </div>
        </span>
      )}
    </NodeViewWrapper>
  );
}

export function MathBlockNodeView({ node, updateAttributes, deleteNode, selected }: ReactNodeViewProps) {
  const latex = (node.attrs.latex as string) ?? "";
  const [editing, setEditing] = useState(() => !latex.trim() || latex.trim() === "\\ce{}");
  const [draft, setDraft] = useState(latex);
  const taRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    if (!editing) setDraft(latex);
  }, [latex, editing]);

  const commit = () => {
    updateAttributes({ latex: draft.trim() });
    setEditing(false);
  };

  const insertSnippet = (snippet: string) => {
    const el = taRef.current;
    if (!el) {
      setDraft((d) => d + snippet);
      return;
    }
    const start = el.selectionStart ?? draft.length;
    const end = el.selectionEnd ?? draft.length;
    const next = draft.slice(0, start) + snippet + draft.slice(end);
    setDraft(next);
    requestAnimationFrame(() => {
      el.focus();
      const caret = start + snippet.length;
      el.setSelectionRange(caret, caret);
    });
  };

  const rendered = renderLatex(editing ? draft : latex, true);

  return (
    <NodeViewWrapper
      className={cn(
        "yex-math-block group/math relative my-3 rounded-xl transition-all",
        selected && "ring-2 ring-accent/50",
        editing ? "bg-surface p-3 shadow-card" : "cursor-pointer bg-surface-2/60 px-4 py-3.5 hover:bg-surface-2",
      )}
      data-math-block=""
      dir="ltr"
      contentEditable={false}
      onMouseDown={(e: React.MouseEvent) => e.stopPropagation()}
      onClick={() => {
        if (!editing) {
          setDraft(latex);
          setEditing(true);
        }
      }}
    >
      {rendered ? (
        <div className="overflow-x-auto text-center text-fg" dangerouslySetInnerHTML={{ __html: rendered }} />
      ) : (
        <div className="py-1 text-center text-[13px] text-fg-4">Click to write a math or chemistry equation…</div>
      )}

      {editing && (
        <div className="mt-3 space-y-2 border-t border-stroke/70 pt-2.5" onClick={(e) => e.stopPropagation()}>
          <textarea
            ref={taRef}
            autoFocus
            dir="ltr"
            rows={2}
            value={draft}
            placeholder={"e.g. \\int_0^\\pi \\sin(x)\\,dx = 2  or  \\ce{2Fe + 3Cl2 ->[\\Delta] 2FeCl3}"}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              e.stopPropagation();
              if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
                e.preventDefault();
                commit();
              } else if (e.key === "Escape") {
                e.preventDefault();
                setDraft(latex);
                setEditing(false);
              }
            }}
            className="w-full resize-y rounded-lg bg-surface-2 px-3 py-2 font-mono text-[12.5px] leading-relaxed text-fg outline-none ring-1 ring-stroke focus:ring-accent"
          />
          <div className="flex flex-wrap items-center gap-1">
            {MATH_CHIPS.map((c) => (
              <button
                key={c.label}
                type="button"
                onClick={() => insertSnippet(c.snippet)}
                className="rounded-md bg-surface-2 px-2 py-1 font-mono text-[11px] text-fg-2 transition-colors hover:bg-hover hover:text-fg"
              >
                {c.label}
              </button>
            ))}
            <div className="flex-1" />
            <button
              type="button"
              title="Delete equation"
              onClick={() => deleteNode()}
              className="grid size-7 place-items-center rounded-md text-fg-3 hover:bg-danger-soft hover:text-danger"
            >
              <Icon icon={TrashIcon} size={13} />
            </button>
            <button
              type="button"
              onClick={commit}
              className="h-7 rounded-md bg-accent px-3 text-[12px] font-medium text-accent-fg hover:opacity-90"
            >
              Done
            </button>
          </div>
        </div>
      )}
    </NodeViewWrapper>
  );
}

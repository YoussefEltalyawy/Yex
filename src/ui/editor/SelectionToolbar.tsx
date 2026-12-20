import {
  CaretDownIcon,
  CaretRightIcon,
  CheckSquareIcon,
  CodeIcon,
  HighlighterIcon,
  LinkBreakIcon,
  LinkIcon,
  ListBulletsIcon,
  ListNumbersIcon,
  NoteIcon,
  PaletteIcon,
  QuotesIcon,
  TextBIcon,
  TextHOneIcon,
  TextHThreeIcon,
  TextHTwoIcon,
  TextItalicIcon,
  TextStrikethroughIcon,
  TextSubscriptIcon,
  TextSuperscriptIcon,
  TextTIcon,
  TextUnderlineIcon,
  XIcon,
  type Icon as PhIcon,
} from "@phosphor-icons/react";
import type { Editor } from "@tiptap/core";
import { NodeSelection } from "@tiptap/pm/state";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { cn, pageZoom } from "@/lib/utils";
import { Icon } from "@/ui/core";
import { HIGHLIGHT_COLORS, isHexColor, TEXT_COLORS, type TextColorKey } from "./extensions";

type SubPanel = null | "block" | "highlight" | "color" | "link";

const BLOCK_STYLES: Array<{ id: string; label: string; icon: PhIcon; isActive: (e: Editor) => boolean; run: (e: Editor) => void }> = [
  { id: "p", label: "Body", icon: TextTIcon, isActive: (e) => e.isActive("paragraph") && !e.isActive("blockquote") && !e.isActive("callout"), run: (e) => e.chain().focus().setParagraph().run() },
  { id: "h1", label: "Title", icon: TextHOneIcon, isActive: (e) => e.isActive("heading", { level: 1 }), run: (e) => e.chain().focus().toggleHeading({ level: 1 }).run() },
  { id: "h2", label: "Subtitle", icon: TextHTwoIcon, isActive: (e) => e.isActive("heading", { level: 2 }), run: (e) => e.chain().focus().toggleHeading({ level: 2 }).run() },
  { id: "h3", label: "Heading", icon: TextHThreeIcon, isActive: (e) => e.isActive("heading", { level: 3 }), run: (e) => e.chain().focus().toggleHeading({ level: 3 }).run() },
  { id: "ul", label: "Bullet list", icon: ListBulletsIcon, isActive: (e) => e.isActive("bulletList"), run: (e) => e.chain().focus().toggleBulletList().run() },
  { id: "ol", label: "Numbered list", icon: ListNumbersIcon, isActive: (e) => e.isActive("orderedList"), run: (e) => e.chain().focus().toggleOrderedList().run() },
  { id: "task", label: "Checklist", icon: CheckSquareIcon, isActive: (e) => e.isActive("taskList"), run: (e) => e.chain().focus().toggleTaskList().run() },
  { id: "quote", label: "Focus quote", icon: QuotesIcon, isActive: (e) => e.isActive("blockquote"), run: (e) => e.chain().focus().toggleBlockquote().run() },
  { id: "callout", label: "Callout block", icon: NoteIcon, isActive: (e) => e.isActive("callout"), run: (e) => e.chain().focus().toggleCallout("sky").run() },
  { id: "toggle", label: "Toggle", icon: CaretRightIcon, isActive: (e) => e.isActive("toggle"), run: (e) => e.chain().focus().toggleWrapToggle().run() },
];

const TEXT_COLOR_SWATCH: Record<TextColorKey, string> = {
  default: "bg-fg",
  muted: "bg-fg-3",
  sky: "bg-[var(--sky)]",
  mint: "bg-[var(--mint)]",
  butter: "bg-[var(--butter)]",
  peach: "bg-[var(--peach)]",
  lilac: "bg-[var(--lilac)]",
  rose: "bg-[var(--rose)]",
  teal: "bg-[var(--teal)]",
};

function currentBlockLabel(e: Editor): string {
  const match = BLOCK_STYLES.find((b) => b.isActive(e));
  return match?.label ?? "Text";
}

export function SelectionToolbar({ editor }: { editor: Editor | null }) {
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null);
  const [sub, setSub] = useState<SubPanel>(null);
  const [linkUrl, setLinkUrl] = useState("");
  const [, setTick] = useState(0);
  const barRef = useRef<HTMLDivElement>(null);
  const interacting = useRef(false);

  useEffect(() => {
    if (!editor) return;
    const update = () => {
      if (editor.isDestroyed) return;
      const { state } = editor;
      const { selection } = state;
      if (
        selection.empty ||
        selection instanceof NodeSelection ||
        editor.isActive("codeBlock") ||
        (!editor.isFocused && !interacting.current)
      ) {
        setPos(null);
        setSub(null);
        return;
      }
      try {
        const start = editor.view.coordsAtPos(selection.from);
        const end = editor.view.coordsAtPos(selection.to);
        const midX = (start.left + end.left) / 2;
        const topY = Math.min(start.top, end.top);
        const z = pageZoom();
        const barW = 390 * z;
        const left = Math.max(barW / 2 + 12, Math.min(midX, window.innerWidth - barW / 2 - 12));
        const top = topY > 64 * z ? topY - 46 * z : Math.max(start.bottom, end.bottom) + 10 * z;
        setPos({ left: left / z, top: top / z });
        setTick((t) => t + 1);
      } catch {
        setPos(null);
      }
    };

    const onBlur = () => {
      window.setTimeout(() => {
        if (!interacting.current && !editor.isDestroyed && !editor.isFocused) {
          setPos(null);
          setSub(null);
        }
      }, 150);
    };

    editor.on("selectionUpdate", update);
    editor.on("transaction", update);
    editor.on("blur", onBlur);
    return () => {
      editor.off("selectionUpdate", update);
      editor.off("transaction", update);
      editor.off("blur", onBlur);
    };
  }, [editor]);

  if (!editor || !pos) return null;

  const btn = (active: boolean, title: string, icon: PhIcon, onClick: () => void) => (
    <button
      type="button"
      title={title}
      onMouseDown={(e) => e.preventDefault()}
      onClick={onClick}
      className={cn(
        "grid size-7 place-items-center rounded-md transition-colors",
        active ? "bg-accent-soft text-accent" : "text-fg-2 hover:bg-hover hover:text-fg",
      )}
    >
      <Icon icon={icon} size={14} weight={active ? "bold" : "regular"} />
    </button>
  );

  const openLink = () => {
    if (sub === "link") {
      setSub(null);
      return;
    }
    const existing = (editor.getAttributes("link").href as string | undefined) ?? "";
    setLinkUrl(existing);
    setSub("link");
  };

  const applyLink = () => {
    const trimmed = linkUrl.trim();
    interacting.current = false;
    setSub(null);
    if (!trimmed) {
      editor.chain().focus().unsetLink().run();
      return;
    }
    const href = /^(https?:|mailto:|#)/i.test(trimmed) ? trimmed : `https://${trimmed}`;
    editor.chain().focus().extendMarkRange("link").setLink({ href }).run();
  };

  const activeHighlight = editor.isActive("highlight");
  const activeHighlightTint = editor.getAttributes("highlight").tint as string | undefined;
  const activeColor = (editor.getAttributes("textColor").color as string | undefined) ?? "default";
  const customTextHex = isHexColor(activeColor) ? activeColor : "#3b82f6";
  const customHighlightHex = isHexColor(activeHighlightTint) ? activeHighlightTint : "#f59e0b";

  return createPortal(
    <div
      ref={barRef}
      style={{ left: pos.left, top: pos.top, transform: "translateX(-50%)" }}
      onMouseDown={(e) => {
        const t = e.target as HTMLElement;
        if (t.tagName !== "INPUT" && !t.closest("[data-color-wheel]")) e.preventDefault();
        interacting.current = true;
      }}
      onMouseUp={() => {
        if (sub !== "link" && sub !== "color" && sub !== "highlight") interacting.current = false;
      }}
      className="anim-pop fixed z-[85] flex flex-col items-center"
    >
      <div className="flex items-center gap-0.5 rounded-xl bg-[rgb(var(--surface-rgb))] p-1 shadow-pop">
        <button
          type="button"
          onClick={() => setSub((s) => (s === "block" ? null : "block"))}
          className="flex h-7 items-center gap-1 rounded-md px-2 text-[12px] font-medium text-fg-2 transition-colors hover:bg-hover hover:text-fg"
        >
          <span>{currentBlockLabel(editor)}</span>
          <Icon icon={CaretDownIcon} size={11} />
        </button>
        <span className="mx-1 h-4 w-px bg-stroke" />
        {btn(editor.isActive("bold"), "Bold (Ctrl+B)", TextBIcon, () => editor.chain().focus().toggleBold().run())}
        {btn(editor.isActive("italic"), "Italic (Ctrl+I)", TextItalicIcon, () => editor.chain().focus().toggleItalic().run())}
        {btn(editor.isActive("underline"), "Underline (Ctrl+U)", TextUnderlineIcon, () => editor.chain().focus().toggleUnderline().run())}
        {btn(editor.isActive("strike"), "Strikethrough", TextStrikethroughIcon, () => editor.chain().focus().toggleStrike().run())}
        {btn(editor.isActive("code"), "Inline code", CodeIcon, () => editor.chain().focus().toggleCode().run())}
        {btn(editor.isActive("subscript"), "Subscript (Ctrl+,)", TextSubscriptIcon, () => editor.chain().focus().toggleSubscript().run())}
        {btn(editor.isActive("superscript"), "Superscript (Ctrl+.)", TextSuperscriptIcon, () => editor.chain().focus().toggleSuperscript().run())}
        <span className="mx-1 h-4 w-px bg-stroke" />
        {btn(activeHighlight || sub === "highlight", "Highlight", HighlighterIcon, () => setSub((s) => (s === "highlight" ? null : "highlight")))}
        {btn(activeColor !== "default" || sub === "color", "Text color", PaletteIcon, () => setSub((s) => (s === "color" ? null : "color")))}
        {btn(editor.isActive("link") || sub === "link", "Link", LinkIcon, openLink)}
      </div>

      {sub === "block" && (
        <div className="anim-pop mt-1.5 w-44 rounded-xl bg-[rgb(var(--surface-rgb))] p-1 shadow-pop">
          {BLOCK_STYLES.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                item.run(editor);
                setSub(null);
              }}
              className={cn(
                "flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-[12.5px] transition-colors",
                item.isActive(editor) ? "bg-accent-soft font-medium text-accent" : "text-fg-2 hover:bg-hover hover:text-fg",
              )}
            >
              <Icon icon={item.icon} size={13} />
              <span>{item.label}</span>
            </button>
          ))}
        </div>
      )}

      {sub === "highlight" && (
        <div className="anim-pop mt-1.5 flex items-center gap-1.5 rounded-xl bg-[rgb(var(--surface-rgb))] px-2.5 py-2 shadow-pop">
          {HIGHLIGHT_COLORS.map((tint) => (
            <button
              key={tint}
              type="button"
              title={`Highlight: ${tint}`}
              onClick={() => {
                interacting.current = false;
                editor.chain().focus().toggleHighlight(tint).run();
                setSub(null);
              }}
              className={cn(
                "size-5 rounded-full transition-transform hover:scale-110",
                `tint-${tint} tint-solid`,
                editor.isActive("highlight", { tint }) && "ring-2 ring-fg/50 ring-offset-2 ring-offset-surface",
              )}
            />
          ))}
          <label
            data-color-wheel=""
            title="Custom highlight color"
            className={cn(
              "relative size-5 cursor-pointer overflow-hidden rounded-full transition-transform hover:scale-110",
              isHexColor(activeHighlightTint) && "ring-2 ring-fg/50 ring-offset-2 ring-offset-surface",
            )}
            style={{
              background: "conic-gradient(#ef4444, #f59e0b, #eab308, #22c55e, #06b6d4, #3b82f6, #a855f7, #ec4899, #ef4444)",
            }}
          >
            <input
              type="color"
              aria-label="Custom highlight color"
              value={customHighlightHex}
              onChange={(ev) => editor.chain().setHighlight(ev.target.value).run()}
              onBlur={() => {
                interacting.current = false;
              }}
              className="absolute inset-0 size-full cursor-pointer opacity-0"
            />
          </label>
          <button
            type="button"
            title="Clear highlight"
            onClick={() => {
              interacting.current = false;
              editor.chain().focus().unsetHighlight().run();
              setSub(null);
            }}
            className="grid size-5 place-items-center rounded-full border border-stroke-strong text-fg-3 hover:bg-hover hover:text-fg"
          >
            <Icon icon={XIcon} size={11} />
          </button>
        </div>
      )}

      {sub === "color" && (
        <div className="anim-pop mt-1.5 flex items-center gap-1.5 rounded-xl bg-[rgb(var(--surface-rgb))] px-2.5 py-2 shadow-pop">
          {TEXT_COLORS.map((color) => (
            <button
              key={color}
              type="button"
              title={`Text color: ${color}`}
              onClick={() => {
                interacting.current = false;
                editor.chain().focus().setTextColor(color).run();
                setSub(null);
              }}
              className={cn(
                "size-5 rounded-full transition-transform hover:scale-110",
                TEXT_COLOR_SWATCH[color],
                activeColor === color && "ring-2 ring-fg/50 ring-offset-2 ring-offset-surface",
              )}
            />
          ))}
          <label
            data-color-wheel=""
            title="Custom text color"
            className={cn(
              "relative size-5 cursor-pointer overflow-hidden rounded-full transition-transform hover:scale-110",
              isHexColor(activeColor) && "ring-2 ring-fg/50 ring-offset-2 ring-offset-surface",
            )}
            style={{
              background: "conic-gradient(#ef4444, #f59e0b, #eab308, #22c55e, #06b6d4, #3b82f6, #a855f7, #ec4899, #ef4444)",
            }}
          >
            <input
              type="color"
              aria-label="Custom text color"
              value={customTextHex}
              onChange={(ev) => editor.chain().setTextColor(ev.target.value).run()}
              onBlur={() => {
                interacting.current = false;
              }}
              className="absolute inset-0 size-full cursor-pointer opacity-0"
            />
          </label>
        </div>
      )}

      {sub === "link" && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            applyLink();
          }}
          className="anim-pop mt-1.5 flex items-center gap-1.5 rounded-xl bg-[rgb(var(--surface-rgb))] p-1.5 shadow-pop"
        >
          <input
            type="text"
            autoFocus
            value={linkUrl}
            onChange={(e) => setLinkUrl(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Escape") {
                e.preventDefault();
                interacting.current = false;
                setSub(null);
                editor.commands.focus();
              }
            }}
            placeholder="https://…"
            className="h-7 w-52 rounded-md bg-surface-2 px-2 text-[12.5px] text-fg outline-none ring-1 ring-stroke focus:ring-accent"
          />
          <button
            type="submit"
            className="h-7 rounded-md bg-accent px-2.5 text-[12px] font-medium text-accent-fg hover:opacity-90"
          >
            Apply
          </button>
          {editor.isActive("link") && (
            <button
              type="button"
              title="Remove link"
              onClick={() => {
                interacting.current = false;
                editor.chain().focus().unsetLink().run();
                setSub(null);
              }}
              className="grid size-7 place-items-center rounded-md text-fg-3 hover:bg-danger-soft hover:text-danger"
            >
              <Icon icon={LinkBreakIcon} size={13} />
            </button>
          )}
        </form>
      )}
    </div>,
    document.body,
  );
}

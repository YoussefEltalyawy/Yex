import {
  CaretRightIcon,
  CheckSquareIcon,
  CodeIcon,
  FlaskIcon,
  FunctionIcon,
  HighlighterIcon,
  ImageIcon,
  ListBulletsIcon,
  ListNumbersIcon,
  MinusIcon,
  NoteIcon,
  QuotesIcon,
  TableIcon,
  TextBIcon,
  TextHOneIcon,
  TextIndentIcon,
  TextItalicIcon,
  TextOutdentIcon,
  TextStrikethroughIcon,
  TextSubscriptIcon,
  TextSuperscriptIcon,
  TextTIcon,
  TextUnderlineIcon,
  type Icon as PhIcon,
} from "@phosphor-icons/react";
import type { Editor } from "@tiptap/core";
import { useEffect, useState } from "react";
import { cn } from "@/lib/utils";
import { Icon } from "@/ui/core";
import { Segmented } from "@/ui/overlay";
import { HIGHLIGHT_COLORS, isHexColor, TEXT_COLORS, TINT_KEYS, type TextColorKey, type TintKey } from "./extensions";

type TabId = "format" | "insert" | "outline";

interface OutlineItem {
  id: string;
  label: string;
  level: number;
  pos: number;
  kind: "heading" | "toggle";
}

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

function computeOutline(editor: Editor): OutlineItem[] {
  const items: OutlineItem[] = [];
  editor.state.doc.descendants((node, pos) => {
    if (node.type.name === "heading") {
      const text = node.textContent.trim();
      if (text) {
        items.push({
          id: `h-${pos}`,
          label: text,
          level: (node.attrs.level as number) || 1,
          pos,
          kind: "heading",
        });
      }
      return false;
    }
    if (node.type.name === "toggle") {
      const text = ((node.attrs.summary as string) ?? "").trim();
      if (text) {
        items.push({
          id: `t-${pos}`,
          label: text,
          level: 2,
          pos,
          kind: "toggle",
        });
      }
      return true;
    }
    return true;
  });
  return items;
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="space-y-2">
      <div className="text-[10.5px] font-semibold uppercase tracking-[0.07em] text-fg-4">{title}</div>
      {children}
    </div>
  );
}

export function InspectorPanel({
  editor,
  onInsertImage,
}: {
  editor: Editor | null;
  onInsertImage?: () => void;
}) {
  const [tab, setTab] = useState<TabId>("format");
  const [, setRev] = useState(0);

  useEffect(() => {
    if (!editor) return;
    let raf = 0;
    const bump = () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => setRev((n) => n + 1));
    };
    editor.on("selectionUpdate", bump);
    editor.on("transaction", bump);
    return () => {
      cancelAnimationFrame(raf);
      editor.off("selectionUpdate", bump);
      editor.off("transaction", bump);
    };
  }, [editor]);

  const outline = editor && !editor.isDestroyed ? computeOutline(editor) : [];
  const docText = editor && !editor.isDestroyed ? editor.state.doc.textContent : "";
  const words = docText.trim() ? docText.trim().split(/\s+/).length : 0;
  const chars = docText.length;
  const readMin = Math.max(1, Math.ceil(words / 220));

  const isActive = (name: string, attrs?: Record<string, unknown>) =>
    Boolean(editor && !editor.isDestroyed && editor.isActive(name, attrs));

  const activeCalloutTint = (editor && !editor.isDestroyed ? (editor.getAttributes("callout").tint as TintKey | undefined) : undefined) ?? "sky";
  const activeColor = (editor && !editor.isDestroyed ? (editor.getAttributes("textColor").color as string | undefined) : undefined) ?? "default";
  const activeHighlightTint = editor && !editor.isDestroyed ? (editor.getAttributes("highlight").tint as string | undefined) : undefined;
  const customTextHex = isHexColor(activeColor) ? activeColor : "#3b82f6";
  const customHighlightHex = isHexColor(activeHighlightTint) ? activeHighlightTint : "#f59e0b";

  const activeDir = (() => {
    if (!editor || editor.isDestroyed) return null;
    const { $from } = editor.state.selection;
    return ($from.parent.attrs?.dir as "ltr" | "rtl" | null) ?? null;
  })();

  const run = (fn: (e: Editor) => void) => {
    if (!editor || editor.isDestroyed) return;
    fn(editor);
  };

  const scrollToPos = (pos: number) => {
    if (!editor || editor.isDestroyed) return;
    const dom = editor.view.nodeDOM(pos) as HTMLElement | null;
    dom?.scrollIntoView({ behavior: "smooth", block: "center" });
    editor.chain().focus(Math.min(pos + 1, editor.state.doc.content.size)).run();
  };

  const textButtons: Array<{ label: string; className?: string; active: boolean; onClick: () => void }> = [
    { label: "Title", className: "text-[14px] font-bold", active: isActive("heading", { level: 1 }), onClick: () => run((e) => e.chain().focus().toggleHeading({ level: 1 }).run()) },
    { label: "Subtitle", className: "text-[13px] font-semibold", active: isActive("heading", { level: 2 }), onClick: () => run((e) => e.chain().focus().toggleHeading({ level: 2 }).run()) },
    { label: "Heading", className: "text-[12.5px] font-semibold", active: isActive("heading", { level: 3 }), onClick: () => run((e) => e.chain().focus().toggleHeading({ level: 3 }).run()) },
    { label: "Body", className: "text-[12.5px]", active: isActive("paragraph") && !isActive("blockquote") && !isActive("callout"), onClick: () => run((e) => e.chain().focus().setParagraph().run()) },
    { label: "Focus", className: "text-[12.5px] font-medium", active: isActive("blockquote"), onClick: () => run((e) => e.chain().focus().toggleBlockquote().run()) },
    { label: "Block", className: "text-[12.5px] font-medium", active: isActive("callout"), onClick: () => run((e) => e.chain().focus().toggleCallout("sky").run()) },
  ];

  const insertItems: Array<{ label: string; icon: PhIcon; onClick: () => void }> = [
    { label: "Text", icon: TextTIcon, onClick: () => run((e) => e.chain().focus().setParagraph().run()) },
    { label: "Title", icon: TextHOneIcon, onClick: () => run((e) => e.chain().focus().setHeading({ level: 1 }).run()) },
    { label: "Callout block", icon: NoteIcon, onClick: () => run((e) => e.chain().focus().setCallout("sky").run()) },
    { label: "Focus quote", icon: QuotesIcon, onClick: () => run((e) => e.chain().focus().toggleBlockquote().run()) },
    { label: "Toggle", icon: CaretRightIcon, onClick: () => run((e) => e.chain().focus().insertToggle("").run()) },
    { label: "Checklist", icon: CheckSquareIcon, onClick: () => run((e) => e.chain().focus().toggleTaskList().run()) },
    { label: "Bullet list", icon: ListBulletsIcon, onClick: () => run((e) => e.chain().focus().toggleBulletList().run()) },
    { label: "Numbered list", icon: ListNumbersIcon, onClick: () => run((e) => e.chain().focus().toggleOrderedList().run()) },
    { label: "Image", icon: ImageIcon, onClick: () => onInsertImage?.() },
    { label: "Math equation", icon: FunctionIcon, onClick: () => run((e) => e.chain().focus().insertMathBlock("").run()) },
    { label: "Chemistry equation", icon: FlaskIcon, onClick: () => run((e) => e.chain().focus().insertChemistryBlock("").run()) },
    { label: "Code block", icon: CodeIcon, onClick: () => run((e) => e.chain().focus().toggleCodeBlock().run()) },
    { label: "Table", icon: TableIcon, onClick: () => run((e) => e.chain().focus().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run()) },
    { label: "Divider", icon: MinusIcon, onClick: () => run((e) => e.chain().focus().setHorizontalRule().run()) },
  ];

  const iconBtn = (active: boolean, title: string, icon: PhIcon, onClick: () => void) => (
    <button
      type="button"
      title={title}
      onMouseDown={(e) => e.preventDefault()}
      onClick={onClick}
      className={cn(
        "grid h-8 flex-1 place-items-center rounded-lg transition-all",
        active
          ? "bg-accent-soft text-accent shadow-raised"
          : "bg-surface text-fg-2 shadow-card hover:bg-hover hover:text-fg",
      )}
    >
      <Icon icon={icon} size={15} weight={active ? "bold" : "regular"} />
    </button>
  );

  return (
    <aside
      onMouseDown={(e) => {
        const t = e.target as HTMLElement;
        if (t.tagName === "INPUT" || t.closest("[data-color-wheel]")) return;
        e.preventDefault();
      }}
      className="flex h-full w-[256px] shrink-0 flex-col bg-surface/55 shadow-[-1px_0_0_rgb(var(--fg-rgb)/0.07)] backdrop-blur-sm"
    >
      <div className="px-3.5 pb-2 pt-3">
        <Segmented
          size="sm"
          value={tab}
          onChange={setTab}
          className="flex w-full [&>button]:flex-1"
          options={[
            { value: "format", label: "Format" },
            { value: "insert", label: "Insert" },
            { value: "outline", label: "Outline" },
          ]}
        />
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto px-3.5 py-4">
        {tab === "format" && (
          <div className="space-y-5">
            <Section title="Text">
              <div className="grid grid-cols-3 gap-1.5">
                {textButtons.map((b) => (
                  <button
                    key={b.label}
                    type="button"
                    onClick={b.onClick}
                    className={cn(
                      "h-9 rounded-lg px-1.5 transition-all",
                      b.className,
                      b.active
                        ? "bg-accent-soft text-accent shadow-raised"
                        : "bg-surface text-fg-2 shadow-card hover:bg-hover hover:text-fg",
                    )}
                  >
                    {b.label}
                  </button>
                ))}
              </div>
            </Section>

            <Section title="Style">
              <div className="grid grid-cols-4 gap-1.5">
                {iconBtn(isActive("bold"), "Bold (Ctrl+B)", TextBIcon, () => run((e) => e.chain().focus().toggleBold().run()))}
                {iconBtn(isActive("italic"), "Italic (Ctrl+I)", TextItalicIcon, () => run((e) => e.chain().focus().toggleItalic().run()))}
                {iconBtn(isActive("underline"), "Underline (Ctrl+U)", TextUnderlineIcon, () => run((e) => e.chain().focus().toggleUnderline().run()))}
                {iconBtn(isActive("strike"), "Strike", TextStrikethroughIcon, () => run((e) => e.chain().focus().toggleStrike().run()))}
                {iconBtn(isActive("code"), "Inline code", CodeIcon, () => run((e) => e.chain().focus().toggleCode().run()))}
                {iconBtn(isActive("highlight"), "Highlight", HighlighterIcon, () => run((e) => e.chain().focus().toggleHighlight("butter").run()))}
                {iconBtn(isActive("subscript"), "Subscript (Ctrl+,)", TextSubscriptIcon, () => run((e) => e.chain().focus().toggleSubscript().run()))}
                {iconBtn(isActive("superscript"), "Superscript (Ctrl+.)", TextSuperscriptIcon, () => run((e) => e.chain().focus().toggleSuperscript().run()))}
              </div>
            </Section>

            <Section title="Lists">
              <div className="flex gap-1">
                {iconBtn(isActive("taskList"), "Checklist", CheckSquareIcon, () => run((e) => e.chain().focus().toggleTaskList().run()))}
                {iconBtn(isActive("toggle"), "Toggle", CaretRightIcon, () => run((e) => e.chain().focus().insertToggle("").run()))}
                {iconBtn(isActive("bulletList"), "Bullet list", ListBulletsIcon, () => run((e) => e.chain().focus().toggleBulletList().run()))}
                {iconBtn(isActive("orderedList"), "Numbered list", ListNumbersIcon, () => run((e) => e.chain().focus().toggleOrderedList().run()))}
              </div>
            </Section>

            <Section title="Indent & Direction">
              <div className="flex gap-1.5">
                <div className="flex gap-1">
                  <button
                    type="button"
                    title="Outdent"
                    onClick={() => run((e) => e.chain().focus().liftListItem("listItem").run() || e.chain().focus().liftListItem("taskItem").run())}
                    className="grid size-8 place-items-center rounded-lg bg-surface text-fg-2 shadow-card hover:bg-hover hover:text-fg"
                  >
                    <Icon icon={TextOutdentIcon} size={15} />
                  </button>
                  <button
                    type="button"
                    title="Indent"
                    onClick={() => run((e) => e.chain().focus().sinkListItem("listItem").run() || e.chain().focus().sinkListItem("taskItem").run())}
                    className="grid size-8 place-items-center rounded-lg bg-surface text-fg-2 shadow-card hover:bg-hover hover:text-fg"
                  >
                    <Icon icon={TextIndentIcon} size={15} />
                  </button>
                </div>
                <div className="flex flex-1 gap-0.5 rounded-[10px] bg-surface p-[3px] shadow-raised">
                  {([
                    { v: null, label: "Auto" },
                    { v: "ltr", label: "LTR" },
                    { v: "rtl", label: "RTL" },
                  ] as const).map((d) => (
                    <button
                      key={d.label}
                      type="button"
                      onClick={() => run((e) => e.chain().focus().setBlockDir(d.v).run())}
                      className={cn(
                        "flex-1 rounded-[7px] text-[11px] font-medium transition-colors",
                        activeDir === d.v ? "bg-selected text-fg" : "text-fg-3 hover:text-fg-2",
                      )}
                    >
                      {d.label}
                    </button>
                  ))}
                </div>
              </div>
            </Section>

            <Section title="Decorations">
              <div className="grid grid-cols-2 gap-1.5">
                <button
                  type="button"
                  onClick={() => run((e) => e.chain().focus().toggleBlockquote().run())}
                  className={cn(
                    "flex h-9 items-center justify-center gap-1.5 rounded-lg text-[12.5px] font-medium transition-all",
                    isActive("blockquote")
                      ? "bg-accent-soft text-accent shadow-raised"
                      : "bg-surface text-fg-2 shadow-card hover:bg-hover hover:text-fg",
                  )}
                >
                  <Icon icon={QuotesIcon} size={14} />
                  Focus
                </button>
                <button
                  type="button"
                  onClick={() => run((e) => e.chain().focus().toggleCallout("sky").run())}
                  className={cn(
                    "flex h-9 items-center justify-center gap-1.5 rounded-lg text-[12.5px] font-medium transition-all",
                    isActive("callout")
                      ? "bg-accent-soft text-accent shadow-raised"
                      : "bg-surface text-fg-2 shadow-card hover:bg-hover hover:text-fg",
                  )}
                >
                  <Icon icon={NoteIcon} size={14} />
                  Block
                </button>
              </div>
              {isActive("callout") && (
                <div className="flex flex-wrap items-center gap-1.5 pt-1">
                  {TINT_KEYS.map((k) => (
                    <button
                      key={k}
                      type="button"
                      title={`Card color: ${k}`}
                      onClick={() => run((e) => e.chain().focus().setCalloutTint(k).run())}
                      className={cn(
                        "size-5 rounded-full transition-transform hover:scale-110",
                        `tint-${k} tint-solid`,
                        activeCalloutTint === k && "ring-2 ring-fg/50 ring-offset-2 ring-offset-surface",
                      )}
                    />
                  ))}
                </div>
              )}
            </Section>

            <Section title="Text color">
              <div className="flex flex-wrap items-center gap-2">
                {TEXT_COLORS.map((color) => (
                  <button
                    key={color}
                    type="button"
                    title={color}
                    onClick={() => run((e) => e.chain().focus().setTextColor(color).run())}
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
                    onChange={(ev) => run((e) => e.chain().setTextColor(ev.target.value).run())}
                    className="absolute inset-0 size-full cursor-pointer opacity-0"
                  />
                </label>
              </div>
            </Section>

            <Section title="Highlight">
              <div className="flex flex-wrap items-center gap-2">
                {HIGHLIGHT_COLORS.map((tint) => (
                  <button
                    key={tint}
                    type="button"
                    title={`Highlight: ${tint}`}
                    onClick={() => run((e) => e.chain().focus().toggleHighlight(tint).run())}
                    className={cn(
                      "size-5 rounded-full transition-transform hover:scale-110",
                      `tint-${tint} tint-solid`,
                      isActive("highlight", { tint }) && "ring-2 ring-fg/50 ring-offset-2 ring-offset-surface",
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
                    onChange={(ev) => run((e) => e.chain().setHighlight(ev.target.value).run())}
                    className="absolute inset-0 size-full cursor-pointer opacity-0"
                  />
                </label>
                <button
                  type="button"
                  onClick={() => run((e) => e.chain().focus().unsetHighlight().run())}
                  className="ml-auto text-[11px] font-medium text-fg-3 hover:text-fg"
                >
                  Clear
                </button>
              </div>
            </Section>
          </div>
        )}

        {tab === "insert" && (
          <div className="space-y-1.5">
            {insertItems.map((item) => (
              <button
                key={item.label}
                type="button"
                onClick={item.onClick}
                className="lift flex w-full items-center gap-2.5 rounded-xl bg-surface px-2.5 py-2 text-left text-[13px] font-medium text-fg-2 shadow-card hover:text-fg"
              >
                <span className="grid size-7 shrink-0 place-items-center rounded-lg bg-surface-2 text-fg-2">
                  <Icon icon={item.icon} size={14} />
                </span>
                <span>{item.label}</span>
              </button>
            ))}
          </div>
        )}

        {tab === "outline" && (
          <div className="space-y-1">
            {outline.length === 0 ? (
              <p className="py-6 text-center text-[12px] leading-relaxed text-fg-4">
                Use titles, headings, or toggles to build a live outline.
              </p>
            ) : (
              outline.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  dir="auto"
                  onClick={() => scrollToPos(item.pos)}
                  style={{ paddingInlineStart: item.kind === "toggle" ? 10 : (item.level - 1) * 12 + 8 }}
                  className={cn(
                    "flex w-full items-center gap-1.5 rounded-lg py-1.5 pr-2 text-start text-[12.5px] transition-colors hover:bg-hover hover:text-fg",
                    item.level === 1 && item.kind === "heading" ? "font-semibold text-fg" : "text-fg-2",
                  )}
                >
                  {item.kind === "toggle" && <Icon icon={CaretRightIcon} size={11} className="shrink-0 text-fg-4" />}
                  <span className="truncate">{item.label}</span>
                </button>
              ))
            )}
          </div>
        )}
      </div>

      {tab === "outline" && (
        <div className="flex items-center justify-between border-t border-stroke/80 px-3.5 py-2.5 text-[11px] text-fg-4 tabular">
          <span>{words} words</span>
          <span>{chars} chars</span>
          <span>{words ? `${readMin} min` : "0 min"}</span>
        </div>
      )}
    </aside>
  );
}

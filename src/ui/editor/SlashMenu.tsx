import {
  CheckSquareIcon,
  CodeIcon,
  FlaskIcon,
  FunctionIcon,
  ImageIcon,
  ListBulletsIcon,
  ListNumbersIcon,
  MathOperationsIcon,
  MinusIcon,
  NoteIcon,
  QuotesIcon,
  TableIcon,
  TextHOneIcon,
  TextHThreeIcon,
  TextHTwoIcon,
  TextTIcon,
  CaretRightIcon,
  type Icon as PhIcon,
} from "@phosphor-icons/react";
import type { Editor } from "@tiptap/core";
import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { cn, pageZoom } from "@/lib/utils";
import { Icon } from "@/ui/core";

export interface SlashItem {
  id: string;
  group: "Text" | "Lists" | "Blocks";
  label: string;
  hint: string;
  keywords: string;
  icon: PhIcon;
  run: (editor: Editor, onInsertImage?: () => void) => void;
}

export const SLASH_ITEMS: SlashItem[] = [
  {
    id: "text",
    group: "Text",
    label: "Body text",
    hint: "Plain paragraph",
    keywords: "text paragraph body p",
    icon: TextTIcon,
    run: (e) => e.chain().focus().setParagraph().run(),
  },
  {
    id: "h1",
    group: "Text",
    label: "Title",
    hint: "Large heading",
    keywords: "h1 title heading 1 large",
    icon: TextHOneIcon,
    run: (e) => e.chain().focus().setHeading({ level: 1 }).run(),
  },
  {
    id: "h2",
    group: "Text",
    label: "Subtitle",
    hint: "Section heading",
    keywords: "h2 subtitle heading 2 medium",
    icon: TextHTwoIcon,
    run: (e) => e.chain().focus().setHeading({ level: 2 }).run(),
  },
  {
    id: "h3",
    group: "Text",
    label: "Heading",
    hint: "Small heading",
    keywords: "h3 heading 3 small subheading",
    icon: TextHThreeIcon,
    run: (e) => e.chain().focus().setHeading({ level: 3 }).run(),
  },
  {
    id: "bullet",
    group: "Lists",
    label: "Bullet list",
    hint: "Unordered list",
    keywords: "ul bullet list dots",
    icon: ListBulletsIcon,
    run: (e) => e.chain().focus().toggleBulletList().run(),
  },
  {
    id: "ordered",
    group: "Lists",
    label: "Numbered list",
    hint: "Ordered list",
    keywords: "ol numbered ordered list 123",
    icon: ListNumbersIcon,
    run: (e) => e.chain().focus().toggleOrderedList().run(),
  },
  {
    id: "task",
    group: "Lists",
    label: "Checklist",
    hint: "Task items",
    keywords: "todo task check checklist checkbox",
    icon: CheckSquareIcon,
    run: (e) => e.chain().focus().toggleTaskList().run(),
  },
  {
    id: "toggle",
    group: "Lists",
    label: "Toggle",
    hint: "Collapsible section",
    keywords: "toggle collapse details accordion dropdown",
    icon: CaretRightIcon,
    run: (e) => e.chain().focus().insertToggle("").run(),
  },
  {
    id: "callout",
    group: "Blocks",
    label: "Callout block",
    hint: "Tinted Craft card",
    keywords: "callout card block note info tip box highlight",
    icon: NoteIcon,
    run: (e) => e.chain().focus().setCallout("sky").run(),
  },
  {
    id: "quote",
    group: "Blocks",
    label: "Focus quote",
    hint: "Accent bar note",
    keywords: "quote blockquote focus bar",
    icon: QuotesIcon,
    run: (e) => e.chain().focus().toggleBlockquote().run(),
  },
  {
    id: "math",
    group: "Blocks",
    label: "Math equation",
    hint: "TeX / LaTeX formula",
    keywords: "math equation latex tex formula integral fraction",
    icon: FunctionIcon,
    run: (e) => e.chain().focus().insertMathBlock("").run(),
  },
  {
    id: "chem",
    group: "Blocks",
    label: "Chemistry equation",
    hint: "Reaction with \\ce{...}",
    keywords: "chem chemistry reaction equation formula mhchem",
    icon: FlaskIcon,
    run: (e) => e.chain().focus().insertChemistryBlock("").run(),
  },
  {
    id: "inline-math",
    group: "Blocks",
    label: "Inline math",
    hint: "Inline $…$ formula",
    keywords: "inline math latex $",
    icon: MathOperationsIcon,
    run: (e) => e.chain().focus().insertInlineMath("").run(),
  },
  {
    id: "code",
    group: "Blocks",
    label: "Code block",
    hint: "Monospace snippet",
    keywords: "code snippet pre mono",
    icon: CodeIcon,
    run: (e) => e.chain().focus().toggleCodeBlock().run(),
  },
  {
    id: "table",
    group: "Blocks",
    label: "Table",
    hint: "3 × 3 table",
    keywords: "table grid rows columns",
    icon: TableIcon,
    run: (e) => e.chain().focus().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run(),
  },
  {
    id: "divider",
    group: "Blocks",
    label: "Divider",
    hint: "Horizontal line",
    keywords: "divider line hr separator rule",
    icon: MinusIcon,
    run: (e) => e.chain().focus().setHorizontalRule().run(),
  },
  {
    id: "image",
    group: "Blocks",
    label: "Image",
    hint: "Insert from file",
    keywords: "image photo picture upload file",
    icon: ImageIcon,
    run: (_e, onInsertImage) => onInsertImage?.(),
  },
];

interface SlashState {
  from: number;
  to: number;
  query: string;
  rect: { left: number; top: number; bottom: number };
}

function findSlashMatch(editor: Editor): { from: number; to: number; query: string } | null {
  const { state } = editor;
  const { selection } = state;
  if (!selection.empty) return null;
  const { $from } = selection;
  if ($from.parent.type.name === "codeBlock" || !$from.parent.isTextblock) return null;
  const textBefore = $from.parent.textBetween(0, $from.parentOffset, "\ufffc", "\ufffc");
  const m = /(?:^|\s)(\/([^\s/]{0,24}))$/.exec(textBefore);
  if (!m) return null;
  const slashPart = m[1];
  const query = m[2];
  const from = $from.pos - slashPart.length;
  return { from, to: $from.pos, query };
}

export function SlashMenu({ editor, onInsertImage }: { editor: Editor | null; onInsertImage?: () => void }) {
  const [slash, setSlash] = useState<SlashState | null>(null);
  const [active, setActive] = useState(0);
  const dismissedFrom = useRef<number | null>(null);
  const listRef = useRef<HTMLDivElement>(null);

  const filtered = useMemo(() => {
    const q = (slash?.query ?? "").trim().toLowerCase();
    if (!q) return SLASH_ITEMS;
    return SLASH_ITEMS.filter(
      (item) => item.label.toLowerCase().includes(q) || item.keywords.includes(q) || item.group.toLowerCase().includes(q),
    );
  }, [slash?.query]);

  const stateRef = useRef({ slash, filtered, active, onInsertImage });
  stateRef.current = { slash, filtered, active, onInsertImage };

  const execute = (item: SlashItem) => {
    const cur = stateRef.current.slash;
    if (!editor || !cur) return;
    dismissedFrom.current = null;
    setSlash(null);
    editor.chain().focus().deleteRange({ from: cur.from, to: cur.to }).run();
    item.run(editor, stateRef.current.onInsertImage);
  };

  useEffect(() => {
    if (!editor) return;
    const sync = () => {
      if (editor.isDestroyed || !editor.isFocused) {
        setSlash(null);
        return;
      }
      const match = findSlashMatch(editor);
      if (!match) {
        dismissedFrom.current = null;
        setSlash(null);
        return;
      }
      if (dismissedFrom.current === match.from) {
        setSlash(null);
        return;
      }
      try {
        const coords = editor.view.coordsAtPos(match.from);
        setSlash({
          ...match,
          rect: { left: coords.left, top: coords.top, bottom: coords.bottom },
        });
      } catch {
        setSlash(null);
      }
    };

    const onBlur = () => {
      window.setTimeout(() => {
        if (!editor.isDestroyed && !editor.isFocused) setSlash(null);
      }, 120);
    };

    let dom: HTMLElement | null = null;
    const onKeyDown = (e: KeyboardEvent) => {
      const { slash: s, filtered: items, active: idx } = stateRef.current;
      if (!s) return;
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        dismissedFrom.current = s.from;
        setSlash(null);
      } else if (e.key === "ArrowDown") {
        e.preventDefault();
        e.stopPropagation();
        setActive((n) => (items.length ? (n + 1) % items.length : 0));
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        e.stopPropagation();
        setActive((n) => (items.length ? (n - 1 + items.length) % items.length : 0));
      } else if ((e.key === "Enter" || e.key === "Tab") && items.length > 0) {
        e.preventDefault();
        e.stopPropagation();
        execute(items[Math.min(idx, items.length - 1)]);
      }
    };

    editor.on("selectionUpdate", sync);
    editor.on("transaction", sync);
    editor.on("blur", onBlur);
    // The view may not be mounted yet (accessing editor.view then throws and would crash the page).
    const attach = () => {
      if (dom || editor.isDestroyed) return;
      try {
        dom = editor.view.dom;
      } catch {
        return;
      }
      dom.addEventListener("keydown", onKeyDown, true);
    };
    attach();
    editor.on("mount", attach);
    return () => {
      editor.off("selectionUpdate", sync);
      editor.off("transaction", sync);
      editor.off("blur", onBlur);
      editor.off("mount", attach);
      dom?.removeEventListener("keydown", onKeyDown, true);
    };
  }, [editor]);

  useEffect(() => setActive(0), [slash?.query]);

  useEffect(() => {
    const el = listRef.current?.querySelector<HTMLElement>(`[data-idx="${active}"]`);
    el?.scrollIntoView({ block: "nearest" });
  }, [active]);

  if (!slash || filtered.length === 0) return null;

  const z = pageZoom();
  const menuW = 248 * z;
  const estH = Math.min(340, filtered.length * 40 + 48) * z;
  const flipUp = slash.rect.bottom + estH + 16 > window.innerHeight && slash.rect.top > estH;
  const left = Math.max(12, Math.min(slash.rect.left, window.innerWidth - menuW - 12)) / z;
  const top = (flipUp ? Math.max(12, slash.rect.top - estH - 6) : slash.rect.bottom + 6) / z;

  const groups: Array<{ name: string; items: Array<{ item: SlashItem; idx: number }> }> = [];
  filtered.forEach((item, idx) => {
    let g = groups.find((x) => x.name === item.group);
    if (!g) {
      g = { name: item.group, items: [] };
      groups.push(g);
    }
    g.items.push({ item, idx });
  });

  return createPortal(
    <div
      ref={listRef}
      style={{ left, top, width: menuW, maxHeight: 340 }}
      onMouseDown={(e) => e.preventDefault()}
      className="anim-pop fixed z-[80] overflow-y-auto rounded-xl bg-[rgb(var(--surface-rgb))] p-1.5 shadow-pop"
    >
      {groups.map((g, gi) => (
        <div key={g.name} className={cn(gi > 0 && "mt-1 border-t border-stroke/60 pt-1")}>
          <div className="px-2 py-1 text-[10.5px] font-semibold uppercase tracking-[0.06em] text-fg-4">{g.name}</div>
          {g.items.map(({ item, idx }) => (
            <button
              key={item.id}
              type="button"
              data-idx={idx}
              onMouseEnter={() => setActive(idx)}
              onClick={() => execute(item)}
              className={cn(
                "flex w-full items-center gap-2.5 rounded-lg px-2 py-1.5 text-left transition-colors",
                idx === active ? "bg-selected text-fg" : "text-fg-2 hover:bg-hover",
              )}
            >
              <span className="grid size-7 shrink-0 place-items-center rounded-md bg-surface-2 text-fg-2 ring-1 ring-stroke/70">
                <Icon icon={item.icon} size={14} />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[13px] font-medium leading-tight text-fg">{item.label}</span>
                <span className="block truncate text-[11px] leading-tight text-fg-4">{item.hint}</span>
              </span>
            </button>
          ))}
        </div>
      ))}
    </div>,
    document.body,
  );
}

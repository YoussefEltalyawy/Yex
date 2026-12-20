import {
  ArrowDownIcon,
  ArrowUpIcon,
  CaretRightIcon,
  ColumnsPlusRightIcon,
  CopyIcon,
  DotsSixVerticalIcon,
  ListBulletsIcon,
  NoteIcon,
  PlusIcon,
  QuotesIcon,
  RowsPlusBottomIcon,
  TextHOneIcon,
  TextHThreeIcon,
  TextHTwoIcon,
  TextTIcon,
  TrashIcon,
  type Icon as PhIcon,
} from "@phosphor-icons/react";
import type { Editor } from "@tiptap/core";
import { TextSelection } from "@tiptap/pm/state";
import { useEffect, useRef, useState } from "react";
import { cn, pageZoom } from "@/lib/utils";
import { Icon } from "@/ui/core";
import { TINT_KEYS, type TintKey } from "./extensions";

interface HoveredBlock {
  pos: number;
  end: number;
  index: number;
  type: string;
  tint?: TintKey;
  top: number;
  left: number;
  right: number;
  dir: "ltr" | "rtl";
}

function getTopBlockInfo(editor: Editor, container: HTMLElement, target: HTMLElement): HoveredBlock | null {
  let pm: HTMLElement;
  try {
    pm = editor.view.dom;
  } catch {
    return null; // view not mounted yet
  }
  if (!pm.contains(target)) return null;
  let el: HTMLElement | null = target;
  while (el && el.parentElement !== pm) el = el.parentElement;
  if (!el || el.parentElement !== pm) return null;

  const children = Array.from(pm.children);
  const domIndex = children.indexOf(el);
  if (domIndex < 0) return null;

  let pos = 0;
  let foundIndex = -1;
  let node = null;
  for (let i = 0; i < editor.state.doc.childCount; i++) {
    const child = editor.state.doc.child(i);
    if (i === domIndex) {
      foundIndex = i;
      node = child;
      break;
    }
    pos += child.nodeSize;
  }
  if (!node || foundIndex < 0) return null;

  const z = pageZoom();
  const cRect = container.getBoundingClientRect();
  const bRect = el.getBoundingClientRect();
  const elDir = el.getAttribute("dir") === "rtl" || getComputedStyle(el).direction === "rtl" ? "rtl" : "ltr";

  return {
    pos,
    end: pos + node.nodeSize,
    index: foundIndex,
    type: node.type.name,
    tint: node.type.name === "callout" ? ((node.attrs.tint as TintKey) ?? "sky") : undefined,
    top: (bRect.top - cRect.top) / z,
    left: (bRect.left - cRect.left) / z,
    right: (bRect.right - cRect.left) / z,
    dir: elDir,
  };
}

export function BlockHandle({
  editor,
  containerRef,
}: {
  editor: Editor | null;
  containerRef: React.RefObject<HTMLDivElement | null>;
}) {
  const [block, setBlock] = useState<HoveredBlock | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [tableRect, setTableRect] = useState<{ top: number; left: number } | null>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const overControls = useRef(false);

  useEffect(() => {
    const container = containerRef.current;
    if (!editor || !container) return;

    const onMove = (e: MouseEvent) => {
      if (menuOpen || overControls.current) return;
      const target = e.target as HTMLElement | null;
      if (!target) return;
      const info = getTopBlockInfo(editor, container, target);
      if (info) setBlock(info);
    };

    const onLeave = () => {
      if (!menuOpen && !overControls.current) setBlock(null);
    };

    const updateTable = () => {
      if (editor.isDestroyed || !editor.isActive("table")) {
        setTableRect(null);
        return;
      }
      const { $from } = editor.state.selection;
      for (let d = $from.depth; d > 0; d--) {
        if ($from.node(d).type.name === "table") {
          const dom = editor.view.nodeDOM($from.before(d)) as HTMLElement | null;
          if (dom && container) {
            const cRect = container.getBoundingClientRect();
            const tRect = dom.getBoundingClientRect();
            const z = pageZoom();
            setTableRect({ top: Math.max(-34, (tRect.top - cRect.top) / z - 34), left: (tRect.left - cRect.left) / z });
          }
          return;
        }
      }
      setTableRect(null);
    };

    container.addEventListener("mousemove", onMove);
    container.addEventListener("mouseleave", onLeave);
    editor.on("selectionUpdate", updateTable);
    editor.on("transaction", updateTable);
    return () => {
      container.removeEventListener("mousemove", onMove);
      container.removeEventListener("mouseleave", onLeave);
      editor.off("selectionUpdate", updateTable);
      editor.off("transaction", updateTable);
    };
  }, [editor, containerRef, menuOpen]);

  useEffect(() => {
    if (!menuOpen) return;
    const onDown = (e: MouseEvent) => {
      if (!menuRef.current?.contains(e.target as Node)) setMenuOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setMenuOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [menuOpen]);

  if (!editor) return null;

  const insertBelowWithSlash = () => {
    if (!block) return;
    const { state, view } = editor;
    const tr = state.tr;
    const para = state.schema.nodes.paragraph.create(null, state.schema.text("/"));
    tr.insert(block.end, para);
    tr.setSelection(TextSelection.create(tr.doc, block.end + 2));
    view.dispatch(tr);
    view.focus();
    setBlock(null);
  };

  const selectBlock = (fn: () => void) => {
    if (!block) return;
    const pos = Math.min(block.pos + 1, editor.state.doc.content.size);
    editor.chain().focus(pos).run();
    fn();
    setMenuOpen(false);
  };

  const moveBlock = (dir: -1 | 1) => {
    if (!block) return;
    const { state, view } = editor;
    const doc = state.doc;
    const targetIdx = block.index + dir;
    if (targetIdx < 0 || targetIdx >= doc.childCount) return;

    const node = doc.child(block.index);
    const other = doc.child(targetIdx);
    const tr = state.tr;
    if (dir === -1) {
      const otherStart = block.pos - other.nodeSize;
      tr.replaceWith(otherStart, block.end, [node, other]);
      tr.setSelection(TextSelection.near(tr.doc.resolve(otherStart + 1)));
    } else {
      const otherEnd = block.end + other.nodeSize;
      tr.replaceWith(block.pos, otherEnd, [other, node]);
      tr.setSelection(TextSelection.near(tr.doc.resolve(block.pos + other.nodeSize + 1)));
    }
    view.dispatch(tr.scrollIntoView());
    view.focus();
    setMenuOpen(false);
    setBlock(null);
  };

  const duplicateBlock = () => {
    if (!block) return;
    const node = editor.state.doc.child(block.index);
    const tr = editor.state.tr.insert(block.end, node.copy(node.content));
    tr.setSelection(TextSelection.near(tr.doc.resolve(block.end + 1)));
    editor.view.dispatch(tr.scrollIntoView());
    editor.view.focus();
    setMenuOpen(false);
  };

  const deleteBlock = () => {
    if (!block) return;
    const tr = editor.state.tr.delete(block.pos, block.end);
    editor.view.dispatch(tr);
    editor.view.focus();
    setMenuOpen(false);
    setBlock(null);
  };

  const turnOptions: Array<{ label: string; icon: PhIcon; run: () => void }> = [
    { label: "Body text", icon: TextTIcon, run: () => editor.chain().focus().setParagraph().run() },
    { label: "Title", icon: TextHOneIcon, run: () => editor.chain().focus().setHeading({ level: 1 }).run() },
    { label: "Subtitle", icon: TextHTwoIcon, run: () => editor.chain().focus().setHeading({ level: 2 }).run() },
    { label: "Heading", icon: TextHThreeIcon, run: () => editor.chain().focus().setHeading({ level: 3 }).run() },
    { label: "Bullet list", icon: ListBulletsIcon, run: () => editor.chain().focus().toggleBulletList().run() },
    { label: "Focus quote", icon: QuotesIcon, run: () => editor.chain().focus().toggleBlockquote().run() },
    { label: "Callout block", icon: NoteIcon, run: () => editor.chain().focus().toggleCallout("sky").run() },
    { label: "Toggle", icon: CaretRightIcon, run: () => editor.chain().focus().toggleWrapToggle().run() },
  ];

  const handleStyle: React.CSSProperties = block
    ? block.dir === "rtl"
      ? { top: block.top + 2, left: block.right + 8 }
      : { top: block.top + 2, left: block.left - 50 }
    : {};

  return (
    <>
      {block && (
        <div
          style={handleStyle}
          onMouseEnter={() => (overControls.current = true)}
          onMouseLeave={() => (overControls.current = false)}
          className="absolute z-20 flex items-center gap-0.5 transition-opacity"
        >
          <button
            type="button"
            title="Add block below"
            onMouseDown={(e) => e.preventDefault()}
            onClick={insertBelowWithSlash}
            className="grid size-5 place-items-center rounded-md text-fg-4 transition-colors hover:bg-hover hover:text-fg"
          >
            <Icon icon={PlusIcon} size={13} weight="bold" />
          </button>
          <button
            type="button"
            title="Block options"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => setMenuOpen((o) => !o)}
            className={cn(
              "grid size-5 place-items-center rounded-md text-fg-4 transition-colors hover:bg-hover hover:text-fg",
              menuOpen && "bg-selected text-fg",
            )}
          >
            <Icon icon={DotsSixVerticalIcon} size={14} weight="bold" />
          </button>

          {menuOpen && (
            <div
              ref={menuRef}
              onMouseDown={(e) => e.preventDefault()}
              className={cn(
                "anim-pop absolute top-7 z-40 w-48 rounded-xl bg-[rgb(var(--surface-rgb))] p-1 shadow-pop",
                block.dir === "rtl" ? "right-0" : "left-0",
              )}
            >
              <div className="px-2 py-1 text-[10px] font-semibold uppercase tracking-[0.06em] text-fg-4">Turn into</div>
              {turnOptions.map((opt) => (
                <button
                  key={opt.label}
                  type="button"
                  onClick={() => selectBlock(opt.run)}
                  className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-[12.5px] text-fg-2 transition-colors hover:bg-hover hover:text-fg"
                >
                  <Icon icon={opt.icon} size={13} />
                  <span>{opt.label}</span>
                </button>
              ))}
              {block.type === "callout" && (
                <>
                  <div className="my-1 border-t border-stroke/60" />
                  <div className="px-2 py-1 text-[10px] font-semibold uppercase tracking-[0.06em] text-fg-4">Color</div>
                  <div className="flex items-center gap-1 px-2 pb-1.5 pt-0.5">
                    {TINT_KEYS.map((k) => (
                      <button
                        key={k}
                        type="button"
                        title={k}
                        onClick={() => selectBlock(() => editor.chain().focus().setCalloutTint(k).run())}
                        className={cn(
                          "size-3.5 rounded-full transition-transform hover:scale-125",
                          `tint-${k} tint-solid`,
                          block.tint === k && "ring-2 ring-fg/50 ring-offset-1 ring-offset-surface",
                        )}
                      />
                    ))}
                  </div>
                </>
              )}
              <div className="my-1 border-t border-stroke/60" />
              <button
                type="button"
                disabled={block.index === 0}
                onClick={() => moveBlock(-1)}
                className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-[12.5px] text-fg-2 hover:bg-hover hover:text-fg disabled:opacity-35"
              >
                <Icon icon={ArrowUpIcon} size={13} />
                <span>Move up</span>
              </button>
              <button
                type="button"
                disabled={block.index >= editor.state.doc.childCount - 1}
                onClick={() => moveBlock(1)}
                className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-[12.5px] text-fg-2 hover:bg-hover hover:text-fg disabled:opacity-35"
              >
                <Icon icon={ArrowDownIcon} size={13} />
                <span>Move down</span>
              </button>
              <button
                type="button"
                onClick={duplicateBlock}
                className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-[12.5px] text-fg-2 hover:bg-hover hover:text-fg"
              >
                <Icon icon={CopyIcon} size={13} />
                <span>Duplicate</span>
              </button>
              <button
                type="button"
                onClick={deleteBlock}
                className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-[12.5px] text-danger hover:bg-danger-soft"
              >
                <Icon icon={TrashIcon} size={13} />
                <span>Delete</span>
              </button>
            </div>
          )}
        </div>
      )}

      {tableRect && (
        <div
          style={{ top: tableRect.top, left: tableRect.left }}
          onMouseDown={(e) => e.preventDefault()}
          className="anim-fade absolute z-30 flex items-center gap-0.5 rounded-lg bg-[rgb(var(--surface-rgb))] px-1 py-0.5 shadow-raised"
        >
          <button
            type="button"
            title="Add row below"
            onClick={() => editor.chain().focus().addRowAfter().run()}
            className="flex h-6 items-center gap-1 rounded px-1.5 text-[11px] font-medium text-fg-2 hover:bg-hover hover:text-fg"
          >
            <Icon icon={RowsPlusBottomIcon} size={12} />
            Row
          </button>
          <button
            type="button"
            title="Add column right"
            onClick={() => editor.chain().focus().addColumnAfter().run()}
            className="flex h-6 items-center gap-1 rounded px-1.5 text-[11px] font-medium text-fg-2 hover:bg-hover hover:text-fg"
          >
            <Icon icon={ColumnsPlusRightIcon} size={12} />
            Col
          </button>
          <span className="mx-0.5 h-3.5 w-px bg-stroke" />
          <button
            type="button"
            title="Delete row"
            onClick={() => editor.chain().focus().deleteRow().run()}
            className="h-6 rounded px-1.5 text-[11px] text-fg-3 hover:bg-hover hover:text-fg"
          >
            −Row
          </button>
          <button
            type="button"
            title="Delete column"
            onClick={() => editor.chain().focus().deleteColumn().run()}
            className="h-6 rounded px-1.5 text-[11px] text-fg-3 hover:bg-hover hover:text-fg"
          >
            −Col
          </button>
          <button
            type="button"
            title="Delete table"
            onClick={() => editor.chain().focus().deleteTable().run()}
            className="grid size-6 place-items-center rounded text-fg-3 hover:bg-danger-soft hover:text-danger"
          >
            <Icon icon={TrashIcon} size={12} />
          </button>
        </div>
      )}
    </>
  );
}

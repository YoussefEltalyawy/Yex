import { MagnifyingGlassIcon, XIcon } from "@phosphor-icons/react";
import type { Editor } from "@tiptap/core";
import Image from "@tiptap/extension-image";
import Placeholder from "@tiptap/extension-placeholder";
import { TableKit } from "@tiptap/extension-table";
import TaskItem from "@tiptap/extension-task-item";
import TaskList from "@tiptap/extension-task-list";
import { Markdown } from "@tiptap/markdown";
import { EditorContent, mergeAttributes, NodeViewWrapper, type ReactNodeViewProps, ReactNodeViewRenderer, useEditor } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from "react";
import { backend } from "@/lib/backend";
import { play } from "@/lib/sound";
import { toast } from "@/lib/toast";
import { cn } from "@/lib/utils";
import { Icon } from "./core";
import { BlockHandle } from "./editor/BlockHandle";
import { AutoDir, YexCallout, YexHighlight, YexInlineMath, YexMathBlock, YexSubscript, YexSuperscript, YexTextColor, YexToggle } from "./editor/extensions";
import { SelectionToolbar } from "./editor/SelectionToolbar";
import { SlashMenu } from "./editor/SlashMenu";
import { ImageLightbox } from "./Markdown";

const IMG_EXT = /\.(png|jpe?g|webp|gif|bmp|svg)$/i;
const isImageFile = (f: File) => f.type.startsWith("image/") || IMG_EXT.test(f.name);

function extOf(file: File) {
  const fromMime = file.type.split("/")[1]?.replace("jpeg", "jpg").replace("svg+xml", "svg");
  if (fromMime) return fromMime;
  const m = file.name.match(/\.([a-z0-9]+)$/i);
  return m ? m[1].toLowerCase().replace("jpeg", "jpg") : "png";
}

async function storeImage(file: File) {
  return backend().saveAttachment(new Uint8Array(await file.arrayBuffer()), extOf(file));
}

async function storeDataUrl(dataUrl: string): Promise<string | null> {
  const m = dataUrl.match(/^data:image\/([a-z0-9+.-]+);base64,([a-z0-9+/=\s]+)$/i);
  if (!m) return null;
  const ext = m[1].toLowerCase().replace("jpeg", "jpg").replace("svg+xml", "svg");
  const bin = atob(m[2].replace(/\s+/g, ""));
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return backend().saveAttachment(bytes, ext);
}

function collectTransferImages(dt: DataTransfer | null | undefined): File[] {
  if (!dt) return [];
  const direct = Array.from(dt.files ?? []).filter(isImageFile);
  if (direct.length) return direct;
  const out: File[] = [];
  for (const item of Array.from(dt.items ?? [])) {
    if (item.kind === "file" && item.type.startsWith("image/")) {
      const f = item.getAsFile();
      if (f) out.push(f);
    }
  }
  return out;
}

function ImageNodeView({ node, selected, deleteNode }: ReactNodeViewProps) {
  const [zoom, setZoom] = useState(false);
  const raw = (node.attrs.src as string | null) ?? "";
  const url = raw ? backend().fileUrl(raw) : "";
  return (
    <NodeViewWrapper className="my-1.5 block select-none" data-drag-handle>
      <span className="group/img relative inline-block max-w-full">
        <img
          src={url}
          alt={(node.attrs.alt as string | null) ?? ""}
          draggable={false}
          onDoubleClick={() => url && setZoom(true)}
          className={cn(
            "block max-h-[340px] max-w-full rounded-lg bg-white object-contain shadow-card transition-shadow",
            selected && "ring-2 ring-accent",
          )}
        />
        <span className={cn(" absolute right-1.5 top-1.5 flex items-center gap-1 opacity-0 transition-opacity group-hover/img:opacity-100", selected && "opacity-100")}>
          <button
            type="button"
            title="Zoom image"
            onMouseDown={(e) => e.preventDefault()}
            onClick={(e) => {
              e.stopPropagation();
              if (url) setZoom(true);
            }}
            className="grid size-6 place-items-center rounded-md bg-black/65 text-white backdrop-blur-sm transition-colors hover:bg-black/85"
          >
            <Icon icon={MagnifyingGlassIcon} size={13} />
          </button>
          <button
            type="button"
            title="Remove image"
            onMouseDown={(e) => e.preventDefault()}
            onClick={(e) => {
              e.stopPropagation();
              deleteNode();
            }}
            className="grid size-6 place-items-center rounded-md bg-black/65 text-white backdrop-blur-sm transition-colors hover:bg-danger"
          >
            <Icon icon={XIcon} size={13} />
          </button>
        </span>
      </span>
      <ImageLightbox src={zoom ? url : null} onClose={() => setZoom(false)} />
    </NodeViewWrapper>
  );
}

/** Image node that stores the raw path (attachments/x.png) in Markdown but renders a resolvable URL. */
const YexImage = Image.extend({
  addAttributes() {
    return {
      ...this.parent?.(),
      src: {
        default: null,
        parseHTML: (el) => el.getAttribute("data-src") || el.getAttribute("src"),
      },
    };
  },
  renderHTML({ HTMLAttributes }) {
    const raw = HTMLAttributes.src as string | undefined;
    const src = raw ? backend().fileUrl(raw) : undefined;
    return ["img", mergeAttributes(this.options.HTMLAttributes, HTMLAttributes, { src, "data-src": raw })];
  },
  addNodeView() {
    return ReactNodeViewRenderer(ImageNodeView);
  },
}).configure({ allowBase64: true });

export interface RichEditorHandle {
  openImagePicker: () => void;
  insertImages: (files: FileList | File[]) => Promise<void>;
}

export interface RichEditorProps {
  value: string | null | undefined;
  onChange: (markdown: string) => void;
  placeholder?: string;
  compact?: boolean;
  /** Enable Craft-style block hover handles & table bar. */
  craft?: boolean;
  /** Expose the live TipTap Editor instance (e.g. for an inspector panel). */
  onEditorReady?: (editor: Editor | null) => void;
  autofocus?: boolean;
  className?: string;
  /** ms to debounce change events (notes autosave). 0 = every keystroke. */
  debounce?: number;
  onSubmit?: () => void;
}

export const RichEditor = forwardRef<RichEditorHandle, RichEditorProps>(function RichEditor(
  { value, onChange, placeholder = "Write something…", compact, craft, onEditorReady, autofocus, className, debounce = 400, onSubmit },
  ref,
) {
  const timer = useRef<number>(0);
  const fileInput = useRef<HTMLInputElement>(null);
  const wrapperRef = useRef<HTMLDivElement>(null);
  const [dragOver, setDragOver] = useState(false);
  const latest = useRef(value ?? "");
  const lastProp = useRef(value ?? "");
  // Until the user interacts, updates are only schema normalization: track them as the baseline, never save.
  const touched = useRef(false);
  // True while local keystrokes are waiting in the debounce timer before saving.
  const dirty = useRef(false);
  const pendingExternal = useRef<string | null>(null);
  const cb = useRef({ onChange, onSubmit, onEditorReady });
  cb.current = { onChange, onSubmit, onEditorReady };

  const flush = (md: string) => {
    clearTimeout(timer.current);
    dirty.current = false;
    if (!touched.current) return void (latest.current = md);
    if (md !== latest.current) {
      latest.current = md;
      cb.current.onChange(md);
    }
  };

  const applyExternal = (ed: NonNullable<typeof editor>, next: string) => {
    if (ed.isDestroyed) return;
    pendingExternal.current = null;
    if (next === latest.current) return;
    const wasFocused = ed.isFocused;
    const prevSel = ed.state.selection;
    ed.commands.setContent(next, { contentType: "markdown", emitUpdate: false });
    latest.current = ed.getMarkdown();
    lastProp.current = next;
    if (wasFocused) {
      try {
        const maxPos = ed.state.doc.content.size;
        const from = Math.min(Math.max(1, prevSel.from), Math.max(1, maxPos));
        const to = Math.min(Math.max(1, prevSel.to), Math.max(1, maxPos));
        ed.commands.setTextSelection({ from, to });
      } catch {
        // Ignore selection restoration failures on radically reshaped docs.
      }
    }
  };

  const insertSrcs = (srcs: string[], atPos?: number) => {
    if (!editor || editor.isDestroyed || !srcs.length) return;
    touched.current = true;
    const content = srcs.map((src) => ({ type: "image", attrs: { src } }));
    if (atPos != null) editor.chain().focus().insertContentAt(atPos, content).run();
    else editor.chain().focus().insertContent(content).run();
    play("pop");
  };

  const insertFiles = async (list: FileList | File[], atPos?: number) => {
    const files = Array.from(list).filter(isImageFile);
    if (!files.length) return;
    try {
      const srcs = await Promise.all(files.map(storeImage));
      insertSrcs(srcs, atPos);
    } catch (err) {
      toast(`Couldn't save image: ${err}`, { tone: "danger" });
    }
  };

  const editor = useEditor({
    extensions: [
      StarterKit.configure({ link: { openOnClick: false, autolink: true }, heading: { levels: [1, 2, 3] } }),
      Placeholder.configure({ placeholder }),
      TaskList,
      TaskItem.configure({ nested: true }),
      YexImage,
      TableKit.configure({ table: { resizable: false } }),
      YexHighlight,
      YexTextColor,
      YexSubscript,
      YexSuperscript,
      YexInlineMath,
      YexMathBlock,
      YexCallout,
      YexToggle,
      AutoDir,
      Markdown,
    ],
    content: value ?? "",
    contentType: "markdown",
    autofocus: autofocus ? "end" : false,
    immediatelyRender: true,
    shouldRerenderOnTransaction: false,
    editorProps: {
      attributes: { class: cn("prose-yex selectable", compact && "compact") },
      handleDOMEvents: { focus: () => void (touched.current = true), mousedown: () => void (touched.current = true) },
      handleKeyDown: (_view, e) => {
        touched.current = true;
        if (e.key === "Enter" && (e.ctrlKey || e.metaKey) && cb.current.onSubmit) {
          cb.current.onSubmit();
          return true;
        }
        return false;
      },
      handlePaste: (_view, e) => {
        touched.current = true;
        const files = collectTransferImages(e.clipboardData);
        if (files.length) {
          e.preventDefault();
          void insertFiles(files);
          return true;
        }
        const html = e.clipboardData?.getData("text/html") ?? "";
        const dataMatches = [...html.matchAll(/<img[^>]+src=["'](data:image\/[^"']+)["']/gi)].map((m) => m[1]);
        if (dataMatches.length) {
          e.preventDefault();
          void Promise.all(dataMatches.map(storeDataUrl))
            .then((srcs) => insertSrcs(srcs.filter((s): s is string => !!s)))
            .catch((err) => toast(`Couldn't paste image: ${err}`, { tone: "danger" }));
          return true;
        }
        return false;
      },
      handleDrop: (view, e) => {
        touched.current = true;
        setDragOver(false);
        const files = collectTransferImages(e.dataTransfer);
        if (!files.length) return false;
        e.preventDefault();
        const pos = view.posAtCoords({ left: e.clientX, top: e.clientY })?.pos;
        void insertFiles(files, pos);
        return true;
      },
    },
    onUpdate: ({ editor }) => {
      clearTimeout(timer.current);
      if (touched.current) dirty.current = true;
      const run = () => flush(editor.getMarkdown());
      if (debounce) timer.current = window.setTimeout(run, debounce);
      else run();
    },
    onBlur: ({ editor }) => {
      flush(editor.getMarkdown());
      if (pendingExternal.current !== null && pendingExternal.current !== latest.current) {
        applyExternal(editor, pendingExternal.current);
      }
    },
    // Baseline is the editor's normalized markdown so merely opening a doc never triggers a save.
    onCreate: ({ editor }) => void (latest.current = editor.getMarkdown()),
  });

  useImperativeHandle(ref, () => ({
    openImagePicker: () => fileInput.current?.click(),
    insertImages: (files) => insertFiles(files),
  }));

  useEffect(() => {
    cb.current.onEditorReady?.(editor ?? null);
    return () => cb.current.onEditorReady?.(null);
  }, [editor]);

  // Flush pending edits when unmounting (e.g. navigating away mid-typing).
  useEffect(() => () => {
    if (editor && !editor.isDestroyed) flush(editor.getMarkdown());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editor]);

  // Accept external updates (another window, an AI agent via MCP) immediately,
  // even while the editor keeps focus (e.g. cursor stays inside WebView2 while Alt-Tabbed).
  // Only defer during the brief debounce window while unsaved local keystrokes are pending.
  useEffect(() => {
    if (!editor) return;
    const next = value ?? "";
    if (next === lastProp.current) return;
    lastProp.current = next;
    if (next === latest.current) {
      pendingExternal.current = null;
      return;
    }
    if (dirty.current) {
      pendingExternal.current = next;
      return;
    }
    applyExternal(editor, next);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value, editor]);

  return (
    <div
      ref={wrapperRef}
      onDragEnter={(e) => {
        if (Array.from(e.dataTransfer?.types ?? []).includes("Files")) setDragOver(true);
      }}
      onDragOver={(e) => {
        if (Array.from(e.dataTransfer?.types ?? []).includes("Files")) e.preventDefault();
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node)) setDragOver(false);
      }}
      onDrop={(e) => {
        if (e.defaultPrevented) return;
        const files = collectTransferImages(e.dataTransfer);
        if (files.length) {
          e.preventDefault();
          setDragOver(false);
          void insertFiles(files);
        }
      }}
      className={cn("relative rounded-lg transition-colors", dragOver && "bg-accent-soft ring-2 ring-accent/50", className)}
      onClick={() => editor?.isEmpty && editor.commands.focus()}
    >
      {craft && <BlockHandle editor={editor} containerRef={wrapperRef} />}
      <EditorContent editor={editor} className="cursor-text" />
      {!compact && <SlashMenu editor={editor} onInsertImage={() => fileInput.current?.click()} />}
      {!compact && <SelectionToolbar editor={editor} />}
      <input
        ref={fileInput}
        type="file"
        accept="image/png,image/jpeg,image/webp,image/gif,image/bmp,image/svg+xml,image/*"
        multiple
        hidden
        onChange={(e) => {
          if (e.target.files?.length) void insertFiles(e.target.files);
          e.target.value = "";
        }}
      />
    </div>
  );
});

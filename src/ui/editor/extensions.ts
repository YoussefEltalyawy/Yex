import { Extension, Mark, mergeAttributes, Node } from "@tiptap/core";
import type { Node as PMNode } from "@tiptap/pm/model";
import { Plugin, PluginKey, TextSelection } from "@tiptap/pm/state";
import { Decoration, DecorationSet } from "@tiptap/pm/view";
import { ReactNodeViewRenderer } from "@tiptap/react";
import {
  detectDir,
  HIGHLIGHT_COLORS,
  type HighlightColorKey,
  isHexColor,
  TEXT_COLORS,
  type TextColorKey,
  TINT_KEYS,
  type TintKey,
} from "./dir";
import { DISPLAY_MATH_BLOCK_RE, DISPLAY_MATH_SINGLE_RE, INLINE_MATH_RE } from "./math";
import { CalloutNodeView, InlineMathNodeView, MathBlockNodeView, ToggleNodeView } from "./nodeViews";

export { detectDir, HIGHLIGHT_COLORS, isHexColor, TEXT_COLORS, TINT_KEYS };
export type { HighlightColorKey, TextColorKey, TintKey };

const CALLOUT_TAG_MAP: Record<string, TintKey> = {
  note: "sky",
  info: "sky",
  tip: "mint",
  success: "mint",
  warning: "butter",
  warn: "butter",
  important: "lilac",
  caution: "rose",
  danger: "rose",
  sky: "sky",
  mint: "mint",
  butter: "butter",
  peach: "peach",
  lilac: "lilac",
  rose: "rose",
  sand: "sand",
  teal: "teal",
};

function escapeHtmlAttr(s: string) {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

function unescapeHtmlEntities(s: string) {
  return s
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, "&");
}

function normalizeTint(raw: string | null | undefined): TintKey {
  if (!raw) return "sky";
  return CALLOUT_TAG_MAP[raw.toLowerCase()] ?? "sky";
}

function isListType(name: string) {
  return name === "bulletList" || name === "orderedList" || name === "taskList";
}

function firstNonListText(item: PMNode): string {
  for (let i = 0; i < item.childCount; i++) {
    const child = item.child(i);
    if (!isListType(child.type.name)) {
      const text = child.textContent;
      if (text.trim()) return text;
    }
  }
  return "";
}

function inferNodeDir(node: PMNode): "rtl" | "ltr" | null {
  const attrDir = node.attrs?.dir;
  if (attrDir === "rtl" || attrDir === "ltr") return attrDir;

  const type = node.type.name;
  if (isListType(type)) {
    for (let i = 0; i < node.childCount; i++) {
      const item = node.child(i);
      const d = item.attrs?.dir;
      if (d === "rtl" || d === "ltr") return d;
      const detected = detectDir(firstNonListText(item));
      if (detected) return detected;
    }
    return null;
  }
  if (type === "listItem" || type === "taskItem") {
    return detectDir(firstNonListText(node));
  }
  if (type === "toggle") {
    const fromSummary = detectDir(node.attrs?.summary as string);
    if (fromSummary) return fromSummary;
    return detectDir(node.textContent);
  }
  if (type === "table") {
    let found: "rtl" | "ltr" | null = null;
    node.descendants((desc) => {
      if (found) return false;
      if (desc.type.name === "tableHeader" || desc.type.name === "tableCell") {
        const d = detectDir(desc.textContent);
        if (d) {
          found = d;
          return false;
        }
      }
      return true;
    });
    return found;
  }
  if (type === "blockquote" || type === "callout") {
    for (let i = 0; i < node.childCount; i++) {
      const child = node.child(i);
      const d = inferNodeDir(child);
      if (d) return d;
    }
    return detectDir(node.textContent);
  }
  return detectDir(node.textContent);
}

const AUTO_DIR_TYPES = [
  "paragraph",
  "heading",
  "bulletList",
  "orderedList",
  "taskList",
  "listItem",
  "taskItem",
  "blockquote",
  "callout",
  "toggle",
];

const AUTO_DIR_SET = new Set([...AUTO_DIR_TYPES, "table"]);

declare module "@tiptap/core" {
  interface Commands<ReturnType> {
    autoDir: {
      setBlockDir: (dir: "ltr" | "rtl" | null) => ReturnType;
    };
    highlight: {
      setHighlight: (tint?: HighlightColorKey | TintKey | string) => ReturnType;
      toggleHighlight: (tint?: HighlightColorKey | TintKey | string) => ReturnType;
      unsetHighlight: () => ReturnType;
    };
    textColor: {
      setTextColor: (color: TextColorKey | string) => ReturnType;
      unsetTextColor: () => ReturnType;
    };
    callout: {
      setCallout: (tint?: TintKey) => ReturnType;
      toggleCallout: (tint?: TintKey) => ReturnType;
      setCalloutTint: (tint: TintKey) => ReturnType;
    };
    toggle: {
      insertToggle: (summary?: string) => ReturnType;
      toggleWrapToggle: () => ReturnType;
    };
    subscript: {
      setSubscript: () => ReturnType;
      toggleSubscript: () => ReturnType;
      unsetSubscript: () => ReturnType;
    };
    superscript: {
      setSuperscript: () => ReturnType;
      toggleSuperscript: () => ReturnType;
      unsetSuperscript: () => ReturnType;
    };
    inlineMath: {
      insertInlineMath: (latex?: string) => ReturnType;
    };
    mathBlock: {
      insertMathBlock: (latex?: string) => ReturnType;
      insertChemistryBlock: (formula?: string) => ReturnType;
    };
  }
}

/**
 * Computes explicit `dir="rtl"` / `dir="ltr"` node decorations from actual text content
 * so bullets, numbers, checklists, quotes, and tables align cleanly in RTL and mixed docs.
 * Avoids TipTap's `textDirection: "auto"`, which breaks `ul`/`li` direction resolution.
 */
export const AutoDir = Extension.create({
  name: "autoDir",
  addGlobalAttributes() {
    return [
      {
        types: AUTO_DIR_TYPES,
        attributes: {
          dir: {
            default: null,
            parseHTML: (el) => {
              const d = el.getAttribute("dir");
              return d === "ltr" || d === "rtl" ? d : null;
            },
            renderHTML: (attrs) => {
              if (attrs.dir === "ltr" || attrs.dir === "rtl") return { dir: attrs.dir };
              return {};
            },
          },
        },
      },
    ];
  },
  addCommands() {
    return {
      setBlockDir:
        (dir) =>
        ({ state, tr, dispatch }) => {
          const { from, to } = state.selection;
          let changed = false;
          state.doc.nodesBetween(from, to, (node, pos) => {
            if (AUTO_DIR_TYPES.includes(node.type.name) && node.isBlock) {
              // Skip container lists if inner leaf blocks are also matched, except when setting explicitly on listItem/list.
              if (node.isTextblock || node.type.name === "callout" || node.type.name === "toggle" || node.type.name === "blockquote") {
                if (dispatch) {
                  tr.setNodeMarkup(pos, undefined, { ...node.attrs, dir });
                }
                changed = true;
              }
            }
          });
          if (changed && dispatch) dispatch(tr);
          return changed;
        },
    };
  },
  addProseMirrorPlugins() {
    return [
      new Plugin({
        key: new PluginKey("yexAutoDir"),
        props: {
          decorations(state) {
            const decos: Decoration[] = [];
            state.doc.descendants((node, pos) => {
              if (!AUTO_DIR_SET.has(node.type.name)) return true;
              const explicit = node.attrs?.dir;
              let dir: "rtl" | "ltr" | "auto" | null =
                explicit === "ltr" || explicit === "rtl" ? explicit : inferNodeDir(node);
              if (!dir && (node.type.name === "paragraph" || node.type.name === "heading")) {
                dir = "auto";
              }
              if (dir) {
                decos.push(Decoration.node(pos, pos + node.nodeSize, { dir }));
              }
              return true;
            });
            return DecorationSet.create(state.doc, decos);
          },
        },
      }),
    ];
  },
});

export const YexHighlight = Mark.create({
  name: "highlight",
  addAttributes() {
    return {
      tint: {
        default: "butter",
        parseHTML: (el) => {
          const t = el.getAttribute("data-tint");
          if (t && ((TINT_KEYS as readonly string[]).includes(t) || isHexColor(t))) return t;
          return "butter";
        },
        renderHTML: (attrs) => {
          const tint = (attrs.tint as string) || "butter";
          if (isHexColor(tint)) {
            return {
              "data-tint": tint,
              class: "yex-mark",
              style: `background-color: color-mix(in srgb, ${tint} 32%, transparent)`,
            };
          }
          return { "data-tint": tint, class: `yex-mark yex-mark-${tint}` };
        },
      },
    };
  },
  parseHTML() {
    return [{ tag: "mark" }];
  },
  renderHTML({ HTMLAttributes }) {
    return ["mark", mergeAttributes(HTMLAttributes), 0];
  },
  markdownTokenizer: {
    name: "highlight",
    level: "inline",
    start(src: string) {
      const a = src.indexOf("==");
      const b = src.toLowerCase().indexOf("<mark");
      if (a === -1) return b;
      if (b === -1) return a;
      return Math.min(a, b);
    },
    tokenize(src, _tokens, lexer) {
      const htmlMatch = /^<mark(?:\s+data-tint=["'](#[0-9a-f]{6}|[a-z]+)["'])?[^>]*>([\s\S]+?)<\/mark>/i.exec(src);
      if (htmlMatch) {
        const rawTint = htmlMatch[1];
        const tint =
          rawTint && isHexColor(rawTint)
            ? rawTint.toLowerCase()
            : rawTint && (TINT_KEYS as readonly string[]).includes(rawTint.toLowerCase())
              ? rawTint.toLowerCase()
              : "butter";
        const text = htmlMatch[2];
        return {
          type: "highlight",
          raw: htmlMatch[0],
          tint,
          text,
          tokens: lexer.inlineTokens(text),
        };
      }
      if (src.startsWith("==") && !src.startsWith("===")) {
        const m = /^==(?![\s=])([^\n]*?[^\s=])==(?!=)/.exec(src);
        if (m) {
          return {
            type: "highlight",
            raw: m[0],
            tint: "butter",
            text: m[1],
            tokens: lexer.inlineTokens(m[1]),
          };
        }
      }
      return undefined;
    },
  },
  parseMarkdown(token, helpers) {
    const tint = (token as { tint?: string }).tint || "butter";
    return helpers.applyMark(this.name, helpers.parseInline(token.tokens || []), { tint });
  },
  renderMarkdown(node, helpers) {
    const inner = helpers.renderChildren(node);
    const tint = (node.attrs?.tint as string) || "butter";
    if (tint === "butter") return `==${inner}==`;
    return `<mark data-tint="${tint}">${inner}</mark>`;
  },
  addCommands() {
    return {
      setHighlight:
        (tint = "butter") =>
        ({ commands }) =>
          commands.setMark(this.name, { tint }),
      toggleHighlight:
        (tint = "butter") =>
        ({ editor, commands }) => {
          if (editor.isActive(this.name, { tint })) return commands.unsetMark(this.name);
          return commands.setMark(this.name, { tint });
        },
      unsetHighlight:
        () =>
        ({ commands }) =>
          commands.unsetMark(this.name),
    };
  },
  addKeyboardShortcuts() {
    return {
      "Mod-Shift-h": () => this.editor.commands.toggleHighlight("butter"),
      "Mod-Shift-H": () => this.editor.commands.toggleHighlight("butter"),
    };
  },
});

export const YexTextColor = Mark.create({
  name: "textColor",
  addAttributes() {
    return {
      color: {
        default: null,
        parseHTML: (el) => {
          const c = el.getAttribute("data-color");
          if (c && ((TEXT_COLORS as readonly string[]).includes(c) || isHexColor(c))) return c;
          return null;
        },
        renderHTML: (attrs) => {
          const color = attrs.color as string | null;
          if (!color || color === "default") return {};
          if (isHexColor(color)) {
            return { "data-color": color, style: `color: ${color}` };
          }
          return { "data-color": color, class: `yex-color-${color}` };
        },
      },
    };
  },
  parseHTML() {
    return [{ tag: "span[data-color]" }];
  },
  renderHTML({ HTMLAttributes }) {
    return ["span", mergeAttributes(HTMLAttributes), 0];
  },
  markdownTokenizer: {
    name: "textColor",
    level: "inline",
    start(src: string) {
      return src.toLowerCase().indexOf("<span data-color=");
    },
    tokenize(src, _tokens, lexer) {
      const m = /^<span\s+data-color=["'](#[0-9a-f]{6}|[a-z]+)["']>([\s\S]+?)<\/span>/i.exec(src);
      if (!m) return undefined;
      const color = m[1].toLowerCase();
      if (color === "default") return undefined;
      if (!isHexColor(color) && !(TEXT_COLORS as readonly string[]).includes(color)) return undefined;
      return {
        type: "textColor",
        raw: m[0],
        color,
        text: m[2],
        tokens: lexer.inlineTokens(m[2]),
      };
    },
  },
  parseMarkdown(token, helpers) {
    const color = (token as { color?: string }).color;
    if (!color) return helpers.parseInline(token.tokens || []);
    return helpers.applyMark(this.name, helpers.parseInline(token.tokens || []), { color });
  },
  renderMarkdown(node, helpers) {
    const inner = helpers.renderChildren(node);
    const color = node.attrs?.color as string | null;
    if (!color || color === "default") return inner;
    return `<span data-color="${color}">${inner}</span>`;
  },
  addCommands() {
    return {
      setTextColor:
        (color) =>
        ({ commands }) => {
          if (color === "default") return commands.unsetMark(this.name);
          return commands.setMark(this.name, { color });
        },
      unsetTextColor:
        () =>
        ({ commands }) =>
          commands.unsetMark(this.name),
    };
  },
});

export const YexCallout = Node.create({
  name: "callout",
  group: "block",
  content: "block+",
  defining: true,
  priority: 120,
  addAttributes() {
    return {
      tint: {
        default: "sky",
        parseHTML: (el) => normalizeTint(el.getAttribute("data-callout")),
        renderHTML: (attrs) => ({ "data-callout": normalizeTint(attrs.tint as string) }),
      },
    };
  },
  parseHTML() {
    return [{ tag: "div[data-callout]" }];
  },
  renderHTML({ HTMLAttributes }) {
    const tint = normalizeTint(HTMLAttributes["data-callout"] as string);
    return ["div", mergeAttributes(HTMLAttributes, { class: `yex-callout tint-${tint}` }), 0];
  },
  addNodeView() {
    return ReactNodeViewRenderer(CalloutNodeView);
  },
  markdownTokenizer: {
    name: "callout",
    level: "block",
    start(src: string) {
      const m = /(?:^|\n)>[ \t]*\[![a-z]+\]/i.exec(src);
      return m ? (m[0].startsWith("\n") ? m.index + 1 : m.index) : -1;
    },
    tokenize(src, _tokens, lexer) {
      const header = /^>[ \t]*\[!([a-z]+)\][ \t]*(?:\r?\n|$)/i.exec(src);
      if (!header) return undefined;
      const tint = normalizeTint(header[1]);
      let rest = src.slice(header[0].length);
      const bodyLines: string[] = [];
      let consumed = header[0].length;
      while (rest.length > 0) {
        const lineEnd = rest.indexOf("\n");
        const line = lineEnd === -1 ? rest : rest.slice(0, lineEnd);
        const lineWithNl = lineEnd === -1 ? rest : rest.slice(0, lineEnd + 1);
        if (/^>[ \t]?/.test(line)) {
          bodyLines.push(line.replace(/^>[ \t]?/, "").replace(/\r$/, ""));
          consumed += lineWithNl.length;
          rest = lineEnd === -1 ? "" : rest.slice(lineEnd + 1);
        } else {
          break;
        }
      }
      const body = bodyLines.join("\n").trimEnd();
      return {
        type: "callout",
        raw: src.slice(0, consumed),
        tint,
        tokens: body ? lexer.blockTokens(body) : [],
      };
    },
  },
  parseMarkdown(token, helpers) {
    const tint = normalizeTint((token as { tint?: string }).tint);
    const parseBlock = helpers.parseBlockChildren ?? helpers.parseChildren;
    const children = parseBlock(token.tokens || []);
    const safeChildren = children.length ? children : [helpers.createNode("paragraph")];
    return helpers.createNode("callout", { tint }, safeChildren);
  },
  renderMarkdown(node, h) {
    const tint = normalizeTint(node.attrs?.tint as string);
    const header = `> [!${tint}]`;
    if (!node.content?.length) return `${header}\n> `;
    const parts: string[] = [];
    node.content.forEach((child, index) => {
      const raw = h.renderChild ? h.renderChild(child, index) : h.renderChildren([child]);
      const lines = raw.split("\n").map((line) => (line.trim() === "" ? ">" : `> ${line}`));
      parts.push(lines.join("\n"));
    });
    return `${header}\n${parts.join("\n>\n")}`;
  },
  addCommands() {
    return {
      setCallout:
        (tint = "sky") =>
        ({ commands }) =>
          commands.wrapIn(this.name, { tint }),
      toggleCallout:
        (tint = "sky") =>
        ({ commands }) =>
          commands.toggleWrap(this.name, { tint }),
      setCalloutTint:
        (tint) =>
        ({ commands }) =>
          commands.updateAttributes(this.name, { tint: normalizeTint(tint) }),
    };
  },
  addKeyboardShortcuts() {
    return {
      Backspace: () => {
        const { state } = this.editor;
        const { selection } = state;
        if (!selection.empty) return false;
        const { $from } = selection;
        if ($from.depth < 2) return false;
        const parent = $from.node($from.depth - 1);
        if (parent.type !== this.type) return false;
        if ($from.parentOffset === 0 && $from.index($from.depth - 1) === 0 && $from.parent.content.size === 0) {
          return this.editor.commands.lift(this.name);
        }
        return false;
      },
      Enter: () => {
        const { state } = this.editor;
        const { selection } = state;
        if (!selection.empty) return false;
        const { $from } = selection;
        if ($from.depth < 2) return false;
        const parent = $from.node($from.depth - 1);
        if (parent.type !== this.type) return false;
        const isLast = $from.index($from.depth - 1) === parent.childCount - 1;
        if (isLast && parent.childCount > 1 && $from.parent.type.name === "paragraph" && $from.parent.content.size === 0) {
          return this.editor.commands.command(({ tr, dispatch }) => {
            if (!dispatch) return true;
            const calloutPos = $from.before($from.depth - 1);
            const calloutEnd = $from.after($from.depth - 1);
            const emptyStart = $from.before($from.depth);
            const emptyEnd = $from.after($from.depth);
            tr.delete(emptyStart, emptyEnd);
            const insertPos = tr.mapping.map(calloutEnd);
            const para = state.schema.nodes.paragraph.create();
            tr.insert(insertPos, para);
            tr.setSelection(TextSelection.create(tr.doc, insertPos + 1));
            tr.scrollIntoView();
            void calloutPos;
            dispatch(tr);
            return true;
          });
        }
        return false;
      },
    };
  },
});

function matchDetailsBlock(src: string): { raw: string; open: boolean; summary: string; body: string } | null {
  const openRe = /^<details(\s+open)?[^>]*>\s*<summary>([\s\S]*?)<\/summary>/i;
  const startMatch = openRe.exec(src);
  if (!startMatch) return null;
  const open = Boolean(startMatch[1]);
  const summary = unescapeHtmlEntities(startMatch[2].trim());
  let idx = startMatch[0].length;
  let depth = 1;
  const tagRe = /<(\/?)details(?:\s[^>]*)?>/gi;
  tagRe.lastIndex = idx;
  let m: RegExpExecArray | null;
  while ((m = tagRe.exec(src))) {
    if (m[1] === "/") depth -= 1;
    else depth += 1;
    if (depth === 0) {
      const body = src.slice(idx, m.index).trim();
      let end = m.index + m[0].length;
      if (src[end] === "\r") end += 1;
      if (src[end] === "\n") end += 1;
      return { raw: src.slice(0, end), open, summary, body };
    }
  }
  return null;
}

export const YexToggle = Node.create({
  name: "toggle",
  group: "block",
  content: "block+",
  defining: true,
  priority: 120,
  addAttributes() {
    return {
      summary: {
        default: "",
        parseHTML: (el) => el.querySelector("summary")?.textContent?.trim() ?? el.getAttribute("data-summary") ?? "",
      },
      open: {
        default: true,
        parseHTML: (el) => el.hasAttribute("open") || el.getAttribute("data-open") !== "false",
      },
    };
  },
  parseHTML() {
    return [{ tag: "details" }];
  },
  renderHTML({ node, HTMLAttributes }) {
    const attrs: Record<string, string> = { ...HTMLAttributes, class: "yex-toggle" };
    if (node.attrs.open !== false) attrs.open = "open";
    return ["details", mergeAttributes(attrs), ["summary", {}, (node.attrs.summary as string) ?? ""], ["div", 0]];
  },
  addNodeView() {
    return ReactNodeViewRenderer(ToggleNodeView);
  },
  markdownTokenizer: {
    name: "toggle",
    level: "block",
    start(src: string) {
      const idx = src.toLowerCase().indexOf("<details");
      return idx;
    },
    tokenize(src, _tokens, lexer) {
      const match = matchDetailsBlock(src);
      if (!match) return undefined;
      return {
        type: "toggle",
        raw: match.raw,
        open: match.open,
        summary: match.summary,
        tokens: match.body ? lexer.blockTokens(match.body) : [],
      };
    },
  },
  parseMarkdown(token, helpers) {
    const t = token as { summary?: string; open?: boolean; tokens?: unknown[] };
    const parseBlock = helpers.parseBlockChildren ?? helpers.parseChildren;
    const children = parseBlock((t.tokens ?? []) as never);
    const safeChildren = children.length ? children : [helpers.createNode("paragraph")];
    return helpers.createNode("toggle", { summary: t.summary ?? "", open: t.open !== false }, safeChildren);
  },
  renderMarkdown(node, h) {
    const summary = escapeHtmlAttr((node.attrs?.summary as string) ?? "");
    const openAttr = node.attrs?.open === false ? "" : " open";
    const body = node.content?.length ? h.renderChildren(node.content) : "";
    return `<details${openAttr}>\n<summary>${summary}</summary>\n\n${body}\n</details>`;
  },
  addCommands() {
    return {
      insertToggle:
        (summary = "") =>
        ({ commands }) =>
          commands.insertContent({
            type: this.name,
            attrs: { summary, open: true },
            content: [{ type: "paragraph" }],
          }),
      toggleWrapToggle:
        () =>
        ({ commands }) =>
          commands.toggleWrap(this.name, { summary: "", open: true }),
    };
  },
});

export const YexSubscript = Mark.create({
  name: "subscript",
  excludes: "superscript",
  parseHTML() {
    return [{ tag: "sub" }];
  },
  renderHTML({ HTMLAttributes }) {
    return ["sub", mergeAttributes(HTMLAttributes), 0];
  },
  markdownTokenizer: {
    name: "subscript",
    level: "inline",
    start(src: string) {
      return src.toLowerCase().indexOf("<sub>");
    },
    tokenize(src, _tokens, lexer) {
      const m = /^<sub>([\s\S]+?)<\/sub>/i.exec(src);
      if (!m) return undefined;
      return {
        type: "subscript",
        raw: m[0],
        text: m[1],
        tokens: lexer.inlineTokens(m[1]),
      };
    },
  },
  parseMarkdown(token, helpers) {
    return helpers.applyMark(this.name, helpers.parseInline(token.tokens || []));
  },
  renderMarkdown(node, helpers) {
    return `<sub>${helpers.renderChildren(node)}</sub>`;
  },
  addCommands() {
    return {
      setSubscript: () => ({ commands }) => commands.setMark(this.name),
      toggleSubscript: () => ({ commands }) => commands.toggleMark(this.name),
      unsetSubscript: () => ({ commands }) => commands.unsetMark(this.name),
    };
  },
  addKeyboardShortcuts() {
    return {
      "Mod-,": () => this.editor.commands.toggleSubscript(),
    };
  },
});

export const YexSuperscript = Mark.create({
  name: "superscript",
  excludes: "subscript",
  parseHTML() {
    return [{ tag: "sup" }];
  },
  renderHTML({ HTMLAttributes }) {
    return ["sup", mergeAttributes(HTMLAttributes), 0];
  },
  markdownTokenizer: {
    name: "superscript",
    level: "inline",
    start(src: string) {
      return src.toLowerCase().indexOf("<sup>");
    },
    tokenize(src, _tokens, lexer) {
      const m = /^<sup>([\s\S]+?)<\/sup>/i.exec(src);
      if (!m) return undefined;
      return {
        type: "superscript",
        raw: m[0],
        text: m[1],
        tokens: lexer.inlineTokens(m[1]),
      };
    },
  },
  parseMarkdown(token, helpers) {
    return helpers.applyMark(this.name, helpers.parseInline(token.tokens || []));
  },
  renderMarkdown(node, helpers) {
    return `<sup>${helpers.renderChildren(node)}</sup>`;
  },
  addCommands() {
    return {
      setSuperscript: () => ({ commands }) => commands.setMark(this.name),
      toggleSuperscript: () => ({ commands }) => commands.toggleMark(this.name),
      unsetSuperscript: () => ({ commands }) => commands.unsetMark(this.name),
    };
  },
  addKeyboardShortcuts() {
    return {
      "Mod-.": () => this.editor.commands.toggleSuperscript(),
    };
  },
});

export const YexInlineMath = Node.create({
  name: "inlineMath",
  group: "inline",
  inline: true,
  atom: true,
  selectable: true,
  addAttributes() {
    return {
      latex: {
        default: "",
        parseHTML: (el) => el.getAttribute("data-latex") ?? "",
        renderHTML: (attrs) => ({ "data-latex": (attrs.latex as string) ?? "" }),
      },
    };
  },
  parseHTML() {
    return [{ tag: "span[data-inline-math]" }];
  },
  renderHTML({ HTMLAttributes }) {
    return ["span", mergeAttributes(HTMLAttributes, { "data-inline-math": "" })];
  },
  addNodeView() {
    return ReactNodeViewRenderer(InlineMathNodeView);
  },
  markdownTokenizer: {
    name: "inlineMath",
    level: "inline",
    start(src: string) {
      const m = /\$(?!\$)(?!\s)/.exec(src);
      return m ? m.index : -1;
    },
    tokenize(src) {
      const m = INLINE_MATH_RE.exec(src);
      if (!m) return undefined;
      const inner = m[1];
      // Guard against currency patterns like "$50 and $100".
      if (/^\d+(?:[.,]\d+)?\s+[a-z]+\s*$/i.test(inner)) return undefined;
      return {
        type: "inlineMath",
        raw: m[0],
        latex: inner,
      };
    },
  },
  parseMarkdown(token, helpers) {
    return helpers.createNode(this.name, { latex: ((token as { latex?: string }).latex ?? "").trim() });
  },
  renderMarkdown(node) {
    return `$${((node.attrs?.latex as string) ?? "").trim()}$`;
  },
  addCommands() {
    return {
      insertInlineMath:
        (latex = "") =>
        ({ commands }) =>
          commands.insertContent({ type: this.name, attrs: { latex } }),
    };
  },
});

export const YexMathBlock = Node.create({
  name: "mathBlock",
  group: "block",
  atom: true,
  selectable: true,
  priority: 125,
  addAttributes() {
    return {
      latex: {
        default: "",
        parseHTML: (el) => el.getAttribute("data-latex") ?? "",
        renderHTML: (attrs) => ({ "data-latex": (attrs.latex as string) ?? "" }),
      },
    };
  },
  parseHTML() {
    return [{ tag: "div[data-math-block]" }];
  },
  renderHTML({ HTMLAttributes }) {
    return ["div", mergeAttributes(HTMLAttributes, { "data-math-block": "" })];
  },
  addNodeView() {
    return ReactNodeViewRenderer(MathBlockNodeView);
  },
  markdownTokenizer: {
    name: "mathBlock",
    level: "block",
    start(src: string) {
      return src.indexOf("$$");
    },
    tokenize(src) {
      const multi = DISPLAY_MATH_BLOCK_RE.exec(src);
      if (multi) {
        return {
          type: "mathBlock",
          raw: multi[0],
          latex: multi[1].trim(),
        };
      }
      const single = DISPLAY_MATH_SINGLE_RE.exec(src);
      if (single) {
        return {
          type: "mathBlock",
          raw: single[0],
          latex: single[1].trim(),
        };
      }
      return undefined;
    },
  },
  parseMarkdown(token, helpers) {
    return helpers.createNode(this.name, { latex: ((token as { latex?: string }).latex ?? "").trim() });
  },
  renderMarkdown(node) {
    const latex = ((node.attrs?.latex as string) ?? "").trim();
    return `$$\n${latex}\n$$`;
  },
  addCommands() {
    return {
      insertMathBlock:
        (latex = "") =>
        ({ commands }) =>
          commands.insertContent({ type: this.name, attrs: { latex } }),
      insertChemistryBlock:
        (formula = "") =>
        ({ commands }) =>
          commands.insertContent({ type: this.name, attrs: { latex: `\\ce{${formula}}` } }),
    };
  },
});

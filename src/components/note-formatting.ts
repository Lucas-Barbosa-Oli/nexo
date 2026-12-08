import { syntaxTree } from '@codemirror/language';
import { RangeSetBuilder, StateField, type EditorState } from '@codemirror/state';
import { Decoration, EditorView, ViewPlugin, WidgetType, type DecorationSet } from '@codemirror/view';
import katex from 'katex';
import { renderMarkdown } from '../lib/markdown';
import { isRasterImage, parseAttachmentReference, type AttachmentStore } from '../lib/note-attachments';

type Attachment = NonNullable<ReturnType<typeof parseAttachmentReference>>;
type FormattingOptions = { attachments: AttachmentStore; openWiki: (target: string) => void };

function focusableButton(label: string, className: string) {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = className;
  button.textContent = label;
  return button;
}

class AttachmentWidget extends WidgetType {
  #controller?: AbortController;
  #imageUrl?: string;

  constructor(readonly file: Attachment, readonly store: AttachmentStore) { super(); }

  eq(other: AttachmentWidget) {
    return this.file.path === other.file.path && this.file.name === other.file.name
      && this.file.inline === other.file.inline && this.store === other.store;
  }

  toDOM() {
    const root = document.createElement('span');
    const controller = new AbortController();
    this.#controller = controller;
    root.className = 'note-attachment';
    const download = focusableButton(this.file.name, 'note-attachment-download');
    download.setAttribute('aria-label', `Baixar ${this.file.name}`);
    download.title = this.file.name;
    const status = document.createElement('span');
    status.className = 'note-attachment-status';
    status.setAttribute('role', 'status');
    root.append(download, status);
    let imageBlob: Blob | undefined;

    download.onclick = async () => {
      download.setAttribute('aria-disabled', 'true');
      if (status.textContent === 'Baixando…') return;
      status.textContent = 'Baixando…';
      try {
        const blob = imageBlob ?? await this.store.read(this.file.path, controller.signal);
        if (controller.signal.aborted) return;
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = url;
        link.download = this.file.name;
        link.click();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
        status.textContent = '';
      } catch {
        if (!controller.signal.aborted) status.textContent = 'Falha no download. Tente novamente.';
      } finally {
        download.removeAttribute('aria-disabled');
      }
    };

    if (this.file.inline) {
      status.textContent = 'Carregando imagem…';
      void this.store.read(this.file.path, controller.signal).then(blob => {
        if (controller.signal.aborted) return;
        if (!isRasterImage(blob.type)) {
          status.textContent = 'Prévia indisponível. O arquivo pode ser baixado.';
          return;
        }
        imageBlob = blob;
        this.#imageUrl = URL.createObjectURL(blob);
        const img = document.createElement('img');
        img.src = this.#imageUrl;
        img.alt = this.file.name;
        img.decoding = 'async';
        img.onerror = () => {
          img.remove();
          status.textContent = 'Prévia indisponível. O arquivo pode ser baixado.';
        };
        root.prepend(img);
        status.textContent = '';
      }).catch(() => {
        if (!controller.signal.aborted) status.textContent = 'Imagem indisponível. Tente baixá-la novamente.';
      });
    }

    return root;
  }

  destroy() {
    this.#controller?.abort();
    if (this.#imageUrl) URL.revokeObjectURL(this.#imageUrl);
  }
}

class TaskWidget extends WidgetType {
  constructor(readonly position: number, readonly checked: boolean, readonly label: string) { super(); }

  eq(other: TaskWidget) {
    return this.position === other.position && this.checked === other.checked && this.label === other.label;
  }

  toDOM(view: EditorView) {
    const checkbox = document.createElement('input');
    checkbox.type = 'checkbox';
    checkbox.className = 'note-task';
    checkbox.checked = this.checked;
    checkbox.setAttribute('aria-label', this.label || 'Tarefa da nota');
    checkbox.onchange = () => {
      view.dispatch({ changes: { from: this.position + 1, to: this.position + 2, insert: checkbox.checked ? 'x' : ' ' } });
      view.focus();
    };
    return checkbox;
  }
}

class NoteLinkWidget extends WidgetType {
  constructor(readonly target: string, readonly label: string, readonly openWiki: FormattingOptions['openWiki']) { super(); }

  eq(other: NoteLinkWidget) {
    return this.target === other.target && this.label === other.label;
  }

  toDOM() {
    const button = focusableButton(this.label, 'note-wikilink');
    button.onclick = () => this.openWiki(this.target);
    return button;
  }
}

class WebLinkWidget extends WidgetType {
  constructor(readonly href: string, readonly label: string, readonly image: boolean) { super(); }

  eq(other: WebLinkWidget) {
    return this.href === other.href && this.label === other.label && this.image === other.image;
  }

  toDOM() {
    if (this.image) {
      const img = document.createElement('img');
      img.className = 'note-linked-image';
      img.src = this.href;
      img.alt = this.label;
      img.loading = 'lazy';
      img.referrerPolicy = 'no-referrer';
      return img;
    }
    const link = document.createElement('a');
    link.href = this.href;
    link.textContent = this.label;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    return link;
  }
}

class EquationWidget extends WidgetType {
  constructor(readonly expression: string) { super(); }

  eq(other: EquationWidget) {
    return this.expression === other.expression;
  }

  toDOM() {
    const element = document.createElement('span');
    element.className = 'note-equation';
    katex.render(this.expression, element, { throwOnError: false });
    return element;
  }
}

class BlockWidget extends WidgetType {
  constructor(
    readonly position: number,
    readonly source: string,
    readonly kind: 'math' | 'table',
    readonly openWiki: FormattingOptions['openWiki'],
  ) { super(); }

  eq(other: BlockWidget) {
    return this.position === other.position && this.source === other.source && this.kind === other.kind;
  }

  toDOM(view: EditorView) {
    const block = document.createElement('div');
    block.className = 'note-formatted-block';
    const edit = focusableButton(this.kind === 'math' ? 'Editar fórmula' : 'Editar tabela', 'note-block-edit');
    edit.onclick = () => {
      view.dispatch({ selection: { anchor: this.position }, scrollIntoView: true });
      view.focus();
    };
    const content = document.createElement('div');
    content.className = 'note-formatted-content';
    if (this.kind === 'math') {
      katex.render(this.source, content, { displayMode: true, throwOnError: false });
    } else {
      content.innerHTML = renderMarkdown(this.source, new Set());
      content.onclick = event => {
        const link = (event.target as HTMLElement).closest('[data-wikilink]');
        const wiki = link?.getAttribute('data-wikilink');
        if (!wiki) return;
        event.preventDefault();
        this.openWiki(wiki);
      };
    }
    block.append(content, edit);
    return block;
  }
}

const inlineStyles: Record<string, string> = {
  StrongEmphasis: 'note-bold', Emphasis: 'note-italic', Strikethrough: 'note-strike',
  InlineCode: 'note-code', URL: 'note-link-source', CodeText: 'note-code',
};
const markdownMarks = new Set(['HeaderMark', 'EmphasisMark', 'StrikethroughMark', 'CodeMark']);
const widgetsInCode = new Set(['InlineCode', 'FencedCode', 'CodeBlock', 'URL', 'Autolink']);

function safeWebUrl(raw: string, image: boolean) {
  try {
    const url = new URL(raw, window.location.href);
    return url.protocol === 'https:' || url.protocol === 'http:' || (!image && url.protocol === 'mailto:') ? url.href : '';
  } catch {
    return '';
  }
}

function format(view: EditorView, options: FormattingOptions) {
  const ranges: ReturnType<Decoration['range']>[] = [];
  const { state } = view;
  const tree = syntaxTree(state);
  const editing = (from: number, to: number) => view.hasFocus
    && state.selection.ranges.some(selection => selection.from <= to && selection.to >= from);
  const replaced = new Set<string>();
  const replace = (from: number, to: number, widget?: WidgetType) => {
    const key = `${from}:${to}`;
    if (replaced.has(key) || editing(from, to)) return false;
    replaced.add(key);
    ranges.push(Decoration.replace({ widget }).range(from, to));
    return true;
  };
  const visibleLines = new Set<number>();
  const lineStyles = new Set<string>();

  for (const { from, to } of view.visibleRanges) {
    tree.iterate({ from, to, enter(node) {
      const heading = /^(?:ATXHeading|SetextHeading)([1-6])$/.exec(node.name);
      if (heading || node.name === 'Blockquote') {
        const first = state.doc.lineAt(node.from);
        const cls = heading ? `note-heading-${heading[1]}` : 'note-quote';
        const key = first.from + ':' + cls;
        if (!lineStyles.has(key)) {
          lineStyles.add(key);
          ranges.push(Decoration.line({ class: cls }).range(first.from));
        }
      }

      if (node.name === 'TaskMarker') {
        const label = state.doc.lineAt(node.to).text.trim().replace(/^[-*+]\s+\[[ xX]\]\s*/, '');
        const done = /[xX]/.test(state.sliceDoc(node.from, node.to));
        replace(node.from, node.to, new TaskWidget(node.from, done, label));
      }

      if (node.name === 'Image' || node.name === 'Link') {
        const raw = state.sliceDoc(node.from, node.to);
        const attachment = parseAttachmentReference(raw);
        if (attachment && replace(node.from, node.to, new AttachmentWidget(attachment, options.attachments))) return false;
        const link = /^(!?)\[([^\]\n]*)\]\(([^\s]+?)\)$/.exec(raw);
        if (link && !link[3].startsWith('nexo-file:')) {
          const href = safeWebUrl(link[3].replace(/^<|>$/g, ''), Boolean(link[1]));
          if (href && replace(node.from, node.to, new WebLinkWidget(href, link[2], Boolean(link[1])))) return false;
        }
      }

      if (markdownMarks.has(node.name)) {
        const line = state.doc.lineAt(node.from);
        if (!editing(line.from, line.to)) replace(node.from, node.to);
      }

      const className = inlineStyles[node.name];
      if (className && node.to > node.from) {
        ranges.push(Decoration.mark({ class: className }).range(node.from, node.to));
      }
      return undefined;
    } });

    for (let n = state.doc.lineAt(from).number; n <= state.doc.lineAt(to).number; n++) {
      if (visibleLines.has(n)) continue;
      visibleLines.add(n);
      const line = state.doc.line(n);
      for (const match of line.text.matchAll(/\[\[([^\]\n|]+)(?:\|([^\]\n]+))?\]\]|(?<!\$)\$(?![\s$])([^$\n]+?)(?<!\s)\$(?![\d$])/g)) {
        const start = line.from + match.index;
        const end = start + match[0].length;
        let inner = tree.resolveInner(start + 1, 1);
        let insideCode = false;
        for (;;) {
          if (widgetsInCode.has(inner.name)) { insideCode = true; break; }
          if (!inner.parent) break;
          inner = inner.parent;
        }
        if (insideCode) continue;
        if (match[1]) {
          const target = match[1].split('#')[0].trim();
          if (target) replace(start, end, new NoteLinkWidget(target, match[2]?.trim() || target, options.openWiki));
        } else {
          replace(start, end, new EquationWidget(match[3]));
        }
      }
    }

  }

  const sorted = ranges.sort((a, b) => a.from - b.from || a.value.startSide - b.value.startSide);
  const builder = new RangeSetBuilder<Decoration>();
  for (const range of sorted) builder.add(range.from, range.to, range.value);
  return builder.finish();
}

function blockDecorations(state: EditorState, options: FormattingOptions): DecorationSet {
  const ranges: ReturnType<Decoration['range']>[] = [];
  const tree = syntaxTree(state);
  const underSelection = (from: number, to: number) =>
    state.selection.ranges.some(selection => selection.from <= to && selection.to >= from);
  const occupied: { from: number; to: number }[] = [];

  function add(from: number, to: number, source: string, kind: 'math' | 'table') {
    occupied.push({ from, to });
    if (underSelection(from, to)) return;
    const widget = new BlockWidget(from, source, kind, options.openWiki);
    ranges.push(Decoration.replace({ widget, block: true }).range(from, to));
  }

  tree.iterate({ enter(node) {
    if (node.name !== 'Table') return;
    add(state.doc.lineAt(node.from).from, node.to, state.sliceDoc(node.from, node.to), 'table');
    return false;
  } });

  for (const match of state.doc.toString().matchAll(/^\$\$[ \t]*\n([\s\S]+?)\n\$\$[ \t]*$/gm)) {
    const from = match.index;
    const to = from + match[0].length;
    const node = tree.resolveInner(from + 1, 1);
    if (widgetsInCode.has(node.name) || widgetsInCode.has(node.parent?.name ?? '')
      || occupied.some(range => range.from < to && from < range.to)) continue;
    add(from, to, match[1].trim(), 'math');
  }
  return Decoration.set(ranges, true);
}

export function noteFormatting(options: FormattingOptions) {
  const blocks = StateField.define<DecorationSet>({
    create: state => blockDecorations(state, options),
    update(current, transaction) {
      const parsed = syntaxTree(transaction.state) !== syntaxTree(transaction.startState);
      return transaction.docChanged || transaction.selection || parsed
        ? blockDecorations(transaction.state, options)
        : current;
    },
    provide: field => EditorView.decorations.from(field),
  });
  const inline = ViewPlugin.define(view => ({
    decorations: format(view, options),
    update(update) {
      const parsed = syntaxTree(update.state) !== syntaxTree(update.startState);
      if (update.docChanged || parsed || update.viewportChanged || update.selectionSet || update.focusChanged) {
        this.decorations = format(update.view, options);
      }
    },
  }), { decorations: value => value.decorations });
  return [blocks, inline];
}

import { autocompletion, completionKeymap, type CompletionContext } from '@codemirror/autocomplete';
import { defaultKeymap, history, historyKeymap } from '@codemirror/commands';
import { markdown, markdownKeymap } from '@codemirror/lang-markdown';
import { Annotation, EditorSelection, EditorState, StateEffect, StateField, Transaction } from '@codemirror/state';
import { EditorView, keymap, placeholder } from '@codemirror/view';
import { GFM } from '@lezer/markdown';
import { Bold, Calculator, CheckSquare, Code2, Heading2, Italic, Link2, List, ListOrdered, Minus, Paperclip, Quote } from 'lucide-react';
import { useLayoutEffect, useRef, useState } from 'react';
import { calculate, formatNumber } from '../lib/formula';
import { attachmentInsertion, missingReferences, MAX_ATTACHMENT_BYTES, type AttachmentStore } from '../lib/note-attachments';
import { noteFormatting } from './note-formatting';

const external = Annotation.define<boolean>();
const setAnchor = StateEffect.define<{ id: symbol; position: number | null }>();
const pendingPositions = StateField.define<Map<symbol, number>>({
  create: () => new Map(),
  update(old, transaction) {
    if (!old.size && !transaction.effects.some(effect => effect.is(setAnchor))) return old;
    const positions = new Map([...old].map(([id, pos]) => [id, transaction.changes.mapPos(pos, 1)]));
    for (const effect of transaction.effects) {
      if (!effect.is(setAnchor)) continue;
      if (effect.value.position === null) positions.delete(effect.value.id);
      else positions.set(effect.value.id, effect.value.position);
    }
    return positions;
  },
});

type EditorProps = {
  noteId: string;
  content: string;
  attachments: AttachmentStore;
  titles: string[];
  autoFocusBody: boolean;
  onFocusedBody: () => void;
  onChange: (content: string) => void;
  onWiki: (title: string) => void;
  onAppendAttachments: (references: string[]) => boolean;
};

function editSelection(view: EditorView, before: string, after = '', fallback = '') {
  const { from, to } = view.state.selection.main;
  const inner = view.state.sliceDoc(from, to) || fallback;
  const start = from + before.length;
  view.dispatch({
    changes: { from, to, insert: before + inner + after },
    selection: EditorSelection.single(start, start + inner.length),
    scrollIntoView: true,
    userEvent: 'input',
  });
  view.focus();
  return true;
}

function listSelection(view: EditorView, prefix: string | ((index: number) => string)) {
  const { from, to } = view.state.selection.main;
  const start = view.state.doc.lineAt(from).from;
  const end = view.state.doc.lineAt(to > from ? to - 1 : to).to;
  const transformed = view.state.sliceDoc(start, end).split('\n').map((line, index) => {
    const match = /^(\s*)(?:[-*+]\s+\[[ xX]\]\s+|[-*+]\s+|\d+\.\s+|>\s+)?(.*)$/.exec(line)!;
    return match[1] + (typeof prefix === 'string' ? prefix : prefix(index)) + match[2];
  }).join('\n');
  view.dispatch({ changes: { from: start, to: end, insert: transformed }, selection: { anchor: start + transformed.length }, userEvent: 'input' });
  view.focus();
}

export default function NoteEditor(props: EditorProps) {
  const container = useRef<HTMLDivElement>(null);
  const picker = useRef<HTMLInputElement>(null);
  const viewRef = useRef<EditorView | null>(null);
  const latest = useRef(props);
  const [calculator, setCalculator] = useState(false);
  const [expression, setExpression] = useState('');
  const [pending, setPending] = useState(0);
  const [message, setMessage] = useState('');
  const result = expression ? calculate(expression) : null;

  useLayoutEffect(() => { latest.current = props; });

  async function attach(view: EditorView, files: File[], position: number) {
    if (!files.length) return;
    const { noteId, attachments, onAppendAttachments } = latest.current;
    const id = Symbol('attachment');
    const anchor = view.state.doc.lineAt(position).to;
    view.dispatch({ effects: setAnchor.of({ id, position: anchor }) });
    const successes: { path: string; reference: string }[] = [];
    const failures: string[] = [];
    setPending(count => count + files.length);
    setMessage('');

    for (const file of files) {
      const name = file.name || 'Imagem colada';
      if (file.size > MAX_ATTACHMENT_BYTES) {
        failures.push(`${name} ultrapassa o limite de 20 MB.`);
        continue;
      }
      try {
        successes.push(await attachments.transfer(noteId,file));
      } catch {
        failures.push(`Não foi possível anexar ${name}. Selecione o arquivo para tentar novamente.`);
      }
    }

    const refs = missingReferences(viewRef.current===view?view.state.doc.toString():'',successes.map(item=>item.reference));
    if (viewRef.current === view) {
      const at = view.state.field(pendingPositions).get(id);
      if (refs.length && at !== undefined) {
        const text = attachmentInsertion(view.state.doc.toString(), at, refs);
        const cursor = view.state.selection.main;
        const movePastAttachment = cursor.empty && view.state.doc.lineAt(cursor.head).to === at;
        const nextLine = at + text.length + (text.endsWith('\n') ? 0 : 1);
        view.dispatch({
          changes: { from: at, insert: text },
          ...(movePastAttachment ? { selection: { anchor: nextLine }, scrollIntoView: view.hasFocus } : {}),
          effects: setAnchor.of({ id, position: null }),
          userEvent: 'input',
        });
      } else {
        view.dispatch({ effects: setAnchor.of({ id, position: null }) });
      }
      setPending(count => count - files.length);
      setMessage(failures.join(' ') || (!refs.length?'Este anexo já está na nota.':refs.length === 1 ? 'Arquivo anexado.' : `${refs.length} arquivos anexados.`));
    } else if (refs.length) {
      // A nota pode já estar na lixeira ou em sincronização. Uma confirmação perdida
      // não comprova que o arquivo está livre para ser apagado.
      onAppendAttachments(refs);
    }
  }

  useLayoutEffect(() => {
    if (!container.current) return;
    const options = latest.current;
    const completion = (context: CompletionContext) => {
      const query = context.matchBefore(/\[\[[^\]\n]*/);
      if (!query) return null;
      const search = query.text.slice(2).toLocaleLowerCase('pt-BR').trim();
      const choices = [...new Set(latest.current.titles)].filter(name => name.toLocaleLowerCase('pt-BR').includes(search)).slice(0, 8);
      return choices.length ? {
        from: query.from + 2,
        filter: false,
        options: choices.map(name => ({ label: name, apply: name + ']]', type: 'text' })),
      } : null;
    };

    const view = new EditorView({
      parent: container.current,
      state: EditorState.create({
        doc: options.content,
        extensions: [
          markdown({ extensions: GFM, addKeymap: false }),
          history(),
          autocompletion({ override: [completion], closeOnBlur: true }),
          keymap.of([
            ...completionKeymap,
            { key: 'Mod-b', run: editor => editSelection(editor, '**', '**', 'texto em destaque') },
            { key: 'Mod-i', run: editor => editSelection(editor, '*', '*', 'texto em itálico') },
            ...markdownKeymap, ...historyKeymap, ...defaultKeymap,
          ]),
          EditorView.lineWrapping,
          EditorView.contentAttributes.of({
            'aria-label': 'Conteúdo da nota',
            'aria-multiline': 'true',
            spellcheck: 'true',
          }),
          placeholder('Comece a escrever…'),
          pendingPositions,
          noteFormatting({ attachments: options.attachments, openWiki: title => latest.current.onWiki(title) }),
          EditorView.updateListener.of(update => {
            if (update.docChanged && !update.transactions.some(tr => tr.annotation(external))) {
              latest.current.onChange(update.state.doc.toString());
            }
          }),
          EditorView.domEventHandlers({
            paste(event, editor) {
              const files = [...(event.clipboardData?.files ?? [])];
              if (!files.length) return false;
              event.preventDefault();
              void attach(editor, files, editor.state.selection.main.head);
              return true;
            },
            dragover(event) {
              if (!event.dataTransfer?.types.includes('Files')) return false;
              event.preventDefault();
              return true;
            },
            drop(event, editor) {
              const files = [...(event.dataTransfer?.files ?? [])];
              if (!files.length) return false;
              event.preventDefault();
              const position = editor.posAtCoords({ x: event.clientX, y: event.clientY }) ?? editor.state.selection.main.head;
              void attach(editor, files, position);
              return true;
            },
          }),
        ],
      }),
    });
    viewRef.current = view;
    return () => {
      viewRef.current = null;
      view.destroy();
    };
  }, [props.noteId]);

  useLayoutEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    const previous = view.state.doc.toString();
    const next = props.content;
    if (previous === next) return;
    let from = 0;
    let oldEnd = previous.length;
    let newEnd = next.length;
    while (from < oldEnd && from < newEnd && previous[from] === next[from]) from++;
    while (oldEnd > from && newEnd > from && previous[oldEnd - 1] === next[newEnd - 1]) {
      oldEnd--;
      newEnd--;
    }
    view.dispatch({
      changes: { from, to: oldEnd, insert: next.slice(from, newEnd) },
      annotations: [external.of(true), Transaction.addToHistory.of(false)],
    });
  }, [props.content]);

  useLayoutEffect(() => {
    if (!props.autoFocusBody) return;
    const view = viewRef.current;
    if (!view) return;
    view.dispatch({ selection: { anchor: view.state.doc.length } });
    view.focus();
    latest.current.onFocusedBody();
  }, [props.autoFocusBody]);

  function edit(before: string, after?: string, fallback?: string) {
    const view = viewRef.current;
    if (view) editSelection(view, before, after, fallback);
  }

  function applyList(prefix: string | ((index: number) => string)) {
    if (viewRef.current) listSelection(viewRef.current, prefix);
  }

  return (
    <>
      <div className="format-toolbar note-tools" aria-label="Formatação e anexos">
        <div>
          <button type="button" onClick={() => edit('**', '**', 'texto em destaque')} title="Negrito" aria-label="Negrito"><Bold size={16} /></button>
          <button type="button" onClick={() => edit('*', '*', 'texto em itálico')} title="Itálico" aria-label="Itálico"><Italic size={16} /></button>
          <button type="button" onClick={() => edit('\n## ', '\n', 'Título')} title="Subtítulo" aria-label="Subtítulo"><Heading2 size={17} /></button>
          <button type="button" onClick={() => edit('`', '`', 'código')} title="Código" aria-label="Código"><Code2 size={16} /></button>
          <button type="button" onClick={() => applyList('- ')} title="Lista com marcadores" aria-label="Lista com marcadores"><List size={16} /></button>
          <button type="button" onClick={() => applyList(index => (index + 1) + '. ')} title="Lista numerada" aria-label="Lista numerada"><ListOrdered size={16} /></button>
          <button type="button" onClick={() => applyList('- [ ] ')} title="Lista de tarefas" aria-label="Lista de tarefas"><CheckSquare size={16} /></button>
          <button type="button" onClick={() => applyList('> ')} title="Citação" aria-label="Citação"><Quote size={16} /></button>
          <button type="button" onClick={() => edit('\n---\n')} title="Linha divisória" aria-label="Linha divisória"><Minus size={16} /></button>
          <button type="button" onClick={() => edit('[[', ']]', 'Nome da nota')} title="Conectar nota" aria-label="Conectar nota"><Link2 size={16} /></button>
          <button type="button" onClick={() => edit('$', '$', 'x^2')} title="Inserir fórmula" aria-label="Inserir fórmula">ƒx</button>
          <button type="button" aria-label="Calculadora" title="Calculadora" aria-expanded={calculator} className={calculator ? 'active' : ''} onClick={() => setCalculator(value => !value)}>
            <Calculator size={16} />
          </button>
        </div>
        <button type="button" className="note-attach-button" onClick={() => picker.current?.click()}>
          <Paperclip size={16} aria-hidden="true" /> Anexar
        </button>
        <input ref={picker} type="file" hidden multiple onChange={event => {
          const files = [...(event.currentTarget.files ?? [])];
          event.currentTarget.value = '';
          const view = viewRef.current;
          if (view) void attach(view, files, view.state.selection.main.head);
        }} />
      </div>
      {calculator && (
        <div className="calculator">
          <input aria-label="Expressão matemática" placeholder="Ex.: (150 + 35) * 2" value={expression} onChange={event => setExpression(event.target.value)} />
          <strong>{result?.ok ? formatNumber(result.value) : result?.error ?? '='}</strong>
          <button type="button" disabled={!result?.ok} onClick={() => {
            if (result?.ok) edit(`\n${expression} = ${formatNumber(result.value)}\n`);
          }}>Inserir resultado</button>
        </div>
      )}
      {(pending > 0 || message) && (
        <p className="note-upload-status" role="status">{pending ? `Anexando ${pending} ${pending === 1 ? 'arquivo' : 'arquivos'}…` : message}</p>
      )}
      <div className="editor-content note-writing">
        <div className="note-writing-editor" ref={container} />
        <p className="note-writing-hint">Cole uma imagem, arraste um arquivo ou use Anexar. Use <code>[[</code> para buscar uma nota.</p>
      </div>
    </>
  );
}

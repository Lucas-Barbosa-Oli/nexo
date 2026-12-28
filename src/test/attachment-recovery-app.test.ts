// @vitest-environment jsdom
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, it, vi } from 'vitest';
import App from '../App';
import { createAttachmentStore, makeAttachmentReference } from '../lib/note-attachments';
import { Vault } from '../lib/vault';

// Testar a ligação do aviso ao espaço ativo sem carregar o editor ou acessar um serviço.
const { toast, dismiss } = vi.hoisted(() => ({
  toast: vi.fn<(_text: string, options: { action: { label: string; onClick: () => void } }) => number>(() => 7),
  dismiss: vi.fn(),
}));
vi.mock('sonner', () => ({ Toaster: () => null, toast: Object.assign(toast, { dismiss }) }));
vi.mock('../integrations/supabase/client', () => ({ supabase: null }));
vi.mock('../components/NoteEditor', () => ({ default: () => null }));

it('permite recuperar apenas no espaço aberto e depois de escolher Recuperar', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener() {}, removeEventListener() {} }));
  const container = document.createElement('div');
  const root = createRoot(container);
  try {
    const demo = () => new Vault('demo', null, localStorage);
    const source = '10000000-0000-4000-8000-000000000010';
    const ref = makeAttachmentReference(source, '10000000-0000-4000-8000-000000000020', new File(['x'], 'privado.txt'));
    const kept = demo().createNote({ title: 'Outra nota', content: 'Intacta' });
    createAttachmentStore('demo', demo()).append(source, [ref]);
    await act(async () => root.render(createElement(App)));
    expect(toast).toHaveBeenCalledTimes(1);
    const [message, { action }] = toast.mock.calls[0];
    expect(message).not.toContain('privado.txt');
    expect(action.label).toBe('Recuperar');
    expect(Object.values(demo().getSnapshot().notes)).toEqual([kept]);
    await act(async () => root.render(null));
    expect(dismiss).toHaveBeenCalledWith(7);
    act(() => action.onClick());
    expect(Object.values(demo().getSnapshot().notes)).toEqual([kept]);

    await act(async () => root.render(createElement(App)));
    await act(async () => toast.mock.calls[1][1].action.onClick());
    const { notes } = demo().getSnapshot();
    expect(Object.keys(notes)).toHaveLength(2);
    expect(notes[kept.id]).toEqual(kept);
    expect(notes[source]).toBeUndefined();
    expect(notes[localStorage.getItem('nexo:selected:demo')!].content).toBe(ref);
    await act(async () => root.render(null));
    await act(async () => root.render(createElement(App)));
    expect(toast).toHaveBeenCalledTimes(2);
  } finally {
    act(() => root.unmount());
    vi.unstubAllGlobals();
    localStorage.clear();
  }
});

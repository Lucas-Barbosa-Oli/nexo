// @vitest-environment node
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createAttachmentStore, parseAttachmentReference } from '../lib/note-attachments';
import { cacheKey, Vault, type Backend } from '../lib/vault';

const account = '10000000-0000-4000-8000-000000000001';
const other = '20000000-0000-4000-8000-000000000002';
const { objects, waitForReply, remove } = vi.hoisted(() => ({
  objects: new Map<string, Blob>(),
  waitForReply: vi.fn<() => Promise<void>>(),
  remove: vi.fn(),
}));
vi.mock('../integrations/supabase/client', () => ({
  createAccountClient: (owner: string) => ({
    storage: { from: () => ({
      async upload(key: string, file: File, options: { upsert: boolean }) {
        expect(key.startsWith(owner + '/')).toBe(true);
        expect(options.upsert).toBe(false);
        if (!objects.has(key)) objects.set(key, file);
        await waitForReply();
        throw new Error('Resposta perdida após gravação');
      },
      async download(key: string) {
        const data = key.startsWith(owner + '/') && objects.get(key);
        return { data, error: data ? null : new Error('Indisponível') };
      },
      remove,
    }) },
  }),
}));

function delayReply() {
  let started!: () => void;
  let release!: () => void;
  const written = new Promise<void>(resolve => { started = resolve; });
  const gate = new Promise<void>(resolve => { release = resolve; });
  waitForReply.mockImplementationOnce(() => { started(); return gate; });
  return { written, release };
}

const cache = new Map<string, string>();
const storage = {
  get length() { return cache.size; },
  key: (index: number) => [...cache.keys()][index] ?? null,
  getItem: (key: string) => cache.get(key) ?? null,
  setItem: (key: string, value: string) => { cache.set(key, value); },
  removeItem: (key: string) => { cache.delete(key); },
};
beforeEach(() => {
  cache.clear();
  objects.clear();
  vi.stubGlobal('localStorage', storage);
});
afterEach(() => {
  vi.unstubAllGlobals();
  expect(remove).not.toHaveBeenCalled();
});

it('oferece o vínculo após excluir o destino durante o envio, sem recriar a nota nem tocar no outro anexo', async () => {
  const vault = new Vault(account, null, storage);
  const store = createAttachmentStore(account, vault);
  const kept = vault.createNote({ title: 'Nota que continua', content: 'Preservar' });
  const deleted = vault.createNote({ title: 'Descartada', content: 'Não restaurar este texto' });
  const file = new File(['conteúdo fictício'], 'mesmo [nome].txt');
  const linked = await store.transfer(kept.id, file);
  vault.updateNote(kept.id, { content: 'Preservar\n\n' + linked.reference });
  const before = vault.getSnapshot().notes[kept.id];
  const gate = delayReply();
  const late = store.transfer(deleted.id, file);
  await gate.written;
  vault.deleteForever(deleted.id);
  gate.release();
  const result = await late;
  expect(result.path).not.toBe(linked.path);
  expect(objects.size).toBe(2);
  expect(vault.getSnapshot().notes).toEqual({ [kept.id]: before });
  expect([...cache.values()]).toContain(result.reference);

  const reopened = new Vault(account, null, storage);
  const retry = createAttachmentStore(account, reopened);
  const offer = vi.fn();
  const stop = retry.onRecovery(offer);
  expect(offer).toHaveBeenCalledWith(true);
  const recovered = retry.recover();
  expect(recovered?.id).not.toBe(deleted.id);
  expect(recovered?.content).toBe(result.reference);
  expect(reopened.getSnapshot().notes[deleted.id]).toBeUndefined();
  expect(reopened.getSnapshot().notes[kept.id]).toEqual(before);
  expect(await (await retry.read(linked.path)).text()).toBe('conteúdo fictício');
  expect(await (await retry.read(parseAttachmentReference(recovered!.content)!.path)).text()).toBe('conteúdo fictício');
  expect(retry.recover()).toBeNull();
  expect(offer).toHaveBeenLastCalledWith(false);
  expect(objects.size).toBe(2);
  expect([...cache.values()]).not.toContain(result.reference);
  stop();
});

it('mantém o destino original na lixeira, inclusive com resposta repetida e troca de nota', async () => {
  const vault = new Vault(account, null, storage);
  const store = createAttachmentStore(account, vault);
  const offer = vi.fn();
  const stop = store.onRecovery(offer);
  const source = vault.createNote({ title: 'Origem' });
  const selected = vault.createNote({ title: 'Aberta agora', content: 'Sem alterações' });
  const gate = delayReply();
  const upload = store.transfer(source.id, new File(['x'], 'figura.png', { type: 'image/png' }));
  await gate.written;
  vault.updateNote(source.id, { content: 'Edição durante o envio' });
  vault.trash(source.id);
  gate.release();
  const { reference } = await upload;
  expect(store.append(source.id, [reference, reference])).toBe(true);
  store.append(source.id, [reference]);
  expect(vault.getSnapshot().notes[source.id].deleted_at).toBeTruthy();
  vault.restore(source.id);
  expect(vault.getSnapshot().notes[source.id].content).toBe('Edição durante o envio\n\n' + reference + '\n\n');
  expect(vault.getSnapshot().notes[selected.id]).toEqual(selected);
  expect(store.recover()).toBeNull();
  expect(offer).not.toHaveBeenCalled();
  stop();
});

it.each(['ativa', 'na lixeira'])('não oferece outra cópia de um vínculo em nota %s', async state => {
  const vault = new Vault(account, null, storage);
  const store = createAttachmentStore(account, vault);
  const offer = vi.fn();
  const stop = store.onRecovery(offer);
  const source = vault.createNote({ title: 'Origem' });
  const { path, reference } = await store.transfer(source.id, new File(['vivo'], 'imagem.png'));
  const copy = vault.createNote({ title: 'Cópia', content: 'Antes ' + reference.toUpperCase() + ' depois' });
  if (state === 'na lixeira') vault.trash(copy.id);
  vault.deleteForever(source.id);
  expect(store.append(source.id, [reference])).toBe(false);
  expect(store.recover()).toBeNull();
  expect(vault.getSnapshot().notes[copy.id].content).toBe(copy.content);
  expect(await (await store.read(path)).text()).toBe('vivo');
  expect([...cache.values()]).not.toContain(reference);
  expect(offer).not.toHaveBeenCalled();
  stop();
});

it('reconcilia um lote tardio por perfil, sem duplicar ou aceitar caminho adulterado', async () => {
  const vault = new Vault(account, null, storage);
  const store = createAttachmentStore(account, vault);
  const source = vault.createNote({ title: 'Lote' });
  const one = await store.transfer(source.id, new File(['um'], 'texto.txt'));
  const two = await store.transfer(source.id, new File(['dois'], 'texto.txt'));
  vault.deleteForever(source.id);
  const offer = vi.fn();
  const stop = store.onRecovery(offer);
  store.append(source.id, [one.reference, two.reference, one.reference, '[fora](nexo-file:../x)', two.reference.replace(source.id, other)]);
  store.append(source.id, [two.reference]);
  expect(offer.mock.calls).toEqual([[true]]);
  expect(() => createAttachmentStore(other, vault)).toThrow(/outro espaço/);
  const foreign = createAttachmentStore(other, new Vault(other, null, storage));
  const otherOffer = vi.fn();
  const unsubscribe = foreign.onRecovery(otherOffer);
  expect(otherOffer).not.toHaveBeenCalled();
  expect(foreign.recover()).toBeNull();
  await expect(foreign.read(one.path)).rejects.toThrow();
  unsubscribe();
  const copy = vault.createNote({ title: 'Já vinculado antes do clique', content: one.reference });
  expect(store.recover()?.content).toBe(two.reference);
  expect(vault.getSnapshot().notes[copy.id]).toEqual(copy);
  expect(store.recover()).toBeNull();
  expect([...objects.keys()].sort()).toEqual([account + '/' + one.path, account + '/' + two.path].sort());
  stop();
});

it.each(['criação', 'edição', 'conflito local', 'conflito remoto'])('protege vínculo em %s pendente', async stage => {
  const vault = new Vault(account, null, storage);
  const store = createAttachmentStore(account, vault);
  const source = vault.createNote({ title: 'Em andamento' });
  const { reference, path } = await store.transfer(source.id, new File(['fila'], 'anexo.txt'));
  vault.deleteForever(source.id);
  const linked = { ...source, content: reference };
  const queue = stage === 'criação' ? [{ kind: 'create', note: linked }]
    : stage === 'edição' ? [{ kind: 'update', id: source.id, base: 1, fields: { content: reference } }] : [];
  const conflicts = stage.startsWith('conflito') ? [{
    id: source.id, local: stage === 'conflito local' ? linked : source,
    server: stage === 'conflito remoto' ? linked : null,
  }] : [];
  storage.setItem(cacheKey(account), JSON.stringify({ notes: {}, queue, conflicts }));
  const resumed = new Vault(account, null, storage);
  const restored = createAttachmentStore(account, resumed);
  const offer = vi.fn();
  const stop = restored.onRecovery(offer);
  restored.append(source.id, [reference]);
  expect(offer).not.toHaveBeenCalled();
  expect(restored.recover()).toBeNull();
  expect(await (await restored.read(path)).text()).toBe('fila');
  if (stage === 'conflito local') {
    resumed.resolveConflict(source.id, 'server');
    await Promise.resolve();
    expect(offer).toHaveBeenCalledWith(true);
    expect(restored.recover()?.content).toBe(reference);
  }
  stop();
});

it('reconfere a pendência em duas instâncias abertas e ignora um clique tardio', async () => {
  const vault = new Vault(account, null, storage);
  const a = createAttachmentStore(account, vault);
  const note = vault.createNote({ title: 'Duas abas' });
  const { reference } = await a.transfer(note.id, new File(['x'], 'um.txt'));
  vault.deleteForever(note.id);
  a.append(note.id, [reference]);
  const b = createAttachmentStore(account, new Vault(account, null, storage));
  const stop = b.onRecovery(vi.fn());
  const recovered = a.recover();
  expect(recovered?.content).toBe(reference);
  expect(b.recover()).toBeNull();
  expect(new Vault(account, null, storage).getSnapshot().notes).toEqual({ [recovered!.id]: recovered });
  stop();
});

it('recusa bytes divergentes após queda e não oferece um arquivo sem confirmação', async () => {
  const vault = new Vault(account, null, storage);
  const store = createAttachmentStore(account, vault);
  const note = vault.createNote({ title: 'Arquivo divergente' });
  const gate = delayReply();
  const offer = vi.fn();
  const stop = store.onRecovery(offer);
  const upload = store.transfer(note.id, new File(['a'], 'um.txt'));
  await gate.written;
  const [key] = objects.keys();
  vault.deleteForever(note.id);
  objects.set(key, new Blob(['b']));
  gate.release();
  await expect(upload).rejects.toThrow('Resposta perdida');
  expect(await objects.get(key)?.text()).toBe('b');
  expect(offer).not.toHaveBeenCalled();
  expect(store.recover()).toBeNull();
  stop();
});

it('mantém a recuperação em memória se o navegador negar a gravação do vínculo', async () => {
  vi.stubGlobal('localStorage', { ...storage, setItem: () => { throw new Error('Sem espaço'); } });
  const vault = new Vault(account, null, storage);
  const store = createAttachmentStore(account, vault);
  const offer = vi.fn();
  const stop = store.onRecovery(offer);
  const note = vault.createNote({ title: 'Espaço indisponível' });
  const file = new File(['x'], 'um.txt');
  const gate = delayReply();
  const upload = store.transfer(note.id, file);
  await gate.written;
  vault.deleteForever(note.id);
  gate.release();
  const { reference } = await upload;
  expect([...cache.values()]).not.toContain(reference);
  expect(offer.mock.calls).toEqual([[true]]);
  expect(store.recover()?.content).toBe(reference);
  expect(store.recover()).toBeNull();
  stop();
});

it('não descarta a pendência por causa de um trecho Markdown incompleto', async () => {
  const vault = new Vault(account, null, storage);
  const store = createAttachmentStore(account, vault);
  const source = vault.createNote({ title: 'Origem' });
  const file = await store.transfer(source.id, new File(['x'], 'amostra.txt'));
  vault.createNote({ title: 'Trecho incompleto', content: '](nexo-file:' + file.path + ')' });
  vault.deleteForever(source.id);
  store.append(source.id, [file.reference]);
  expect(store.recover()?.content).toBe(file.reference);
});

it('aguarda a leitura inicial, o aceite da pessoa e a confirmação da fila antes de liberar a pendência', async () => {
  const local = new Vault(account, null, storage);
  const source = local.createNote({ title: 'Origem' });
  const store = createAttachmentStore(account, local);
  const file = await store.transfer(source.id, new File(['x'], 'conta.txt'));
  local.deleteForever(source.id);
  store.append(source.id, [file.reference]);
  const backend: Backend = {
    list: async () => ({ notes: [], folders: [] }),
    insert: vi.fn(async note => ({ ok: true as const, note })),
    get: vi.fn(), remove: vi.fn(), update: vi.fn(), addFolder: vi.fn(), delFolder: vi.fn(),
  };
  const vault = new Vault(account, backend, storage);
  const resumed = createAttachmentStore(account, vault);
  const offer = vi.fn();
  const stop = resumed.onRecovery(offer);
  expect(offer).not.toHaveBeenCalled();
  expect(resumed.recover()).toBeNull();
  await vault.pull();
  expect(offer.mock.calls).toEqual([[true]]);
  expect(vault.getSnapshot().queue).toEqual([]);
  const recovered = resumed.recover();
  expect(vault.getSnapshot().queue).toEqual([{ kind: 'create', note: recovered }]);
  expect(backend.insert).not.toHaveBeenCalled();
  expect([...cache.values()]).toContain(file.reference);
  expect(resumed.recover()).toBeNull();
  await vault.flush();
  expect(backend.insert).toHaveBeenCalledTimes(1);
  expect(backend.remove).not.toHaveBeenCalled();
  expect([...cache.values()]).not.toContain(file.reference);
  expect(objects.size).toBe(1);
  stop();
});

it('repete o caso na demonstração com a transação local suspensa e dois envios iguais', async () => {
  const vault = new Vault('demo', null, storage);
  const store = createAttachmentStore('demo', vault);
  const gate = delayReply();
  const files = new Map<string, File>();
  // Só as operações usadas pelo repositório. O sucesso ocorre ao concluir a transação.
  vi.stubGlobal('indexedDB', {
    open(name: string) {
      expect(name).toBe('nexo-demo-attachments');
      const request = {
        onsuccess: () => {},
        result: {
          close() {},
          transaction() {
            const tx = {
              oncomplete: () => {},
              objectStore: () => ({
                put(file: File, key: string) {
                  files.set(key, file);
                  void Promise.resolve(waitForReply()).then(() => tx.oncomplete());
                  return { result: key };
                },
                get(key: string) {
                  queueMicrotask(() => tx.oncomplete());
                  return { result: files.get(key) };
                },
              }),
            };
            return tx;
          },
        },
      };
      queueMicrotask(() => request.onsuccess());
      return request;
    },
  });
  const note = vault.createNote({ title: 'Nota local' });
  const file = new File(['local'], 'um.txt');
  const uploads = Promise.all([store.transfer(note.id, file), store.transfer(note.id, file)]);
  await gate.written;
  vault.deleteForever(note.id);
  gate.release();
  const [first, second] = await uploads;
  expect(first).toEqual(second);
  expect([...files.keys()]).toEqual(['demo/' + first.path]);
  expect(store.recover()?.content).toBe(first.reference);
  expect(store.recover()).toBeNull();
  expect(await (await store.read(first.path)).text()).toBe('local');
  expect(objects.size).toBe(0);
});

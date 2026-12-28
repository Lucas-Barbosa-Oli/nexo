import { createAccountClient } from '../integrations/supabase/client';
import type { Vault } from './vault';

export const MAX_ATTACHMENT_BYTES = 20 * 1024 * 1024;
const bucketName = 'note-attachments';
const rasterTypes = new Set(['image/png', 'image/jpeg', 'image/webp', 'image/gif', 'image/avif', 'image/bmp']);
const uuid = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';
const referencePattern = new RegExp(`^(!?)\\[((?:\\\\.|[^\\]\\\\\\n])*)\\]\\(nexo-file:(${uuid}/${uuid})\\)$`, 'i');

export function isRasterImage(type: string) {
  return rasterTypes.has(type.toLowerCase());
}

export function makeAttachmentReference(noteId: string, id: string, file: File) {
  const name = (file.name || 'Imagem colada').replace(/[\r\n\t]+/g, ' ').replace(/[\\[\]]/g, '\\$&');
  return `${isRasterImage(file.type) ? '!' : ''}[${name}](nexo-file:${noteId}/${id})`;
}

export function parseAttachmentReference(text: string) {
  const match = referencePattern.exec(text);
  if (!match) return null;
  return {
    inline: Boolean(match[1]),
    name: match[2].replace(/\\([\\[\]])/g, '$1'),
    path: match[3].toLowerCase(),
  };
}

export function attachmentInsertion(document: string, at: number, references: string[]) {
  const before = document.slice(0, at);
  const after = document.slice(at);
  const leading = !before || before.endsWith('\n\n') ? '' : before.endsWith('\n') ? '\n' : '\n\n';
  const trailing = after.startsWith('\n\n') ? '' : after.startsWith('\n') ? '\n' : '\n\n';
  return leading + references.join('\n\n') + trailing;
}

export type AttachmentStore = ReturnType<typeof createAttachmentStore>;

export function createAttachmentStore(scope: string, vault?: Vault) {
  if (vault && vault.scope !== scope) throw new Error('O anexo pertence a outro espaço.');
  const client = scope === 'demo' ? null : createAccountClient(scope);
  const bucket = client?.storage.from(bucketName);
  const recovery = attachmentRecovery(scope, vault);
  const validPath = new RegExp('^' + uuid + '/' + uuid + '$', 'i');
  function scoped(path:string) {
    if (!validPath.test(path)) throw new Error('Referência de anexo inválida.');
    return scope + '/' + path;
  }
  async function read(path: string, signal?: AbortSignal): Promise<Blob> {
    signal?.throwIfAborted();
    if (!bucket) {
      const content = await localFile<Blob | undefined>('readonly', store => store.get(scoped(path)));
      signal?.throwIfAborted();
      if (!content) throw new Error('Arquivo indisponível neste navegador.');
      return content;
    }
    const {data,error} = await bucket.download(scoped(path));
    signal?.throwIfAborted();
    if (error || !data) throw error ?? new Error('O arquivo não foi encontrado.');
    return data;
  }
  // A mesma conta, nota, nome e conteúdo produzem o mesmo caminho após uma reconexão.
  const inflight = new Map<string,Promise<void>>();
  async function ensure(path:string,file:File){
    if (!bucket) {
      await localFile('readwrite', store => store.put(file, scoped(path)));
      return;
    }
    try {
      const {error} = await bucket.upload(scoped(path),file,{upsert:false,cacheControl:'0'});
      if (error) throw error;
    } catch (unknown) {
      // Falha de transporte ou repetição. Só aceitar se o objeto completo for o mesmo.
      const saved=await read(path);
      if (!await sameFile(saved,file)) throw unknown;
    }
  }
  return {
    read,
    ...recovery,
    async transfer(noteId:string,file:File) {
      if (file.size>MAX_ATTACHMENT_BYTES) throw new Error('O anexo excede o limite de tamanho.');
      const id=await attachmentId(scope,noteId,file);
      const path=noteId+'/'+id;
      let task=inflight.get(path);
      if(!task){
        task=ensure(path,file);
        inflight.set(path,task);
      }
      try {
        await task;
        const reference = makeAttachmentReference(noteId, id, file);
        if (vault && !vault.getSnapshot().notes[noteId]) recovery.append(noteId, [reference]);
        return {path, reference};
      } finally {
        if(inflight.get(path)===task)inflight.delete(path);
      }
    },
  };
}

// Um caminho pode estar em várias notas. A ausência do destino nunca autoriza apagar o objeto.
function attachmentRecovery(scope: string, vault?: Vault) {
  const prefix = 'nexo:attachment-recovery:v1:' + scope + ':';
  const pending = new Map<string, { ref: string; stored: boolean }>();
  const link = new RegExp('\\[(?:\\\\.|[^\\[\\]\\\\\\n])*\\]\\(nexo-file:(' + uuid + '/' + uuid + ')\\)', 'gi');
  let notify: (() => void) | undefined;

  function forgetReceipt(path: string) {
    const item = pending.get(path);
    pending.delete(path);
    if (!item?.stored) return;
    try {
      if (localStorage.getItem(prefix + path) === item.ref) localStorage.removeItem(prefix + path);
    } catch { /* A nota protege a referência na reabertura. */ }
  }

  function available(recheck = false) {
    const free = new Map<string, string>();
    if (!pending.size || !vault?.getSnapshot().hydrated) return free;
    for (const [path, item] of pending) {
      if (recheck && item.stored) {
        try {
          // Outra aba pode ter concluído a recuperação antes do clique.
          if (localStorage.getItem(prefix + path) !== item.ref) {
            pending.delete(path);
            continue;
          }
        } catch { /* Manter a referência em memória. */ }
      }
      free.set(path, item.ref);
    }
    const { notes, queue, conflicts, status } = vault.getSnapshot();
    const stable = (status === 'demo' || status === 'saved') && !queue.length && !conflicts.length;
    function protect(content?: string, linked = false) {
      if (!content || !free.size) return;
      for (const match of content.matchAll(link)) {
        const path = match[1].toLowerCase();
        if (free.delete(path) && linked) forgetReceipt(path);
      }
    }
    for (const note of Object.values(notes)) protect(note.content, stable); // Inclui a lixeira.
    for (const op of queue) {
      if (op.kind === 'create') protect(op.note.content);
      if (op.kind === 'update') protect(op.fields.content);
    }
    for (const conflict of conflicts) {
      protect(conflict.local.content);
      protect(conflict.server?.content);
    }
    return free;
  }

  function append(noteId: string, references: string[]) {
    if (!vault) return false;
    const refs = new Map<string, string>();
    for (const ref of references) {
      const path = parseAttachmentReference(ref)?.path;
      if (path?.startsWith(noteId.toLowerCase() + '/') && !refs.has(path)) refs.set(path, ref);
    }
    const target = vault.getSnapshot().notes[noteId];
    if (target?.kind === 'note') {
      const { content } = target;
      const additions = missingReferences(content, [...refs.values()]);
      if (additions.length) {
        vault.updateNote(noteId, { content: content + attachmentInsertion(content, content.length, additions) });
      }
      return true;
    }
    // Uma chave por objeto. Não copiar bytes, texto da nota ou uma URL de acesso.
    for (const [path, ref] of refs) {
      if (pending.has(path)) continue;
      let stored = false;
      try {
        localStorage.setItem(prefix + path, ref);
        stored = true;
      } catch { /* Recuperação nesta sessão. */ }
      pending.set(path, { ref, stored });
    }
    notify?.();
    return false;
  }

  function onRecovery(listener: (visible: boolean) => void) {
    if (!vault) return () => {};
    try {
      for (let i = 0; i < localStorage.length; i++) {
        const key = localStorage.key(i);
        if (!key?.startsWith(prefix)) continue;
        const ref = localStorage.getItem(key);
        const parsed = ref && parseAttachmentReference(ref);
        if (parsed && key === prefix + parsed.path) pending.set(parsed.path, { ref, stored: true });
      }
    } catch { /* A memória continua disponível se o navegador recusar o armazenamento. */ }
    let visible = false;
    notify = () => {
      if (!pending.size && !visible) return;
      const next = available().size > 0;
      if (next === visible) return;
      visible = next;
      listener(visible);
    };
    const stop = vault.subscribe(() => {
      if (!pending.size && !visible) return;
      // O Vault publica a nota e logo depois enfileira a escrita. Conferir o estado final.
      if (vault.getSnapshot().status === 'saved') queueMicrotask(() => notify?.());
      else notify?.();
    });
    notify();
    return () => { stop(); notify = undefined; };
  }

  function recover() {
    const refs = available(true); // O vínculo pode ter chegado enquanto o aviso estava aberto.
    if (!vault || !refs.size) {
      notify?.();
      return null;
    }
    const note = vault.createNote({ title: 'Anexos recuperados', content: [...refs.values()].join('\n\n') });
    if (vault.getSnapshot().status === 'demo') {
      for (const path of refs.keys()) forgetReceipt(path);
    }
    return note;
  }

  return { append, onRecovery, recover };
}

async function sameFile(a:Blob,b:Blob){
  if(a.size!==b.size)return false;
  const x=new Uint8Array(await a.arrayBuffer());
  const y=new Uint8Array(await b.arrayBuffer());
  return x.every((value,i)=>value===y[i]);
}

async function attachmentId(scope:string,noteId:string,file:File){
  const prefix=JSON.stringify(['nexo-1',scope,noteId,file.name,file.type,file.size]);
  const digest=await crypto.subtle.digest('SHA-256',await new Blob([prefix,file]).arrayBuffer());
  const bytes=new Uint8Array(digest,0,16);
  bytes[6]=(bytes[6]&15)|128;
  bytes[8]=(bytes[8]&63)|128;
  const s=Array.from(bytes,b=>b.toString(16).padStart(2,'0')).join('');
  return [s.slice(0,8),s.slice(8,12),s.slice(12,16),s.slice(16,20),s.slice(20)].join('-');
}

export function missingReferences(content:string, refs:string[]){
  const links=new Set(content.split('\n').map(line=>parseAttachmentReference(line.trim())?.path).filter(Boolean));
  return refs.filter(ref=>{
    const info=parseAttachmentReference(ref);
    if(!info||links.has(info.path))return false;
    links.add(info.path);
    return true;
  });
}

function localFile<T>(mode: IDBTransactionMode, operate: (store: IDBObjectStore) => IDBRequest<T>) {
  return new Promise<T>((resolve, reject) => {
    const request = indexedDB.open('nexo-demo-attachments', 1);
    request.onupgradeneeded = () => request.result.createObjectStore('files');
    request.onerror = () => reject(request.error);
    request.onsuccess = () => {
      const database = request.result;
      const transaction = database.transaction('files', mode);
      const operation = operate(transaction.objectStore('files'));
      transaction.oncomplete = () => {
        database.close();
        resolve(operation.result);
      };
      transaction.onabort = () => {
        database.close();
        reject(transaction.error ?? new Error('O armazenamento do navegador recusou o arquivo.'));
      };
    };
  });
}

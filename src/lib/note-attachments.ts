import { createAccountClient } from '../integrations/supabase/client';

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

export function createAttachmentStore(scope: string) {
  const client = scope === 'demo' ? null : createAccountClient(scope);
  const bucket = client?.storage.from(bucketName);
  const scoped = (path: string) => scope + '/' + path;
  return {
    async upload(path: string, file: File) {
      if (!bucket) return localFile('readwrite', store => store.put(file, scoped(path)));
      const { error } = await bucket.upload(scoped(path), file, { upsert: false, cacheControl: '0' });
      if (error) throw error;
    },
    async read(path: string, signal?: AbortSignal): Promise<Blob> {
      if (!bucket) {
        const file = await localFile<Blob | undefined>('readonly', store => store.get(scoped(path)));
        if (!file) throw new Error('Arquivo indisponível neste navegador.');
        return file;
      }
      signal?.throwIfAborted();
      const { data, error } = await bucket.download(scoped(path));
      signal?.throwIfAborted();
      if (error) throw error;
      return data;
    },
    async discard(paths: string[]) {
      if (!paths.length) return;
      if (!bucket) {
        await Promise.all(paths.map(path => localFile('readwrite', store => store.delete(scoped(path)))));
        return;
      }
      const { error } = await bucket.remove(paths.map(scoped));
      if (error) throw error;
    },
  };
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

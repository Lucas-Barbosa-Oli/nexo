// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { dateKey, dateFromKey, nextMonth, monthDays, createAgendaStore } from '../lib/agenda';
import { attachmentInsertion, isRasterImage, makeAttachmentReference, parseAttachmentReference } from '../lib/note-attachments';

const note = '0397f884-1b89-4479-b3da-7ea6562a478e';
const file = '8c42385f-3844-4fea-beda-8da16cb5e610';

describe('referências da nota', () => {
  it('preserva nomes com caracteres Markdown e identifica imagens raster', () => {
    const image = new File(['png'], 'Mapa [versão 2].png', { type: 'image/png' });
    expect(parseAttachmentReference(makeAttachmentReference(note, file, image))).toEqual({
      inline: true, name: 'Mapa [versão 2].png', path: note + '/' + file,
    });
    const svg = new File(['svg'], 'Ícone.svg', { type: 'image/svg+xml' });
    expect(parseAttachmentReference(makeAttachmentReference(note, file, svg))?.inline).toBe(false);
    expect(isRasterImage('text/html')).toBe(false);
  });

  it('aceita apenas o caminho privado no formato esperado', () => {
    expect(parseAttachmentReference('![Foto](https://example.com/foto.png)')).toBeNull();
    expect(parseAttachmentReference('[Arquivo](nexo-file:../outra-conta)')).toBeNull();
  });

  it('mantém o texto seguinte e separa os anexos em linhas próprias', () => {
    expect(attachmentInsertion('Primeira linha\n\nSegunda linha', 14, ['[A]', '[B]'])).toBe('\n\n[A]\n\n[B]');
    expect(attachmentInsertion('', 0, ['[A]'])).toBe('[A]\n\n');
  });
});

describe('agenda mensal', () => {
  it('mantém a data local e cobre fevereiro bissexto e mudança de ano', () => {
    expect(dateKey(dateFromKey('2028-02-29'))).toBe('2028-02-29');
    expect(monthDays('2028-02-01').filter(Boolean)).toHaveLength(29);
    expect(monthDays('2027-02-01').filter(Boolean)).toHaveLength(28);
    expect(nextMonth('2026-12-01', 1)).toBe('2027-01-01');
  });

  it('salva, atualiza e exclui compromissos de demonstração sem duplicar IDs', async () => {
    const store = createAgendaStore('demo');
    const event = { id: file, title: 'Consulta', event_date: '2028-02-29', event_time: '14:00', description: '', completed: false };
    const signal = new AbortController().signal;
    await store.save(event);
    await store.save({ ...event, completed: true });
    expect(await store.list('2028-02-01', signal)).toEqual([{ ...event, completed: true }]);
    expect(await store.list('2028-03-01', signal)).toEqual([]);
    await store.remove(file);
    expect(await store.list('2028-02-01', signal)).toEqual([]);
  });
});

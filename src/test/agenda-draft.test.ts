import { describe, expect, it } from 'vitest';
import { extractAgendaDraft } from '../lib/agenda-draft';

const today = new Date(2026, 11, 8, 10);

describe('sugestão de compromisso em português', () => {
  it.each([
    ['Marcar reunião amanhã às 14 horas.', 'reunião', '2026-12-09', '14:00'],
    ['Consulta dia 15 às 14h', 'Consulta', '2026-12-15', '14:00'],
    ['Consulta Médica. Amanhã às 9 horas da manhã.', 'Consulta Médica', '2026-12-09', '09:00'],
    ['Entregar trabalho dia 5 de janeiro às nove e meia', 'Entregar trabalho', '2027-01-05', '09:30'],
    ['Consulta daqui a dois dias às três da tarde', 'Consulta', '2026-12-10', '15:00'],
    ['Almoço com Ana às 12 do dia 18/12', 'Almoço com Ana', '2026-12-18', '12:00'],
    ['Academia sexta-feira', 'Academia', '2026-12-11', null],
    ['Enviar orçamento às 15', 'Enviar orçamento', null, '15:00'],
  ])('interpreta %s', (transcript, title, event_date, event_time) => {
    expect(extractAgendaDraft(transcript, today)).toEqual({ transcript, title, event_date, event_time, description: '' });
  });

  it('deixa data e hora abertas quando há alternativas', () => {
    const draft = extractAgendaDraft('Comprar pão amanhã às 9 ou quinta às 12', today);
    expect(draft.event_date).toBeNull();
    expect(draft.event_time).toBeNull();
  });

  it('preserva números que fazem parte do título', () => {
    expect(extractAgendaDraft('Pagar 20 reais para Ana', today)).toMatchObject({
      title: 'Pagar 20 reais para Ana',
      event_date: null,
      event_time: null,
    });
  });
});

import { pt } from 'chrono-node';

export type AgendaAudioDraft = {
  transcript: string;
  title: string;
  event_date: string | null;
  event_time: string | null;
  description: string;
};

const SPOKEN_NUMBERS = [
  'zero', 'um', 'dois', 'três', 'quatro', 'cinco', 'seis', 'sete', 'oito', 'nove',
  'dez', 'onze', 'doze', 'treze', 'catorze', 'quinze', 'dezesseis', 'dezessete',
  'dezoito', 'dezenove', 'vinte', 'vinte e um', 'vinte e dois', 'vinte e três',
  'vinte e quatro', 'vinte e cinco', 'vinte e seis', 'vinte e sete', 'vinte e oito',
  'vinte e nove', 'trinta', 'trinta e um',
];
const numbers = new Map(SPOKEN_NUMBERS.map((word, value) => [word, value]));
numbers.set('uma', 1);
numbers.set('duas', 2);
numbers.set('tres', 3);
numbers.set('quatorze', 14);
const numeric = '([0-9]{1,3}|' + [...numbers.keys()].sort((a, b) => b.length - a.length).join('|') + ')';
const spokenDay = new RegExp('\\bdia\\s+' + numeric + '(?=\\s|[/.!,?]|$)', 'giu');
const relativeDays = new RegExp('\\b(?:daqui a|em)\\s+' + numeric + '\\s+dias?\\b', 'giu');
const spokenTime = new RegExp(
  '(^|\\s)(?:às|as|pelas)\\s+' + numeric +
  '(?=\\s|[:h.!?,]|$)(?:\\s*(?:[:h]\\s*([0-9]{1,2})|horas?\\b|h\\b)|\\s+e\\s+(meia|quinze|trinta|quarenta e cinco)\\b)?' +
  '(?:\\s+d[ae]\\s+(manhã|tarde|noite|madrugada)(?=\\s|[.!?,]|$))?',
  'giu',
);

const pad = (value: number) => String(value).padStart(2, '0');
const asNumber = (value: string) => numbers.get(value.toLowerCase()) ?? Number(value);
const asDate = (value: Date) =>
  String(value.getFullYear()).padStart(4, '0') + '-' + pad(value.getMonth() + 1) + '-' + pad(value.getDate());

function normalizeDates(text: string, today: Date): string {
  return text
    .replace(relativeDays, (match, number: string) => {
      const count = asNumber(number);
      if (count > 366) return match;
      const date = new Date(today.getFullYear(), today.getMonth(), today.getDate() + count);
      return asDate(date);
    })
    .replace(spokenDay, (match, number: string, offset: number, full: string) => {
      const day = asNumber(number);
      if (day < 1 || day > 31) return match;
      if (/^[/.]|\s+de\s+\p{L}/iu.test(full.slice(offset + match.length))) return 'dia ' + day;
      for (let offsetMonth = 0; offsetMonth < 3; offsetMonth++) {
        const date = new Date(today.getFullYear(), today.getMonth() + offsetMonth, day);
        const first = new Date(today.getFullYear(), today.getMonth() + offsetMonth, 1);
        if (date.getMonth() === first.getMonth() && asDate(date) >= asDate(today)) return asDate(date);
      }
      return match;
    });
}

function normalizeTimes(text: string): string {
  return text.replace(spokenTime, (match, prefix: string, number: string, digitMinute?: string, phraseMinute?: string, period?: string) => {
    let hour = asNumber(number);
    const minute = digitMinute ? Number(digitMinute) : phraseMinute?.toLowerCase() === 'meia' ? 30 :
      phraseMinute?.toLowerCase() === 'quarenta e cinco' ? 45 : phraseMinute ? asNumber(phraseMinute) : 0;
    if (hour > 23 || minute > 59) return match;
    if (/^(tarde|noite)$/i.test(period ?? '') && hour < 12) hour += 12;
    if (/^(manhã|madrugada)$/i.test(period ?? '') && hour === 12) hour = 0;
    return prefix + 'às ' + pad(hour) + ':' + pad(minute);
  });
}

export function extractAgendaDraft(transcript: string, referenceDate = new Date()): AgendaAudioDraft {
  const text = normalizeTimes(normalizeDates(transcript.trim().replace(/\s+/g, ' '), referenceDate));
  const matches = pt.casual.parse(text, referenceDate, { forwardDate: true });
  const dates = matches.filter(({ start }) => start.isCertain('day') || start.isCertain('weekday'));
  const times = matches.filter(({ start }) => start.isCertain('hour'));
  const days = [...new Set(dates.map(({ start }) => asDate(start.date())))];
  const hours = [...new Set(times.map(({ start }) =>
    pad(start.get('hour') ?? 0) + ':' + pad(start.get('minute') ?? 0),
  ))];

  let title = text;
  const used = [...new Set([...dates, ...times])].sort((a, b) => b.index - a.index);
  for (const match of used) {
    const before = title.slice(0, match.index)
      .replace(/\s+(?:(?:para\s+)?(?:no|do|o)\s+dia|(?:para\s+)?(?:a|na)\s+próxima|dia|para\s+[ao]|na|no|para)\s*$/iu, ' ');
    title = before + title.slice(match.index + match.text.length);
  }
  title = title
    .replace(/^(?:nexo|por favor)[, ]+/iu, '')
    .replace(/^(?:adicion\p{L}+|agend\p{L}+|marc\p{L}+|marque|anot\p{L}+|coloc\p{L}+|coloque|crie|criar)\s+(?:(?:um|uma|o|a)\s+)?(?:compromisso\s+(?:(?:na agenda|de|para)\s+)?)?/iu, '')
    .replace(/^(?:na agenda\s+que\s+)?(?:eu\s+)?tenho\s+(?:(?:um|uma)\s+)?/iu, '')
    .replace(/(?:\s+por favor)?[\s,.!?:;-]*$/iu, '')
    .replace(/^[\s,.!?:;-]+/u, '')
    .replace(/\s{2,}/g, ' ')
    .trim()
    .slice(0, 160);

  return {
    transcript: transcript.trim(),
    title,
    event_date: days.length === 1 ? days[0] : null,
    event_time: hours.length === 1 ? hours[0] : null,
    description: '',
  };
}

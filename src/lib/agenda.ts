import { createAccountClient } from '../integrations/supabase/client';

export interface AgendaEvent {
  id: string;
  title: string;
  event_date: string;
  event_time: string | null;
  description: string;
  completed: boolean;
}

export function dateKey(date: Date) {
  return [date.getFullYear().toString().padStart(4, '0'),
    (date.getMonth() + 1).toString().padStart(2, '0'),
    date.getDate().toString().padStart(2, '0')].join('-');
}

export function dateFromKey(key: string) {
  return new Date(key + 'T12:00:00');
}

export function nextMonth(month: string, difference: number) {
  const date = dateFromKey(month);
  date.setMonth(date.getMonth() + difference, 1);
  return dateKey(date);
}

export function monthDays(month: string) {
  const first = dateFromKey(month);
  first.setDate(1);
  const offset = first.getDay();
  const end = new Date(first);
  end.setMonth(first.getMonth()+1,0);
  const days = Array.from({ length: offset + end.getDate() }, (_, index) => {
    if (index < offset) return null;
    const day = new Date(first);
    day.setDate(index - offset + 1);
    return dateKey(day);
  });
  while (days.length % 7 !== 0) days.push(null);
  return days;
}

function orderEvents(a: AgendaEvent, b: AgendaEvent) {
  return a.event_date.localeCompare(b.event_date)
    || (a.event_time ?? '').localeCompare(b.event_time ?? '')
    || a.id.localeCompare(b.id);
}

export function sameCommitment(stored:AgendaEvent,requested:AgendaEvent) {
  return stored.id===requested.id && stored.event_date===requested.event_date &&
    stored.title===requested.title && stored.description===requested.description &&
    stored.completed===requested.completed && (stored.event_time?.slice(0,5)??null)===(requested.event_time?.slice(0,5)??null);
}

export function createAgendaStore(scope: string) {
  const client = scope === 'demo' ? null : createAccountClient(scope);
  const key = 'nexo:agenda:' + scope;
  const readLocal = (): AgendaEvent[] => JSON.parse(localStorage.getItem(key) || '[]');

  return {
    async list(month: string, signal: AbortSignal): Promise<AgendaEvent[]> {
      const end = month==='9999-12-01'?'9999-12-31':nextMonth(month, 1);
      if (!client) return readLocal().filter(event => event.event_date >= month && (month==='9999-12-01'?event.event_date<=end:event.event_date<end)).sort(orderEvents);

      const pageSize = 500;
      const found: AgendaEvent[] = [];
      for (let offset = 0; ; offset += pageSize) {
        const request = client.from('agenda_events')
          .select('id,title,event_date,event_time,description,completed')
          .eq('user_id', scope).gte('event_date', month);
        const {data,error} = await (month==='9999-12-01'?request.lte('event_date',end):request.lt('event_date',end))
          .order('event_date').order('event_time', { nullsFirst: true }).order('id')
          .range(offset, offset + pageSize - 1).abortSignal(signal);
        if (error) throw error;
        found.push(...data);
        if (data.length < pageSize) return found;
      }
    },
    async save(event: AgendaEvent) {
      if (!client) {
        const next = [...readLocal().filter(item => item.id !== event.id), event];
        localStorage.setItem(key, JSON.stringify(next));
        return;
      }
      // O id nasce ao abrir o editor e permanece no mesmo rascunho até confirmar.
      try {
        const { error } = await client.from('agenda_events').upsert({ ...event, user_id: scope });
        if (error) throw error;
      } catch (unknownResult) {
        const {data, error} = await client.from('agenda_events')
          .select('id,title,event_date,event_time,description,completed')
          .eq('user_id',scope).eq('id',event.id).maybeSingle();
        if (error || !data || !sameCommitment(data,event)) throw unknownResult;
      }
    },
    async remove(id: string) {
      if (!client) {
        localStorage.setItem(key, JSON.stringify(readLocal().filter(item => item.id !== id)));
        return;
      }
      const { error } = await client.from('agenda_events').delete().eq('user_id', scope).eq('id', id);
      if (error) throw error;
    },
  };
}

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
  const end = dateFromKey(nextMonth(month, 1));
  end.setDate(0);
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

export function createAgendaStore(scope: string) {
  const client = scope === 'demo' ? null : createAccountClient(scope);
  const key = 'nexo:agenda:' + scope;
  const readLocal = (): AgendaEvent[] => JSON.parse(localStorage.getItem(key) || '[]');

  return {
    async list(month: string, signal: AbortSignal): Promise<AgendaEvent[]> {
      const end = nextMonth(month, 1);
      if (!client) return readLocal().filter(event => event.event_date >= month && event.event_date < end).sort(orderEvents);

      const pageSize = 500;
      const found: AgendaEvent[] = [];
      for (let offset = 0; ; offset += pageSize) {
        const { data, error } = await client.from('agenda_events')
          .select('id,title,event_date,event_time,description,completed')
          .eq('user_id', scope).gte('event_date', month).lt('event_date', end)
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
      const { error } = await client.from('agenda_events').upsert({ ...event, user_id: scope });
      if (error) throw error;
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

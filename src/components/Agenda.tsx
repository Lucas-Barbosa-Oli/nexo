import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { CalendarDays, ChevronLeft, ChevronRight, Mic, Plus } from 'lucide-react';
import { createAgendaStore, dateFromKey, dateKey, monthDays, nextMonth, type AgendaEvent } from '../lib/agenda';
import type { AgendaAudioDraft } from '../lib/agenda-draft';
import AgendaAudio from './AgendaAudio';
import WorkspaceDialog from './WorkspaceDialog';

const fullDate = new Intl.DateTimeFormat('pt-BR', { dateStyle: 'full' });
const monthLabel = new Intl.DateTimeFormat('pt-BR', { month: 'long', year: 'numeric' });
const weekdays = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];
const startOfMonth = (key: string) => key.slice(0, 7) + '-01';

type EditState = { event: AgendaEvent; existing: boolean; transcript?: string };

function newEvent(day: string): AgendaEvent {
  return { id: crypto.randomUUID(), title: '', event_date: day, event_time: null, description: '', completed: false };
}

export default function Agenda({ scope }: { scope: string }) {
  const [store] = useState(() => createAgendaStore(scope));
  const today = dateKey(new Date());
  const [selected, setSelected] = useState(today);
  const month = startOfMonth(selected);
  const [list, setList] = useState({ month: '', events: [] as AgendaEvent[], error: '' });
  const [refresh, setRefresh] = useState(0);
  const [edit, setEdit] = useState<EditState | null>(null);
  const [mode, setMode] = useState<'month' | 'list'>('month');
  const panel = useRef<HTMLElement>(null);
  const calendar = useRef<HTMLElement>(null);
  const focusDay = (day: string) => {
    setSelected(day);
    setListActionError('');
    requestAnimationFrame(() => {
      const title = panel.current?.querySelector<HTMLElement>('h2');
      title?.focus({preventScroll:true});
      if (matchMedia('(max-width: 870px)').matches) {
        panel.current?.scrollIntoView({block:'start',behavior:'instant'});
      }
    });
  };
  const returnToMonth = () => {
    setMode('month');
    requestAnimationFrame(() => {
      const active=calendar.current?.querySelector<HTMLElement>('.agenda-day[aria-pressed=true]');
      active?.focus({preventScroll:true});
      active?.scrollIntoView({block:'center',behavior:'instant'});
    });
  };
  const [audio, setAudio] = useState(false);
  const [savingId, setSavingId] = useState('');
  const [announcement, setAnnouncement] = useState('');
  const [listActionError, setListActionError] = useState('');
  const loading = month !== list.month;

  useEffect(() => {
    const controller = new AbortController();
    void store.list(month, controller.signal).then(events => {
      if (!controller.signal.aborted) setList({ month, events, error: '' });
    }).catch(() => {
      if (!controller.signal.aborted) setList({ month, events: [], error: 'Não foi possível carregar a agenda deste mês.' });
    });
    return () => controller.abort();
  }, [store, month, refresh]);

  const byDay = useMemo(() => {
    const groups = new Map<string, AgendaEvent[]>();
    if (loading) return groups;
    for (const event of list.events) {
      const day = groups.get(event.event_date) ?? [];
      day.push(event);
      groups.set(event.event_date, day);
    }
    return groups;
  }, [list, loading]);
  const days = monthDays(month);
  const events = byDay.get(selected) ?? [];

  function moveMonth(difference: number) {
    if ((month==='0001-01-01' && difference<0)||(month==='9999-12-01' && difference>0))return;
    setListActionError('');
    const next = nextMonth(month, difference);
    const last = dateFromKey(next);
    last.setMonth(last.getMonth()+1,0);
    setSelected(next.slice(0, 8) + String(Math.min(Number(selected.slice(-2)), last.getDate())).padStart(2, '0'));
  }

  function loadAgain() {
    setList({ month: '', events: [], error: '' });
    setRefresh(value => value + 1);
  }

  function prepareAudio(draft: AgendaAudioDraft) {
    setAudio(false);
    setEdit({
      existing: false,
      transcript: draft.transcript,
      event: {
        ...newEvent(selected),
        title: draft.title.slice(0, 160),
        event_date: draft.event_date ?? '',
        event_time: draft.event_time,
        description: draft.description.slice(0, 2000),
      },
    });
  }

  async function toggle(event: AgendaEvent) {
    if (savingId) return;
    setSavingId(event.id);
    setListActionError('');
    try {
      await store.save({ ...event, completed: !event.completed });
      setAnnouncement(event.completed ? 'Compromisso reaberto.' : 'Compromisso concluído.');
      setRefresh(value => value + 1);
    } catch {
      setListActionError('A alteração não foi salva. Tente novamente.');
    } finally {
      setSavingId('');
    }
  }

  return (
    <section className="agenda-page" aria-labelledby="agenda-title">
      <header className="agenda-top">
        <div>
          <h1 id="agenda-title">Agenda</h1>
          <p>Organize os compromissos do mês.</p>
        </div>
        <div className="agenda-actions">
          <button className="secondary" type="button" onClick={() => setAudio(true)}><Mic size={17} /> Por áudio</button>
          <button className="primary" type="button" onClick={() => setEdit({ event: newEvent(selected), existing: false })}><Plus size={18} /> Novo compromisso</button>
        </div>
      </header>

      <div className="agenda-layout">
        <section ref={calendar} className="agenda-calendar" aria-labelledby="agenda-month">
          <header className="agenda-month-header">
            <h2 id="agenda-month" aria-live="polite">{monthLabel.format(dateFromKey(month))}</h2>
            <div className="agenda-month-actions">
              <button className="icon-button" type="button" aria-label="Mês anterior" disabled={month==='0001-01-01'} onClick={() => moveMonth(-1)}><ChevronLeft size={19} /></button>
              <button className="secondary" type="button" onClick={() => { setSelected(today); setListActionError(''); }}>Hoje</button>
              <button className="icon-button" type="button" aria-label="Próximo mês" disabled={month==='9999-12-01'} onClick={() => moveMonth(1)}><ChevronRight size={19} /></button>
            </div>
          </header>
          <div role="group" aria-label="Vista da agenda" className="agenda-switch">
            <button type="button" aria-pressed={mode==='month'} onClick={()=>setMode('month')}>Calendário</button>
            <button type="button" aria-pressed={mode==='list'} onClick={()=>setMode('list')}>Lista do mês</button>
          </div>
          {mode==='list' ? <div className="agenda-list-mode">
            {loading ? <p role="status">Carregando…</p> : list.error ? <p>Lista indisponível. Tente novamente abaixo.</p> :
              <>
                <p className="agenda-help">Compromissos a partir do dia {Number(selected.slice(-2))}. Toque em uma data para ver os detalhes.</p>
                {!list.events.some(x=>x.event_date>=selected) && <p>Nenhum compromisso do dia escolhido até o fim do mês.</p>}
                <ol>{[...byDay.entries()].filter(([day])=>day>=selected).map(([day,items])=>(
                  <li key={day}>
                    <button type="button" className="agenda-list-day" aria-pressed={day===selected} onClick={()=>focusDay(day)}>
                      <strong>{fullDate.format(dateFromKey(day))}</strong>
                      {items.map(item=><span key={item.id}><time>{item.event_time?.slice(0,5) || 'Dia todo'}</time>{item.completed?'✓ ':''}{item.title}</span>)}
                    </button>
                  </li>
                ))}</ol>
                {selected!==month&&<button type="button" className="secondary" onClick={()=>setSelected(month)}>Ver desde o começo do mês</button>}
              </>}
          </div> : <>
          <div className="agenda-weekdays" aria-hidden="true">{weekdays.map(day => <span key={day}>{day}</span>)}</div>
          <ol className="agenda-grid" aria-label="Dias do mês">
            {days.map((day, index) => {
              if (!day) return <li className="agenda-outside" aria-hidden="true" key={'pad-' + index} />;
              const scheduled = byDay.get(day) ?? [];
              return (
                <li key={day}>
                  <button
                    type="button"
                    className="agenda-day"
                    aria-current={day === today ? 'date' : undefined}
                    aria-pressed={day === selected}
                    aria-label={`${fullDate.format(dateFromKey(day))}${scheduled.length ? `, ${scheduled.length} ${scheduled.length === 1 ? 'compromisso' : 'compromissos'}` : ''}`}
                    onClick={() => focusDay(day)}
                  >
                    <span className="agenda-date-number">{Number(day.slice(-2))}</span>
                    {scheduled.length > 0 && <span className="agenda-day-count" aria-hidden="true">{scheduled.length}</span>}
                    {scheduled.length > 0 && <span className="agenda-day-title" aria-hidden="true">{scheduled[0].title}</span>}
                  </button>
                </li>
              );
            })}
          </ol>
          <p className="agenda-help agenda-calendar-hint">Selecione um dia para ver os compromissos.</p></>}
        </section>

        <section ref={panel} className="agenda-events" aria-labelledby="agenda-day-title">
          <header>
            <CalendarDays size={20} aria-hidden="true" />
            <h2 id="agenda-day-title" tabIndex={-1}>{fullDate.format(dateFromKey(selected))}</h2>
          </header>
          {loading ? <p className="agenda-help" role="status">Carregando compromissos…</p>
            : list.error ? <div className="agenda-message">
              <p role="alert">{list.error}</p>
              <button type="button" className="secondary" onClick={loadAgain}>Tentar novamente</button>
            </div>
              : events.length === 0 ? <div className="agenda-message">
                <p>Nenhum compromisso para este dia.</p>
                <button type="button" className="secondary" onClick={() => setEdit({ event: newEvent(selected), existing: false })}>Adicionar compromisso</button>
              </div>
                : <ul className="agenda-event-list">
                  {events.map(event => (
                    <li key={event.id} className={event.completed ? 'completed' : ''}>
                      <input
                        type="checkbox"
                        aria-label={`${event.completed ? 'Reabrir' : 'Concluir'} ${event.title}`}
                        checked={event.completed}
                        aria-disabled={Boolean(savingId)}
                        onChange={() => void toggle(event)}
                      />
                      <button type="button" className="agenda-event" aria-label={`Editar ${event.title}`} disabled={Boolean(savingId)} onClick={() => setEdit({
                        event: { ...event, event_time: event.event_time?.slice(0, 5) || null },
                        existing: true,
                      })}>
                        <small>{event.event_time?.slice(0, 5) || 'Dia todo'}</small>
                        <strong>{event.title}</strong>
                        {event.description && <span>{event.description}</span>}
                      </button>
                    </li>
                  ))}
                </ul>}
          <button type="button" className="secondary agenda-back" onClick={returnToMonth}>Voltar ao calendário</button>
          {listActionError && <p className="agenda-error" role="alert">{listActionError}</p>}
          <p className="visually-hidden" role="status">{announcement}</p>
        </section>
      </div>

      {audio && <AgendaAudio onManual={()=>{setAudio(false);setEdit({ event: newEvent(selected), existing:false })}} onDraft={prepareAudio} onClose={() => setAudio(false)} />}
      {edit && <AgendaEventEditor
        key={edit.event.id}
        draft={edit}
        onClose={() => setEdit(null)}
        onSave={async event => {
          await store.save(event);
          focusDay(event.event_date);
          setRefresh(value => value + 1);
          setAnnouncement(edit.existing ? 'Compromisso atualizado.' : 'Compromisso adicionado.');
          setEdit(null);
        }}
        onDelete={async () => {
          await store.remove(edit.event.id);
          setRefresh(value => value + 1);
          setAnnouncement('Compromisso excluído.');
          setEdit(null);
        }}
      />}
    </section>
  );
}

function AgendaEventEditor({ draft, onClose, onSave, onDelete }: {
  draft: EditState;
  onClose: () => void;
  onSave: (event: AgendaEvent) => Promise<void>;
  onDelete: () => Promise<void>;
}) {
  const [event, setEvent] = useState(draft.event);
  const [busy, setBusy] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState('');
  const change = (field: 'title' | 'event_date' | 'event_time' | 'description', value: string) => {
    setEvent(previous => ({ ...previous, [field]: field === 'event_time' && !value ? null : value }));
  };

  async function submit(form: FormEvent) {
    form.preventDefault();
    if (busy) return;
    if (!deleting && !event.title.trim()) {
      setError('Digite um título para o compromisso.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      if (deleting) await onDelete();
      else await onSave({ ...event, title: event.title.trim() });
    } catch {
      setError(deleting ? 'Não foi possível excluir. Tente novamente.' : 'Sem confirmação. Mantenha este formulário aberto e tente salvar novamente. O mesmo compromisso será usado.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <WorkspaceDialog
      title={deleting ? 'Excluir compromisso?' : draft.transcript ? 'Revise o compromisso' : draft.existing ? 'Editar compromisso' : 'Novo compromisso'}
      onClose={() => { if (!busy) onClose(); }}
    >
      <form className="agenda-event-form" onSubmit={submit}>
        {deleting ? <p>«{event.title}» será removido da agenda.</p> : (
          <>
            {draft.transcript && <details className="agenda-transcript">
              <summary>Ver transcrição</summary>
              <p>{draft.transcript}</p>
            </details>}
            {draft.transcript && !draft.event.event_date && <p className="agenda-help">A transcrição veio sem data. Escolha o dia para salvar.</p>}
            <label>Título<input autoFocus required maxLength={160} value={event.title} onChange={e => change('title', e.target.value)} /></label>
            <div className="agenda-form-dates">
              <label>Data<input type="date" required min="0001-01-01" max="9999-12-31" value={event.event_date} onChange={e => change('event_date', e.target.value)} /></label>
              <label>Horário (opcional)<input type="time" value={event.event_time ?? ''} onChange={e => change('event_time', e.target.value)} /></label>
            </div>
            <label>Observações (opcional)<textarea rows={3} maxLength={2000} value={event.description} onChange={e => change('description', e.target.value)} /></label>
          </>
        )}
        {error && <p className="agenda-error" role="alert">{error}</p>}
        <div className="agenda-form-actions">
          {deleting ? (
            <button type="button" className="secondary" autoFocus disabled={busy} onClick={() => setDeleting(false)}>Voltar</button>
          ) : draft.existing && (
            <button type="button" className="agenda-danger-text" disabled={busy} onClick={() => setDeleting(true)}>Excluir</button>
          )}
          <button className={deleting ? 'primary agenda-danger' : 'primary'} type="submit" disabled={busy}>
            {busy ? 'Aguarde…' : deleting ? 'Excluir compromisso' : 'Salvar compromisso'}
          </button>
        </div>
      </form>
    </WorkspaceDialog>
  );
}

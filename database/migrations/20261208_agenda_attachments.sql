create table public.agenda_events (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  title text not null check (length(title) <= 160 and length(btrim(title)) >= 1),
  event_date date not null check (event_date between date '0001-01-01' and date '9999-12-31'),
  event_time time without time zone check (event_time < time '24:00'),
  description text not null default '' check (length(description) <= 2000),
  completed boolean not null default false
);

create index agenda_events_owner_date on public.agenda_events(user_id, event_date, event_time, id);

alter table public.agenda_events enable row level security;
revoke all on public.agenda_events from public, anon, authenticated;
grant select, insert, update, delete on public.agenda_events to authenticated;

create policy agenda_events_owner on public.agenda_events
  for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

insert into storage.buckets (id, name, public, file_size_limit)
values ('note-attachments', 'note-attachments', false, 20971520);

create policy note_attachments_select on storage.objects
  for select to authenticated
  using (
    bucket_id = 'note-attachments'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );

create policy note_attachments_insert on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'note-attachments'
    and (storage.foldername(name))[1] = (select auth.uid())::text
    and name ~ '^[0-9a-f-]{36}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
  );

create policy note_attachments_delete on storage.objects
  for delete to authenticated
  using (
    bucket_id = 'note-attachments'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );

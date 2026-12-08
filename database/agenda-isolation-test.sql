-- Run as a database administrator after applying the agenda migration.
-- Both accounts and their events exist only inside this transaction.
begin;
select set_config('nexo.agenda_test_a', gen_random_uuid()::text, true),
       set_config('nexo.agenda_test_b', gen_random_uuid()::text, true),
       set_config('nexo.agenda_event_a', gen_random_uuid()::text, true),
       set_config('nexo.agenda_path_a', gen_random_uuid()::text || '/' || gen_random_uuid()::text, true);

insert into auth.users(id) values
  (current_setting('nexo.agenda_test_a')::uuid),
  (current_setting('nexo.agenda_test_b')::uuid);

set local role authenticated;
select set_config('request.jwt.claims', json_build_object('sub', current_setting('nexo.agenda_test_a'), 'role', 'authenticated')::text, true);

insert into public.agenda_events(id, title, event_date, event_time)
values (current_setting('nexo.agenda_event_a')::uuid, 'Revisar texto', '2026-12-15', '14:00');

insert into public.agenda_events(id, title, event_date, event_time)
values (current_setting('nexo.agenda_event_a')::uuid, 'Revisar texto', '2026-12-15', '14:00')
on conflict (id) do nothing;

do $$
begin
  update public.agenda_events set completed = true where id = current_setting('nexo.agenda_event_a')::uuid;
  if not found or (select count(*) from public.agenda_events where event_date = '2026-12-15' and completed) <> 1 then
    raise exception 'O dono não conseguiu consultar ou concluir o compromisso';
  end if;

  begin
    perform storage.can_insert_object('note-attachments', auth.uid()::text || '/' || current_setting('nexo.agenda_path_a'), auth.uid(), '{}'::jsonb);
    raise exception 'O teste de upload não retornou o resultado esperado';
  exception when sqlstate 'PT200' then null;
  end;

  begin
    perform storage.can_insert_object('note-attachments', auth.uid()::text || '/arquivo-solto', auth.uid(), '{}'::jsonb);
    raise exception 'Upload com caminho inválido foi aceito';
  exception when insufficient_privilege then null;
  end;
end $$;

select set_config('request.jwt.claims', json_build_object('sub', current_setting('nexo.agenda_test_b'), 'role', 'authenticated')::text, true);

do $$
begin
  if exists (select 1 from public.agenda_events where id = current_setting('nexo.agenda_event_a')::uuid) then
    raise exception 'A agenda de outra conta está visível';
  end if;
  update public.agenda_events set title = 'Outro título' where id = current_setting('nexo.agenda_event_a')::uuid;
  if found then raise exception 'Uma conta alterou a agenda de outra'; end if;
  delete from public.agenda_events where id = current_setting('nexo.agenda_event_a')::uuid;
  if found then raise exception 'Uma conta excluiu um compromisso de outra'; end if;

  begin
    insert into public.agenda_events(user_id, title, event_date)
    values (current_setting('nexo.agenda_test_a')::uuid, 'Conta errada', '2026-12-15');
    raise exception 'Criação de compromisso para outra conta foi aceita';
  exception when insufficient_privilege then null;
  end;

  begin
    perform storage.can_insert_object('note-attachments', current_setting('nexo.agenda_test_a') || '/' || current_setting('nexo.agenda_path_a'), auth.uid(), '{}'::jsonb);
    raise exception 'Upload para outra conta foi aceito';
  exception when insufficient_privilege then null;
  end;
end $$;

set local role anon;
do $$
begin
  begin
    perform 1 from public.agenda_events;
    raise exception 'Acesso anônimo à agenda foi aceito';
  exception when insufficient_privilege then null;
  end;
end $$;

reset role;
select true as agenda_isolation_checks_passed;
rollback;

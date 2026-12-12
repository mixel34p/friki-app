-- Mensajes privados: caducidad de las denuncias.
-- Ejecútalo después de direct_messages_push_reports.sql. Se puede repetir.
--
-- La política de privacidad dice que las denuncias se conservan tres semanas. Aquí se cumple: pasado ese
-- plazo se borran con los mensajes que llevaran adjuntos, estén revisadas o no.

begin;

create or replace function private.purge_user_reports() returns void
language sql security definer set search_path = '' as $$
  delete from public.user_reports where created_at < now() - interval '21 days';
$$;
revoke all on function private.purge_user_reports() from public, anon, authenticated;

-- Sin pg_cron: se limpia cada vez que entra una denuncia.
create or replace function private.purge_user_reports_on_insert() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  perform private.purge_user_reports();
  return null;
end $$;
revoke all on function private.purge_user_reports_on_insert() from public, anon, authenticated;
drop trigger if exists purge_old_user_reports on public.user_reports;
create trigger purge_old_user_reports after insert on public.user_reports
  for each statement execute function private.purge_user_reports_on_insert();

-- Con pg_cron (Database > Extensions): además, una vez al día.
do $$
begin
  if exists (select 1 from pg_catalog.pg_extension where extname = 'pg_cron') then
    execute $job$select cron.schedule('purge-user-reports', '17 4 * * *', 'select private.purge_user_reports()')$job$;
  end if;
end $$;

select private.purge_user_reports();

commit;

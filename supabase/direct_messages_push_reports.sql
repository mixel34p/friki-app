-- Mensajes privados: notificaciones push, denuncias y desbloquear.
-- Ejecutar DESPUÉS de direct_messages.sql y de native_push_rich.sql. Se puede repetir sin perder datos.
-- Después, desplegar la función: supabase functions deploy send-push
--
-- El push no lleva el texto: el servidor no puede leerlo. Dice quién escribe y en qué chat.

begin;

-- ── Denuncias ──────────────────────────────────────────────────────────────
-- evidence: mensajes que la persona ha decidido adjuntar, ya descifrados en su dispositivo. El servidor no puede
-- comprobar que sean auténticos. Si alguien borra su cuenta, la denuncia se conserva sin el vínculo.
create table if not exists public.user_reports (
  id uuid primary key default gen_random_uuid(),
  reporter_id uuid references auth.users(id) on delete set null,
  reported_id uuid references auth.users(id) on delete set null,
  conversation_id uuid,
  reason text not null check (reason in ('spam', 'harassment', 'hate', 'sexual', 'minor_safety', 'impersonation', 'other')),
  details text not null default '' check (length(details) <= 1000),
  evidence jsonb not null default '[]'::jsonb check (jsonb_typeof(evidence) = 'array' and pg_column_size(evidence) <= 65536),
  status text not null default 'open' check (status in ('open', 'reviewed', 'dismissed')),
  created_at timestamptz not null default now()
);
create index if not exists user_reports_status_idx on public.user_reports (status, created_at desc);
create index if not exists user_reports_reporter_idx on public.user_reports (reporter_id, created_at desc);
alter table public.user_reports enable row level security;
-- Sin políticas: solo se leen desde el panel de Supabase.
revoke all on public.user_reports from public, anon, authenticated;

create or replace function public.dm_report(p_conversation uuid, p_reason text, p_details text default '', p_evidence jsonb default '[]'::jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare v_me uuid := private.dm_uid(); v_peer uuid;
begin
  if not exists (select 1 from public.conversation_members where conversation_id = p_conversation and user_id = v_me) then raise exception 'dm:not_found'; end if;
  v_peer := private.dm_peer(p_conversation, v_me);
  if v_peer is null then raise exception 'dm:not_found'; end if;
  if (select count(*) from public.user_reports where reporter_id = v_me and created_at > now() - interval '1 day') >= 10 then raise exception 'dm:rate_limited'; end if;
  insert into public.user_reports (reporter_id, reported_id, conversation_id, reason, details, evidence)
  values (v_me, v_peer, p_conversation, p_reason, left(coalesce(p_details, ''), 1000), coalesce(p_evidence, '[]'::jsonb));
end $$;

create or replace function public.dm_unblock(p_conversation uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_me uuid := private.dm_uid();
begin
  delete from public.user_blocks where blocker_id = v_me and blocked_id = private.dm_peer(p_conversation, v_me);
  perform private.dm_notify(v_me, 'chat', jsonb_build_object('conversation_id', p_conversation));
  return private.dm_chat_json(p_conversation, v_me);
end $$;

-- ── Push ───────────────────────────────────────────────────────────────────
-- Los trabajos de entrega sirven ahora para notificaciones O para mensajes.
alter table private.push_delivery_jobs alter column notification_id drop not null;
alter table private.push_delivery_jobs add column if not exists message_id uuid;
alter table private.push_delivery_jobs add column if not exists recipient_id uuid;

create or replace function private.queue_direct_message_push() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_recipient uuid;
  v_job_id uuid := gen_random_uuid();
  v_token text := encode(extensions.gen_random_bytes(32), 'hex');
begin
  -- Nada si lo tiene silenciado, si rechazó la solicitud o si no tiene ningún dispositivo con avisos.
  select m.user_id into v_recipient from public.conversation_members m
  where m.conversation_id = new.conversation_id and m.user_id <> new.sender_id and m.state <> 'rejected'
    and (m.muted_until is null or m.muted_until <= now())
    and (exists (select 1 from public.push_subscriptions s where s.user_id = m.user_id) or exists (select 1 from public.expo_push_tokens t where t.user_id = m.user_id));
  if v_recipient is null then return new; end if;

  insert into private.push_delivery_jobs (id, message_id, recipient_id, token_hash)
  values (v_job_id, new.id, v_recipient, extensions.digest(v_token, 'sha256'));
  perform net.http_post(
    url := 'https://mzkesbzdgpregglmxyrf.supabase.co/functions/v1/send-push',
    headers := jsonb_build_object('Content-Type', 'application/json'),
    body := jsonb_build_object('job_id', v_job_id, 'token', v_token),
    timeout_milliseconds := 10000
  );
  return new;
exception when others then
  -- Un fallo del push nunca impide que el mensaje se guarde.
  raise warning 'queue_direct_message_push: %', sqlerrm;
  return new;
end $$;
revoke all on function private.queue_direct_message_push() from public, anon, authenticated;

drop trigger if exists send_push_for_direct_message on public.messages;
create trigger send_push_for_direct_message after insert on public.messages
  for each row execute function private.queue_direct_message_push();

-- Igual que en native_push_rich.sql, añadiendo los mensajes privados.
create or replace function public.consume_push_delivery_job(p_job_id uuid, p_token text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_job private.push_delivery_jobs;
  v_notification jsonb;
  v_recipient uuid;
begin
  delete from private.push_delivery_jobs as job
  where job.id = p_job_id and job.token_hash = extensions.digest(p_token, 'sha256')
  returning * into v_job;
  if v_job.id is null then return null; end if;

  if v_job.message_id is not null then
    v_recipient := v_job.recipient_id;
    select jsonb_build_object(
      'id', message.id, 'user_id', v_recipient, 'type', case when member.state = 'pending' then 'direct_message_request' else 'direct_message' end,
      'resource_id', message.conversation_id, 'resource_type', 'conversation', 'created_at', message.created_at,
      'actor_name', coalesce(actor.display_name, actor.username, 'Alguien'), 'actor_id', actor.id, 'actor_username', actor.username,
      'actor_theme_color', actor.theme_color, 'actor_avatar_url', actor.avatar_url, 'preview_image_url', null, 'resource_title', null
    ) into v_notification
    from public.messages as message
    join public.conversation_members as member on member.conversation_id = message.conversation_id and member.user_id = v_recipient
    left join public.profiles as actor on actor.id = message.sender_id
    -- Si entre tanto se ha borrado, no se avisa.
    where message.id = v_job.message_id and message.deleted_at is null and member.state <> 'rejected';
  else
    select notice.user_id, jsonb_build_object(
      'id', notice.id, 'user_id', notice.user_id, 'type', notice.type, 'resource_id', notice.resource_id, 'resource_type', notice.resource_type,
      'created_at', notice.created_at, 'actor_name', coalesce(actor.display_name, actor.username, 'Alguien'), 'actor_id', actor.id,
      'actor_username', actor.username, 'actor_theme_color', actor.theme_color, 'actor_avatar_url', actor.avatar_url,
      'preview_image_url', private.activity_preview_image(notice.resource_type, notice.resource_id),
      'resource_title', private.activity_resource_title(notice.resource_type, notice.resource_id)
    ) into v_recipient, v_notification
    from public.notifications as notice
    left join public.profiles as actor on actor.id = notice.actor_id
    where notice.id = v_job.notification_id;
  end if;
  if v_notification is null then return null; end if;

  return jsonb_build_object(
    'notification', v_notification,
    'subscriptions', coalesce((select jsonb_agg(jsonb_build_object('endpoint', s.endpoint, 'p256dh', s.p256dh, 'auth', s.auth))
      from public.push_subscriptions as s where s.user_id = v_recipient), '[]'::jsonb),
    'expo_tokens', coalesce((select jsonb_agg(d.token) from public.expo_push_tokens as d where d.user_id = v_recipient), '[]'::jsonb),
    'expo_devices', coalesce((select jsonb_agg(jsonb_build_object('token', d.token, 'platform', d.platform)) from public.expo_push_tokens as d where d.user_id = v_recipient), '[]'::jsonb),
    'vapid_private_key', (select secret.decrypted_secret from vault.decrypted_secrets as secret where secret.name = 'webpush_vapid_private' order by secret.created_at desc limit 1),
    'vapid_public_key', 'BLsU7w4IbNOle_tKobtNckRcPyOtactJChMrEjjds4RyAjRbgv7M05r_xq_pOgJsaeAI9xBLe4dDjaKEqF0QmIU',
    'vapid_subject', 'mailto:notifications@geeksphere.app'
  );
end $$;
revoke all on function public.consume_push_delivery_job(uuid, text) from public;
grant execute on function public.consume_push_delivery_job(uuid, text) to anon, authenticated;

revoke all on function public.dm_report(uuid, text, text, jsonb), public.dm_unblock(uuid) from public, anon, authenticated;
grant execute on function public.dm_report(uuid, text, text, jsonb), public.dm_unblock(uuid) to authenticated;

commit;

notify pgrst, 'reload schema';

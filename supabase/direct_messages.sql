-- Mensajes privados cifrados de extremo a extremo (base).
-- Ejecútalo una vez en el editor SQL de Supabase. Se puede volver a ejecutar sin perder datos.
--
-- El servidor solo guarda texto cifrado y claves públicas. Ningún cliente lee ni escribe estas
-- tablas directamente: todo pasa por las funciones dm_*, que usan auth.uid(). La única excepción
-- es user_blocks, que Ajustes > Bloqueados consulta con sus políticas RLS.
-- Los errores propios empiezan por «dm:» para que la app los reconozca.
--
-- Más adelante: almacén de imágenes (fase 5), push y denuncias (fase 6).

begin;

create schema if not exists private;
revoke all on schema private from public, anon, authenticated;

-- ── Tablas ─────────────────────────────────────────────────────────────────

-- Claves públicas de la cuenta (base64). La identidad firma la clave de historial y los dispositivos.
create table if not exists public.user_identities (
  user_id uuid primary key references auth.users(id) on delete cascade,
  identity_key text not null check (length(identity_key) = 44),
  history_key text not null check (length(history_key) = 44),
  history_signature text not null check (length(history_signature) = 88),
  created_at timestamptz not null default now()
);

create table if not exists public.user_devices (
  id uuid primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null check (length(name) between 1 and 60),
  platform text not null check (platform in ('web', 'android', 'ios')),
  box_key text not null check (length(box_key) = 44),
  -- Sin firma = pendiente de aprobar: ni envía ni recibe.
  signature text check (length(signature) = 88),
  identity_key text check (length(identity_key) = 44),
  link_proof text check (length(link_proof) = 44),
  link_payload text check (length(link_payload) <= 2048),
  created_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  revoked_at timestamptz,
  check ((signature is null) = (identity_key is null))
);
create index if not exists user_devices_user_idx on public.user_devices (user_id, created_at);

-- Claves de la cuenta cifradas con la frase de recuperación.
create table if not exists public.key_backups (
  user_id uuid primary key references auth.users(id) on delete cascade,
  backup jsonb not null check (jsonb_typeof(backup) = 'object' and pg_column_size(backup) <= 4096),
  updated_at timestamptz not null default now()
);

create table if not exists public.user_blocks (
  blocker_id uuid not null references public.profiles(id) on delete cascade,
  blocked_id uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (blocker_id, blocked_id),
  check (blocker_id <> blocked_id)
);
create index if not exists user_blocks_blocked_idx on public.user_blocks (blocked_id);

create table if not exists public.dm_settings (
  user_id uuid primary key references auth.users(id) on delete cascade,
  read_receipts boolean not null default true,
  typing_indicator boolean not null default true
);

create table if not exists public.conversations (
  id uuid primary key default gen_random_uuid(),
  -- 'group' más adelante. direct_key impide que dos personas tengan dos chats.
  kind text not null default 'direct' check (kind in ('direct')),
  direct_key text unique,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  last_message_at timestamptz,
  check (kind <> 'direct' or direct_key is not null)
);
create index if not exists conversations_created_by_idx on public.conversations (created_by, created_at);

create table if not exists public.conversation_members (
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  state text not null default 'active' check (state in ('active', 'pending', 'rejected')),
  unread_count integer not null default 0 check (unread_count >= 0),
  last_read_at timestamptz,
  muted_until timestamptz,
  pinned_at timestamptz,
  archived_at timestamptz,
  primary key (conversation_id, user_id)
);
create index if not exists conversation_members_user_idx on public.conversation_members (user_id);

create table if not exists public.messages (
  id uuid primary key,
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  sender_id uuid not null references auth.users(id) on delete cascade,
  sender_device_id uuid not null,
  version smallint not null,
  revision integer not null default 1,
  nonce text,
  ciphertext text,
  key_wraps jsonb,
  attachments text[] not null default '{}',
  created_at timestamptz not null,
  updated_at timestamptz not null,
  edited_at timestamptz,
  deleted_at timestamptz,
  -- Borrado = sin contenido ni claves.
  check ((deleted_at is null) = (ciphertext is not null and nonce is not null and key_wraps is not null))
);
create index if not exists messages_page_idx on public.messages (conversation_id, created_at desc, id desc);
create index if not exists messages_sync_idx on public.messages (conversation_id, updated_at);
create index if not exists messages_sender_idx on public.messages (sender_id);

create table if not exists public.message_reactions (
  message_id uuid not null references public.messages(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  nonce text not null check (length(nonce) = 32),
  ciphertext text not null check (length(ciphertext) <= 256),
  updated_at timestamptz not null default now(),
  primary key (message_id, user_id)
);

-- ── RLS: todo cerrado salvo user_blocks ────────────────────────────────────

do $$
declare v_table text;
begin
  foreach v_table in array array['user_identities', 'user_devices', 'key_backups', 'dm_settings', 'conversations', 'conversation_members', 'messages', 'message_reactions', 'user_blocks'] loop
    execute format('alter table public.%I enable row level security', v_table);
    execute format('revoke all on public.%I from public, anon, authenticated', v_table);
  end loop;
end $$;

drop policy if exists "Users can read their blocks" on public.user_blocks;
create policy "Users can read their blocks" on public.user_blocks
  for select to authenticated using (blocker_id = (select auth.uid()));
drop policy if exists "Users can block" on public.user_blocks;
create policy "Users can block" on public.user_blocks
  for insert to authenticated with check (blocker_id = (select auth.uid()));
drop policy if exists "Users can unblock" on public.user_blocks;
create policy "Users can unblock" on public.user_blocks
  for delete to authenticated using (blocker_id = (select auth.uid()));
grant select, insert, delete on public.user_blocks to authenticated;

-- ── Ayudas internas ────────────────────────────────────────────────────────

create or replace function private.dm_uid() returns uuid
language plpgsql stable set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'dm:not_authenticated'; end if;
  return auth.uid();
end $$;

create or replace function private.dm_blocked(a uuid, b uuid) returns boolean
language sql stable set search_path = '' as $$
  select exists (select 1 from public.user_blocks
    where (blocker_id = a and blocked_id = b) or (blocker_id = b and blocked_id = a));
$$;

create or replace function private.dm_mutual(a uuid, b uuid) returns boolean
language sql stable set search_path = '' as $$
  select exists (select 1 from public.follows where follower_id = a and following_id = b)
     and exists (select 1 from public.follows where follower_id = b and following_id = a);
$$;

create or replace function private.dm_peer(p_conversation uuid, p_user uuid) returns uuid
language sql stable set search_path = '' as $$
  select user_id from public.conversation_members where conversation_id = p_conversation and user_id <> p_user limit 1;
$$;

-- Aviso en tiempo real por el canal privado de una persona. Si falla, el mensaje se guarda igual.
create or replace function private.dm_notify(p_user uuid, p_event text, p_payload jsonb) returns void
language plpgsql set search_path = '' as $$
begin
  if p_user is null then return; end if;
  perform realtime.send(p_payload, p_event, 'dm:user:' || p_user::text, true);
exception when others then
  raise warning 'dm_notify: %', sqlerrm;
end $$;

create or replace function private.dm_message_json(m public.messages) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_build_object(
    'id', m.id, 'conversation_id', m.conversation_id, 'sender_id', m.sender_id, 'sender_device_id', m.sender_device_id,
    'version', m.version, 'revision', m.revision, 'nonce', m.nonce, 'ciphertext', m.ciphertext, 'key_wraps', m.key_wraps,
    'attachments', to_jsonb(m.attachments), 'created_at', m.created_at, 'updated_at', m.updated_at,
    'edited_at', m.edited_at, 'deleted_at', m.deleted_at,
    'reactions', coalesce((select jsonb_agg(jsonb_build_object('user_id', r.user_id, 'nonce', r.nonce, 'ciphertext', r.ciphertext) order by r.updated_at)
      from public.message_reactions r where r.message_id = m.id), '[]'::jsonb));
$$;

-- El mensaje tiene que llevar la clave para TODOS los dispositivos aprobados de los dos. Si falta alguno
-- (acaba de añadirse), la app actualiza la lista y lo vuelve a cifrar.
create or replace function private.dm_check_envelope(p_conversation uuid, p_user uuid, p_device uuid, p_nonce text, p_ciphertext text, p_key_wraps jsonb) returns void
language plpgsql set search_path = '' as $$
begin
  if p_nonce is null or length(p_nonce) <> 32 or p_ciphertext is null or length(p_ciphertext) not between 24 and 32768
     or p_key_wraps is null or jsonb_typeof(p_key_wraps) <> 'object' or pg_column_size(p_key_wraps) > 16384 then
    raise exception 'dm:invalid_message';
  end if;
  if not exists (
    select 1 from public.user_devices d join public.user_identities i on i.user_id = d.user_id and i.identity_key = d.identity_key
    where d.id = p_device and d.user_id = p_user and d.revoked_at is null
  ) then raise exception 'dm:device_not_approved'; end if;
  if exists (
    select 1 from public.conversation_members m
    left join public.user_identities i on i.user_id = m.user_id
    where m.conversation_id = p_conversation and (i.user_id is null or not p_key_wraps ? ('history:' || m.user_id::text))
  ) or exists (
    select 1 from public.conversation_members m
    join public.user_identities i on i.user_id = m.user_id
    join public.user_devices d on d.user_id = m.user_id and d.identity_key = i.identity_key and d.revoked_at is null
    where m.conversation_id = p_conversation and not p_key_wraps ? d.id::text
  ) then raise exception 'dm:stale_devices'; end if;
end $$;

-- Bloquea la conversación (para que dos envíos a la vez no se pisen) y comprueba que puedo escribir en ella.
create or replace function private.dm_lock_writable(p_conversation uuid, p_user uuid) returns table (peer_id uuid, peer_state text)
language plpgsql set search_path = '' as $$
declare v_state text;
begin
  perform 1 from public.conversations c where c.id = p_conversation for update;
  select m.state into v_state from public.conversation_members m where m.conversation_id = p_conversation and m.user_id = p_user;
  if v_state is null then raise exception 'dm:not_found'; end if;
  if v_state <> 'active' then raise exception 'dm:accept_first'; end if;
  select m.user_id, m.state into peer_id, peer_state from public.conversation_members m where m.conversation_id = p_conversation and m.user_id <> p_user;
  if peer_id is null or private.dm_blocked(p_user, peer_id) then raise exception 'dm:cannot_send'; end if;
  return next;
end $$;

create or replace function private.dm_add_device(p_user uuid, p_device jsonb, p_identity_key text) returns void
language plpgsql set search_path = '' as $$
begin
  if (select count(*) from public.user_devices where user_id = p_user and revoked_at is null and signature is not null) >= 10 then
    raise exception 'dm:too_many_devices';
  end if;
  -- Las solicitudes de aprobación caducan: solo se conservan las cinco últimas.
  delete from public.user_devices where user_id = p_user and signature is null
    and id not in (select id from public.user_devices where user_id = p_user and signature is null order by created_at desc limit 4);
  insert into public.user_devices (id, user_id, name, platform, box_key, signature, identity_key, link_proof)
  values ((p_device ->> 'id')::uuid, p_user, left(coalesce(nullif(trim(p_device ->> 'name'), ''), 'Dispositivo'), 60), p_device ->> 'platform',
    p_device ->> 'box_key', p_device ->> 'signature', case when p_device ->> 'signature' is not null then p_identity_key end, p_device ->> 'link_proof')
  on conflict (id) do update
    set name = excluded.name, signature = excluded.signature, identity_key = excluded.identity_key,
        link_proof = excluded.link_proof, link_payload = null, last_seen_at = now()
    -- La clave de un dispositivo no cambia nunca, y uno retirado no vuelve.
    where public.user_devices.user_id = p_user and public.user_devices.box_key = excluded.box_key and public.user_devices.revoked_at is null;
  if not found then raise exception 'dm:device_conflict'; end if;
  perform private.dm_notify(p_user, 'devices', '{}'::jsonb);
end $$;

-- ── Claves y dispositivos ──────────────────────────────────────────────────

create or replace function public.dm_my_keys() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'identity', (select jsonb_build_object('identity_key', i.identity_key, 'history_key', i.history_key, 'history_signature', i.history_signature)
      from public.user_identities i where i.user_id = private.dm_uid()),
    'devices', coalesce((select jsonb_agg(jsonb_build_object(
        'id', d.id, 'name', d.name, 'platform', d.platform, 'box_key', d.box_key, 'signature', d.signature, 'identity_key', d.identity_key,
        'link_proof', d.link_proof, 'link_payload', d.link_payload, 'created_at', d.created_at, 'last_seen_at', d.last_seen_at, 'revoked', d.revoked_at is not null
      ) order by d.created_at) from public.user_devices d where d.user_id = private.dm_uid()), '[]'::jsonb),
    'has_backup', exists (select 1 from public.key_backups b where b.user_id = private.dm_uid()));
$$;

-- p_reset: solo cuando la persona ha perdido la frase y todos sus dispositivos.
create or replace function public.dm_setup_identity(p_identity_key text, p_history_key text, p_history_signature text, p_device jsonb, p_reset boolean default false) returns void
language plpgsql security definer set search_path = '' as $$
declare v_user uuid := private.dm_uid();
begin
  if p_device ->> 'signature' is null then raise exception 'dm:invalid_device'; end if;
  if p_reset then
    delete from public.user_identities where user_id = v_user;
    delete from public.key_backups where user_id = v_user;
    delete from public.user_devices where user_id = v_user and signature is null;
    update public.user_devices set revoked_at = now() where user_id = v_user and revoked_at is null;
  end if;
  insert into public.user_identities (user_id, identity_key, history_key, history_signature)
  values (v_user, p_identity_key, p_history_key, p_history_signature) on conflict do nothing;
  if not found then raise exception 'dm:identity_exists'; end if;
  perform private.dm_add_device(v_user, p_device, p_identity_key);
end $$;

-- Con firma: dispositivo que ha recuperado las claves con la frase. Sin firma: pide aprobación.
create or replace function public.dm_add_device(p_device jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare v_user uuid := private.dm_uid(); v_identity text;
begin
  select identity_key into v_identity from public.user_identities where user_id = v_user;
  if v_identity is null then raise exception 'dm:no_identity'; end if;
  if p_device ->> 'signature' is null and p_device ->> 'link_proof' is null then raise exception 'dm:invalid_device'; end if;
  perform private.dm_add_device(v_user, p_device, v_identity);
end $$;

create or replace function public.dm_approve_device(p_device uuid, p_signature text, p_payload text) returns void
language plpgsql security definer set search_path = '' as $$
declare v_user uuid := private.dm_uid();
begin
  if p_signature is null or p_payload is null then raise exception 'dm:invalid_device'; end if;
  if (select count(*) from public.user_devices where user_id = v_user and revoked_at is null and signature is not null) >= 10 then
    raise exception 'dm:too_many_devices';
  end if;
  update public.user_devices d set signature = p_signature, identity_key = i.identity_key, link_payload = p_payload, link_proof = null
  from public.user_identities i
  where i.user_id = v_user and d.id = p_device and d.user_id = v_user and d.signature is null and d.revoked_at is null;
  if not found then raise exception 'dm:not_found'; end if;
  perform private.dm_notify(v_user, 'devices', '{}'::jsonb);
end $$;

create or replace function public.dm_finish_link(p_device uuid) returns void
language sql security definer set search_path = '' as $$
  update public.user_devices set link_payload = null where id = p_device and user_id = private.dm_uid();
$$;

create or replace function public.dm_revoke_device(p_device uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare v_user uuid := private.dm_uid();
begin
  delete from public.user_devices where id = p_device and user_id = v_user and signature is null;
  update public.user_devices set revoked_at = now(), link_payload = null where id = p_device and user_id = v_user and revoked_at is null;
  perform private.dm_notify(v_user, 'devices', '{}'::jsonb);
end $$;

create or replace function public.dm_save_backup(p_backup jsonb) returns void
language sql security definer set search_path = '' as $$
  insert into public.key_backups (user_id, backup) values (private.dm_uid(), p_backup)
  on conflict (user_id) do update set backup = excluded.backup, updated_at = now();
$$;

create or replace function public.dm_get_backup() returns jsonb
language sql stable security definer set search_path = '' as $$
  select backup from public.key_backups where user_id = private.dm_uid();
$$;

-- Claves públicas mías o de gente con la que comparto chat. Los nombres de dispositivo no salen de aquí.
create or replace function public.dm_directory(p_users uuid[]) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'user_id', i.user_id, 'identity_key', i.identity_key, 'history_key', i.history_key, 'history_signature', i.history_signature,
    'devices', coalesce((select jsonb_agg(jsonb_build_object('id', d.id, 'box_key', d.box_key, 'signature', d.signature, 'identity_key', d.identity_key,
        'created_at', d.created_at, 'revoked', d.revoked_at is not null) order by d.created_at)
      from public.user_devices d where d.user_id = i.user_id and d.signature is not null), '[]'::jsonb))), '[]'::jsonb)
  from public.user_identities i
  where i.user_id = any (p_users[1:100]) and (i.user_id = private.dm_uid() or exists (
    select 1 from public.conversation_members mine join public.conversation_members theirs using (conversation_id)
    where mine.user_id = private.dm_uid() and theirs.user_id = i.user_id));
$$;

-- ── Conversaciones ─────────────────────────────────────────────────────────

-- Una fila de la lista. Lo que la otra persona haya decidido (rechazar, silenciar…) no se revela nunca:
-- 'awaiting' vale lo mismo si la solicitud está pendiente o rechazada.
create or replace function private.dm_chat_json(p_conversation uuid, p_user uuid) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_build_object(
    'id', c.id, 'kind', c.kind, 'last_message_at', c.last_message_at,
    'state', me.state, 'unread_count', me.unread_count, 'last_read_at', me.last_read_at,
    'muted_until', me.muted_until, 'pinned_at', me.pinned_at, 'archived_at', me.archived_at,
    'awaiting', coalesce(peer.state <> 'active', false),
    'blocked_by_me', exists (select 1 from public.user_blocks b where b.blocker_id = p_user and b.blocked_id = peer.user_id),
    'peer_has_keys', exists (select 1 from public.user_identities i where i.user_id = peer.user_id),
    'peer_last_read_at', case when me.state = 'active' and peer.state = 'active' and not private.dm_blocked(p_user, peer.user_id)
        and coalesce((select s.read_receipts from public.dm_settings s where s.user_id = p_user), true)
        and coalesce((select s.read_receipts from public.dm_settings s where s.user_id = peer.user_id), true)
      then peer.last_read_at end,
    'peer', (select jsonb_build_object('id', p.id, 'username', p.username, 'display_name', p.display_name, 'avatar_url', p.avatar_url, 'theme_color', p.theme_color)
      from public.profiles p where p.id = peer.user_id),
    'last_message', (select private.dm_message_json(m) from public.messages m where m.conversation_id = c.id order by m.created_at desc, m.id desc limit 1))
  from public.conversations c
  join public.conversation_members me on me.conversation_id = c.id and me.user_id = p_user
  left join public.conversation_members peer on peer.conversation_id = c.id and peer.user_id <> p_user
  where c.id = p_conversation;
$$;

create or replace function public.dm_open(p_user uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_me uuid := private.dm_uid();
  v_key text := least(v_me::text, p_user::text) || ':' || greatest(v_me::text, p_user::text);
  v_id uuid;
  v_mutual boolean;
begin
  if p_user is null or p_user = v_me or not exists (select 1 from public.profiles where id = p_user) then raise exception 'dm:not_found'; end if;
  v_mutual := private.dm_mutual(v_me, p_user);
  select id into v_id from public.conversations where direct_key = v_key;
  if v_id is null then
    if private.dm_blocked(v_me, p_user) then raise exception 'dm:cannot_send'; end if;
    -- Freno al spam: 30 chats nuevos al día con gente que no te sigue.
    if not v_mutual and (select count(*) from public.conversations where created_by = v_me and created_at > now() - interval '1 day') >= 30 then
      raise exception 'dm:rate_limited';
    end if;
    insert into public.conversations (direct_key, created_by) values (v_key, v_me) on conflict (direct_key) do nothing returning id into v_id;
    if v_id is null then select id into v_id from public.conversations where direct_key = v_key; end if;
    insert into public.conversation_members (conversation_id, user_id, state)
    values (v_id, v_me, 'active'), (v_id, p_user, case when v_mutual then 'active' else 'pending' end) on conflict do nothing;
  elsif v_mutual then
    -- Ahora sois amigos: la solicitud ya no hace falta.
    update public.conversation_members set state = 'active' where conversation_id = v_id and state <> 'active';
  elsif not exists (select 1 from public.messages where conversation_id = v_id) then
    -- Chat abierto y nunca usado: quien escribe primero es quien hace la solicitud.
    update public.conversation_members set state = case when user_id = v_me then 'active' else 'pending' end where conversation_id = v_id;
  end if;
  return private.dm_chat_json(v_id, v_me);
end $$;

create or replace function public.dm_chat(p_conversation uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select private.dm_chat_json(p_conversation, private.dm_uid());
$$;

-- La primera página trae además todos los fijados. Con p_before, los siguientes por fecha.
create or replace function public.dm_list(p_before timestamptz default null, p_limit integer default 30) returns jsonb
language sql stable security definer set search_path = '' as $$
  with mine as (
    select c.id, c.last_message_at, me.pinned_at
    from public.conversation_members me
    join public.conversations c on c.id = me.conversation_id
    join public.conversation_members peer on peer.conversation_id = c.id and peer.user_id <> me.user_id
    where me.user_id = private.dm_uid() and me.state <> 'rejected' and c.last_message_at is not null
      and not (me.state = 'pending' and private.dm_blocked(me.user_id, peer.user_id))
  ), page as (
    (select * from mine where pinned_at is not null and p_before is null)
    union all
    (select * from mine where pinned_at is null and (p_before is null or last_message_at < p_before)
      order by last_message_at desc limit least(greatest(coalesce(p_limit, 30), 1), 50))
  )
  select coalesce(jsonb_agg(private.dm_chat_json(page.id, private.dm_uid()) order by page.pinned_at desc nulls last, page.last_message_at desc), '[]'::jsonb) from page;
$$;

create or replace function public.dm_unread() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'messages', coalesce(sum(me.unread_count) filter (where me.state = 'active' and (me.muted_until is null or me.muted_until <= now())), 0),
    'requests', count(*) filter (where me.state = 'pending'
      and not private.dm_blocked(me.user_id, private.dm_peer(me.conversation_id, me.user_id))))
  from public.conversation_members me
  where me.user_id = private.dm_uid() and me.unread_count > 0;
$$;

create or replace function public.dm_respond(p_conversation uuid, p_action text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_me uuid := private.dm_uid(); v_peer uuid := private.dm_peer(p_conversation, v_me);
begin
  if p_action not in ('accept', 'reject', 'block') then raise exception 'dm:invalid_action'; end if;
  if not exists (select 1 from public.conversation_members where conversation_id = p_conversation and user_id = v_me) then raise exception 'dm:not_found'; end if;
  if p_action = 'block' then
    insert into public.user_blocks (blocker_id, blocked_id) values (v_me, v_peer) on conflict do nothing;
  end if;
  update public.conversation_members set state = case when p_action = 'accept' then 'active' else 'rejected' end, unread_count = 0
  where conversation_id = p_conversation and user_id = v_me and state <> 'active';
  perform private.dm_notify(v_me, 'chat', jsonb_build_object('conversation_id', p_conversation));
  -- Solo se avisa si se acepta: un rechazo es silencioso.
  if p_action = 'accept' then perform private.dm_notify(v_peer, 'chat', jsonb_build_object('conversation_id', p_conversation)); end if;
  return private.dm_chat_json(p_conversation, v_me);
end $$;

-- p_prefs: { muted_until: fecha | null, pinned: bool, archived: bool }. Lo que no venga no cambia.
create or replace function public.dm_set_prefs(p_conversation uuid, p_prefs jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_me uuid := private.dm_uid();
begin
  update public.conversation_members set
    muted_until = case when p_prefs ? 'muted_until' then (p_prefs ->> 'muted_until')::timestamptz else muted_until end,
    pinned_at = case when p_prefs ? 'pinned' then case when (p_prefs ->> 'pinned')::boolean then coalesce(pinned_at, now()) end else pinned_at end,
    archived_at = case when p_prefs ? 'archived' then case when (p_prefs ->> 'archived')::boolean then coalesce(archived_at, now()) end else archived_at end
  where conversation_id = p_conversation and user_id = v_me;
  if not found then raise exception 'dm:not_found'; end if;
  perform private.dm_notify(v_me, 'chat', jsonb_build_object('conversation_id', p_conversation));
  return private.dm_chat_json(p_conversation, v_me);
end $$;

create or replace function public.dm_get_settings() returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce((select jsonb_build_object('read_receipts', read_receipts, 'typing_indicator', typing_indicator) from public.dm_settings where user_id = private.dm_uid()),
    '{"read_receipts": true, "typing_indicator": true}'::jsonb);
$$;

create or replace function public.dm_set_settings(p_read_receipts boolean, p_typing_indicator boolean) returns void
language sql security definer set search_path = '' as $$
  insert into public.dm_settings (user_id, read_receipts, typing_indicator) values (private.dm_uid(), p_read_receipts, p_typing_indicator)
  on conflict (user_id) do update set read_receipts = excluded.read_receipts, typing_indicator = excluded.typing_indicator;
$$;

-- ── Mensajes ───────────────────────────────────────────────────────────────

create or replace function public.dm_messages(p_conversation uuid, p_before timestamptz default null, p_before_id uuid default null, p_limit integer default 40) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not exists (select 1 from public.conversation_members where conversation_id = p_conversation and user_id = private.dm_uid()) then raise exception 'dm:not_found'; end if;
  return (select coalesce(jsonb_agg(private.dm_message_json(m) order by m.created_at desc, m.id desc), '[]'::jsonb) from (
    select * from public.messages where conversation_id = p_conversation
      and (p_before is null or (created_at, id) < (p_before, coalesce(p_before_id, '00000000-0000-0000-0000-000000000000'::uuid)))
    order by created_at desc, id desc limit least(greatest(coalesce(p_limit, 40), 1), 100)) m);
end $$;

-- Mensajes sueltos por id (citas que aún no están cargadas).
create or replace function public.dm_messages_by_id(p_conversation uuid, p_ids uuid[]) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not exists (select 1 from public.conversation_members where conversation_id = p_conversation and user_id = private.dm_uid()) then raise exception 'dm:not_found'; end if;
  return (select coalesce(jsonb_agg(private.dm_message_json(m)), '[]'::jsonb) from public.messages m
    where m.conversation_id = p_conversation and m.id = any (p_ids[1:100]));
end $$;

-- Al reconectar: todo lo que cambió (nuevos, editados, borrados y reacciones), de más antiguo a más reciente.
create or replace function public.dm_sync(p_conversation uuid, p_since timestamptz) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not exists (select 1 from public.conversation_members where conversation_id = p_conversation and user_id = private.dm_uid()) then raise exception 'dm:not_found'; end if;
  return (select coalesce(jsonb_agg(private.dm_message_json(m) order by m.updated_at), '[]'::jsonb) from (
    select * from public.messages where conversation_id = p_conversation and updated_at > p_since order by updated_at limit 200) m);
end $$;

create or replace function public.dm_send(p_id uuid, p_conversation uuid, p_device uuid, p_version integer, p_nonce text, p_ciphertext text, p_key_wraps jsonb, p_attachments text[] default '{}') returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_me uuid := private.dm_uid();
  v_peer uuid;
  v_peer_state text;
  v_now timestamptz;
  v_message public.messages;
  v_json jsonb;
begin
  select peer_id, peer_state into v_peer, v_peer_state from private.dm_lock_writable(p_conversation, v_me);
  -- Reintento de un envío que sí llegó: se devuelve el mismo mensaje.
  select * into v_message from public.messages where id = p_id;
  if found then
    if v_message.sender_id <> v_me or v_message.conversation_id <> p_conversation then raise exception 'dm:invalid_message'; end if;
    return private.dm_message_json(v_message);
  end if;
  if v_peer_state <> 'active' then
    if private.dm_mutual(v_me, v_peer) then
      update public.conversation_members set state = 'active' where conversation_id = p_conversation and user_id = v_peer;
      v_peer_state := 'active';
    elsif cardinality(coalesce(p_attachments, '{}')) > 0 then raise exception 'dm:request_text_only';
    elsif exists (select 1 from public.messages where conversation_id = p_conversation and sender_id = v_me) then raise exception 'dm:request_pending';
    end if;
  end if;
  if (select count(*) from public.messages where conversation_id = p_conversation and sender_id = v_me and created_at > now() - interval '1 minute') >= 60 then
    raise exception 'dm:rate_limited';
  end if;
  if cardinality(coalesce(p_attachments, '{}')) > 20 or exists (
    select 1 from unnest(coalesce(p_attachments, '{}')) path where path is null or length(path) > 200 or path not like p_conversation::text || '/%'
  ) then raise exception 'dm:invalid_message'; end if;
  perform private.dm_check_envelope(p_conversation, v_me, p_device, p_nonce, p_ciphertext, p_key_wraps);

  -- Con la conversación bloqueada, la hora siempre avanza: el orden es el mismo para los dos.
  v_now := greatest(clock_timestamp(), (select last_message_at + interval '1 microsecond' from public.conversations where id = p_conversation));
  insert into public.messages (id, conversation_id, sender_id, sender_device_id, version, nonce, ciphertext, key_wraps, attachments, created_at, updated_at)
  values (p_id, p_conversation, v_me, p_device, p_version, p_nonce, p_ciphertext, p_key_wraps, coalesce(p_attachments, '{}'), v_now, v_now)
  returning * into v_message;
  update public.conversations set last_message_at = v_now where id = p_conversation;
  update public.conversation_members set
    unread_count = case when user_id = v_me then 0 else unread_count + 1 end,
    last_read_at = case when user_id = v_me then v_now else last_read_at end,
    archived_at = null
  where conversation_id = p_conversation and (user_id = v_me or state <> 'rejected');
  update public.user_devices set last_seen_at = now() where id = p_device and last_seen_at < now() - interval '1 hour';

  v_json := private.dm_message_json(v_message);
  perform private.dm_notify(v_me, 'message', v_json);
  if v_peer_state <> 'rejected' then perform private.dm_notify(v_peer, 'message', v_json); end if;
  return v_json;
end $$;

create or replace function public.dm_edit(p_id uuid, p_device uuid, p_version integer, p_revision integer, p_nonce text, p_ciphertext text, p_key_wraps jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_me uuid := private.dm_uid(); v_message public.messages; v_peer uuid; v_peer_state text; v_json jsonb;
begin
  select * into v_message from public.messages where id = p_id and sender_id = v_me;
  if not found then raise exception 'dm:not_found'; end if;
  select peer_id, peer_state into v_peer, v_peer_state from private.dm_lock_writable(v_message.conversation_id, v_me);
  if v_peer_state <> 'active' then raise exception 'dm:request_pending'; end if;
  perform private.dm_check_envelope(v_message.conversation_id, v_me, p_device, p_nonce, p_ciphertext, p_key_wraps);
  update public.messages set sender_device_id = p_device, version = p_version, revision = p_revision, nonce = p_nonce, ciphertext = p_ciphertext,
    key_wraps = p_key_wraps, edited_at = clock_timestamp(), updated_at = clock_timestamp()
  where id = p_id and deleted_at is null and revision = p_revision - 1 returning * into v_message;
  if not found then raise exception 'dm:edit_conflict'; end if;
  v_json := private.dm_message_json(v_message);
  perform private.dm_notify(v_me, 'message', v_json);
  perform private.dm_notify(v_peer, 'message', v_json);
  return v_json;
end $$;

-- Borrar para todos. Se permite siempre con lo propio, aunque haya bloqueo o la solicitud siga pendiente.
create or replace function public.dm_delete(p_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_me uuid := private.dm_uid(); v_message public.messages; v_json jsonb;
begin
  update public.messages set nonce = null, ciphertext = null, key_wraps = null, attachments = '{}', deleted_at = clock_timestamp(), updated_at = clock_timestamp()
  where id = p_id and sender_id = v_me and deleted_at is null returning * into v_message;
  if not found then raise exception 'dm:not_found'; end if;
  delete from public.message_reactions where message_id = p_id;
  v_json := private.dm_message_json(v_message);
  perform private.dm_notify(m.user_id, 'message', v_json) from public.conversation_members m
  where m.conversation_id = v_message.conversation_id and (m.user_id = v_me or m.state <> 'rejected');
  return v_json;
end $$;

-- Una reacción por persona y mensaje. Sin contenido = quitarla.
create or replace function public.dm_react(p_message uuid, p_nonce text default null, p_ciphertext text default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_me uuid := private.dm_uid(); v_message public.messages; v_peer uuid; v_peer_state text; v_json jsonb;
begin
  select * into v_message from public.messages where id = p_message;
  if not found then raise exception 'dm:not_found'; end if;
  select peer_id, peer_state into v_peer, v_peer_state from private.dm_lock_writable(v_message.conversation_id, v_me);
  if v_peer_state <> 'active' then raise exception 'dm:request_pending'; end if;
  if p_ciphertext is null then
    delete from public.message_reactions where message_id = p_message and user_id = v_me;
  else
    insert into public.message_reactions (message_id, user_id, nonce, ciphertext) values (p_message, v_me, p_nonce, p_ciphertext)
    on conflict (message_id, user_id) do update set nonce = excluded.nonce, ciphertext = excluded.ciphertext, updated_at = now();
  end if;
  update public.messages set updated_at = clock_timestamp() where id = p_message and deleted_at is null returning * into v_message;
  if not found then raise exception 'dm:not_found'; end if;
  v_json := private.dm_message_json(v_message);
  perform private.dm_notify(v_me, 'message', v_json);
  perform private.dm_notify(v_peer, 'message', v_json);
  return v_json;
end $$;

create or replace function public.dm_mark_read(p_conversation uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare v_me uuid := private.dm_uid(); v_peer uuid; v_at timestamptz; v_visible timestamptz;
begin
  update public.conversation_members set unread_count = 0, last_read_at = clock_timestamp()
  where conversation_id = p_conversation and user_id = v_me and (unread_count > 0 or last_read_at is null) returning last_read_at into v_at;
  if v_at is null then return; end if;
  perform private.dm_notify(v_me, 'read', jsonb_build_object('conversation_id', p_conversation, 'user_id', v_me, 'at', v_at));
  -- A la otra persona solo si los dos tienen «visto» activado y el chat está aceptado.
  v_peer := private.dm_peer(p_conversation, v_me);
  v_visible := (private.dm_chat_json(p_conversation, v_peer) ->> 'peer_last_read_at')::timestamptz;
  if v_visible is not null then
    perform private.dm_notify(v_peer, 'read', jsonb_build_object('conversation_id', p_conversation, 'user_id', v_me, 'at', v_at));
  end if;
end $$;

-- ── Tiempo real ────────────────────────────────────────────────────────────

-- Canal dm:chat:<id>: solo para «escribiendo», entre dos personas que se han aceptado.
create or replace function public.dm_can_join(p_topic text) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((
    select me.state = 'active' and peer.state = 'active' and not private.dm_blocked(me.user_id, peer.user_id)
    from public.conversation_members me
    join public.conversation_members peer on peer.conversation_id = me.conversation_id and peer.user_id <> me.user_id
    where me.user_id = auth.uid()
      and me.conversation_id = case when p_topic ~ '^dm:chat:[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$' then substr(p_topic, 9)::uuid end
  ), false);
$$;

-- Cada persona escucha solo su canal; en él solo escribe la base de datos.
drop policy if exists "dm: read own channel and accepted chats" on realtime.messages;
create policy "dm: read own channel and accepted chats" on realtime.messages
  for select to authenticated using (
    extension = 'broadcast' and (
      (select realtime.topic()) = 'dm:user:' || (select auth.uid())::text
      or public.dm_can_join((select realtime.topic()))));

drop policy if exists "dm: typing in accepted chats" on realtime.messages;
create policy "dm: typing in accepted chats" on realtime.messages
  for insert to authenticated with check (extension = 'broadcast' and public.dm_can_join((select realtime.topic())));

-- ── Permisos de las funciones ──────────────────────────────────────────────

do $$
declare v_function regprocedure;
begin
  for v_function in
    select p.oid::regprocedure from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname in ('public', 'private') and p.proname like 'dm\_%'
  loop
    execute format('revoke all on function %s from public, anon, authenticated', v_function);
    if v_function::text not like 'private.%' then
      execute format('grant execute on function %s to authenticated', v_function);
    end if;
  end loop;
end $$;

commit;

notify pgrst, 'reload schema';

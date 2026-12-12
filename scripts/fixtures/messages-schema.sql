-- Lo mínimo de Supabase que necesita supabase/direct_messages.sql en un Postgres local.
create role anon; create role authenticated;
create schema auth; create schema realtime;
grant usage on schema public, auth, realtime to anon, authenticated;
create table auth.users (id uuid primary key);
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
create table public.profiles (id uuid primary key references auth.users(id) on delete cascade, username text, display_name text, avatar_url text, theme_color text);
create table public.follows (follower_id uuid, following_id uuid, primary key (follower_id, following_id));
create table realtime.messages (id bigserial primary key, topic text, extension text, payload jsonb, event text, private boolean);
alter table realtime.messages enable row level security;
grant select, insert on realtime.messages to authenticated; grant usage on sequence realtime.messages_id_seq to authenticated;
create function realtime.topic() returns text language sql stable as $$ select current_setting('realtime.topic', true) $$;
create function realtime.send(payload jsonb, event text, topic text, private boolean default true) returns void language sql as $$
  insert into realtime.messages (topic, extension, payload, event, private) values (topic, 'broadcast', payload, event, private) $$;
-- Supabase concede esto por defecto: el SQL tiene que retirarlo.
alter default privileges in schema public grant all on tables to anon, authenticated;
alter default privileges in schema public grant execute on functions to anon, authenticated;

create schema extensions; create schema net; create schema vault; create schema private;
create function extensions.digest(text, text) returns bytea language sql immutable as $$ select sha256(convert_to($1, 'utf8')) $$;
create function extensions.gen_random_bytes(integer) returns bytea language sql volatile as $$ select decode(replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''), 'hex') $$;
create table net.calls (id bigserial primary key, body jsonb);
create function net.http_post(url text, headers jsonb, body jsonb, timeout_milliseconds integer) returns bigint language sql as $$ insert into net.calls (body) values ($3) returning id $$;
create table vault.decrypted_secrets (name text, decrypted_secret text, created_at timestamptz default now());
insert into vault.decrypted_secrets (name, decrypted_secret) values ('webpush_vapid_private', 'clave-de-prueba');
create table private.push_delivery_jobs (id uuid primary key, notification_id uuid not null, token_hash bytea not null, created_at timestamptz not null default now());
create function private.activity_preview_image(text, uuid) returns text language sql as $$ select 'portada' $$;
create function private.activity_resource_title(text, uuid) returns text language sql as $$ select 'título' $$;
create table public.push_subscriptions (user_id uuid, endpoint text, p256dh text, auth text);
create table public.expo_push_tokens (token text, user_id uuid, platform text);
create table public.notifications (id uuid primary key default gen_random_uuid(), user_id uuid, actor_id uuid, type text, resource_id uuid, resource_type text, created_at timestamptz default now());

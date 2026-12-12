-- Catálogo de personajes (caché local, igual que anime / games / manga).
-- Id corto: «a123» anime, «m123» manga (id de AniList), «g123» videojuegos (IGDB, más adelante).
-- Lo leen todos; solo escribe el backend (edge function secure-sync con service_role).

create extension if not exists pg_trgm;

create table if not exists public.characters (
  id text primary key check (id ~ '^[amg][0-9]+$'),
  source text not null check (source in ('anilist', 'igdb')),
  source_id bigint not null,
  kind text not null check (kind in ('anime', 'manga', 'game')),
  name text not null,
  native_name text,
  alternative_names text[] not null default '{}',
  image_url text,
  description text,
  source_title text,
  source_work_id text,
  favourites integer not null default 0,
  synced_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  unique (source, source_id)
);

create index if not exists characters_name_trgm on public.characters using gin (name gin_trgm_ops);
create index if not exists characters_native_trgm on public.characters using gin (native_name gin_trgm_ops);
create index if not exists characters_favourites on public.characters (favourites desc);
create index if not exists characters_kind on public.characters (kind);

alter table public.characters enable row level security;
revoke all on public.characters from anon, authenticated;
grant select on public.characters to anon, authenticated;
grant all on public.characters to service_role;

drop policy if exists characters_public_read on public.characters;
create policy characters_public_read on public.characters for select to anon, authenticated using (true);

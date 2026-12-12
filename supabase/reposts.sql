-- Reposts («Compartidos»): compartir en tu perfil un post o una reseña de otra persona.
-- Ejecútalo una vez en el editor SQL de Supabase (después de posts.sql).

create table if not exists public.reposts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  post_id uuid references public.posts(id) on delete cascade,
  review_id uuid references public.library_entries(id) on delete cascade,
  created_at timestamptz not null default now(),
  -- Exactamente uno de los dos: o un post o una reseña.
  constraint reposts_one_target check ((post_id is not null)::int + (review_id is not null)::int = 1),
  constraint reposts_user_post_unique unique (user_id, post_id),
  constraint reposts_user_review_unique unique (user_id, review_id)
);

create index if not exists reposts_user_created_idx on public.reposts (user_id, created_at desc);
create index if not exists reposts_post_idx on public.reposts (post_id) where post_id is not null;
create index if not exists reposts_review_idx on public.reposts (review_id) where review_id is not null;

alter table public.reposts enable row level security;

drop policy if exists "Anyone can read reposts" on public.reposts;
create policy "Anyone can read reposts"
  on public.reposts for select
  using (true);

drop policy if exists "Users can repost as themselves" on public.reposts;
create policy "Users can repost as themselves"
  on public.reposts for insert to authenticated
  with check (auth.uid() = user_id);

drop policy if exists "Users can remove their own reposts" on public.reposts;
create policy "Users can remove their own reposts"
  on public.reposts for delete to authenticated
  using (auth.uid() = user_id);

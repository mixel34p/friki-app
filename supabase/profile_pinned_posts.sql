-- Posts fijados en el perfil: hasta 3, en orden.
alter table public.profiles
  add column if not exists pinned_post_ids uuid[] not null default '{}';

alter table public.profiles
  drop constraint if exists profiles_pinned_post_ids_max;
alter table public.profiles
  add constraint profiles_pinned_post_ids_max check (coalesce(array_length(pinned_post_ids, 1), 0) <= 3);

-- Al borrar un post, deja de estar fijado.
create or replace function public.unpin_deleted_post()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  update public.profiles
     set pinned_post_ids = array_remove(pinned_post_ids, old.id)
   where id = old.user_id
     and old.id = any(pinned_post_ids);
  return old;
end;
$$;

drop trigger if exists unpin_deleted_post on public.posts;
create trigger unpin_deleted_post
  after delete on public.posts
  for each row execute function public.unpin_deleted_post();

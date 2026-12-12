-- Listas y tierlists de personajes: permite el tipo 'character' en user_lists y list_templates.
-- Los personajes vienen de AniList (anime y manga); su id lleva la fuente delante («anilist:123»)
-- para poder sumar otras (IGDB…) más adelante, y para usarlos en el futuro fuera de las listas.
-- Ejecútalo una vez en el editor SQL de Supabase.
alter table public.user_lists drop constraint if exists user_lists_media_type_check;
alter table public.user_lists add constraint user_lists_media_type_check check (media_type in ('game','anime','manga','character'));
alter table public.list_templates drop constraint if exists list_templates_media_type_check;
alter table public.list_templates add constraint list_templates_media_type_check check (media_type in ('game','anime','manga','character'));

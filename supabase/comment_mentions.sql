-- Menciones en comentarios: si un comentario (de un post, una reseña o una lista) incluye @usuario,
-- esa persona recibe una notificación «te ha mencionado en un comentario» (en la app y por push).
-- Ejecútalo una vez en el editor SQL de Supabase. Se puede volver a ejecutar sin problema.
CREATE SCHEMA IF NOT EXISTS private;

CREATE OR REPLACE FUNCTION private.notify_comment_mentions()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
  mentioned record;
  v_resource_id uuid;
  v_resource_type text;
BEGIN
  IF TG_TABLE_NAME = 'post_comments' THEN
    v_resource_id := NEW.post_id; v_resource_type := 'post';
  ELSIF TG_TABLE_NAME = 'library_review_comments' THEN
    v_resource_id := NEW.review_entry_id; v_resource_type := 'review';
  ELSIF TG_TABLE_NAME = 'list_comments' THEN
    v_resource_id := NEW.list_id; v_resource_type := 'list';
  ELSE
    RETURN NEW;
  END IF;

  FOR mentioned IN
    SELECT DISTINCT p.id
    FROM regexp_matches(coalesce(NEW.content, ''), '(^|[^a-zA-Z0-9_@/])@([a-zA-Z0-9_]{3,20})(?![a-zA-Z0-9_])', 'g') AS matched(parts)
    JOIN public.profiles AS p ON lower(p.username) = lower(matched.parts[2])
    LIMIT 10
  LOOP
    IF mentioned.id <> NEW.user_id THEN
      INSERT INTO public.notifications (user_id, actor_id, type, resource_id, resource_type)
        VALUES (mentioned.id, NEW.user_id, 'mention_comment', v_resource_id, v_resource_type);
    END IF;
  END LOOP;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION private.notify_comment_mentions() FROM PUBLIC, anon, authenticated;

DO $$
BEGIN
  IF to_regclass('public.post_comments') IS NOT NULL THEN
    DROP TRIGGER IF EXISTS notify_comment_mentions ON public.post_comments;
    CREATE TRIGGER notify_comment_mentions AFTER INSERT ON public.post_comments
      FOR EACH ROW EXECUTE FUNCTION private.notify_comment_mentions();
  END IF;
  IF to_regclass('public.library_review_comments') IS NOT NULL THEN
    DROP TRIGGER IF EXISTS notify_comment_mentions ON public.library_review_comments;
    CREATE TRIGGER notify_comment_mentions AFTER INSERT ON public.library_review_comments
      FOR EACH ROW EXECUTE FUNCTION private.notify_comment_mentions();
  END IF;
  IF to_regclass('public.list_comments') IS NOT NULL THEN
    DROP TRIGGER IF EXISTS notify_comment_mentions ON public.list_comments;
    CREATE TRIGGER notify_comment_mentions AFTER INSERT ON public.list_comments
      FOR EACH ROW EXECUTE FUNCTION private.notify_comment_mentions();
  END IF;
END;
$$;

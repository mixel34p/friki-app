-- Notificaciones de reposts: avisa cuando alguien comparte tu publicación o tu reseña
-- (en la actividad de la app y, como cualquier notificación, también por push).
-- Ejecútalo una vez en el editor SQL de Supabase, DESPUÉS de reposts.sql.
-- Sustituye la función de notificaciones por la misma de siempre + el caso de reposts.

CREATE OR REPLACE FUNCTION public.create_activity_notification()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_recipient_id uuid;
    v_actor_id uuid;
    v_related_id uuid;
    v_related_type text;
    v_notification_type text;
BEGIN
    IF TG_TABLE_NAME = 'follows' THEN
        v_recipient_id := NEW.following_id;
        v_actor_id := NEW.follower_id;
        v_notification_type := 'follow';
        v_related_type := 'profile';
        v_related_id := NEW.following_id;
    ELSIF TG_TABLE_NAME = 'tierlist_likes' THEN
        SELECT user_id INTO v_recipient_id FROM public.tierlists WHERE id = NEW.tierlist_id;
        v_actor_id := NEW.user_id;
        v_notification_type := 'like_tierlist';
        v_related_type := 'tierlist';
        v_related_id := NEW.tierlist_id;
    ELSIF TG_TABLE_NAME IN ('review_likes', 'library_entry_likes') THEN
        SELECT user_id INTO v_recipient_id FROM public.library_entries WHERE id = NEW.entry_id;
        v_actor_id := NEW.user_id;
        v_notification_type := 'like_review';
        v_related_type := 'review';
        v_related_id := NEW.entry_id;
    ELSIF TG_TABLE_NAME = 'user_list_likes' THEN
        SELECT user_id INTO v_recipient_id FROM public.user_lists WHERE id = NEW.list_id;
        v_actor_id := NEW.user_id;
        v_notification_type := 'like_list';
        v_related_type := 'list';
        v_related_id := NEW.list_id;
    ELSIF TG_TABLE_NAME = 'library_review_comments' THEN
        SELECT user_id INTO v_recipient_id FROM public.library_entries WHERE id = NEW.review_entry_id;
        v_actor_id := NEW.user_id;
        v_notification_type := 'comment_review';
        v_related_type := 'review';
        v_related_id := NEW.review_entry_id;
    ELSIF TG_TABLE_NAME = 'post_likes' THEN
        SELECT user_id INTO v_recipient_id FROM public.posts WHERE id = NEW.post_id;
        v_actor_id := NEW.user_id;
        v_notification_type := 'like_post';
        v_related_type := 'post';
        v_related_id := NEW.post_id;
    ELSIF TG_TABLE_NAME = 'post_comments' THEN
        SELECT user_id INTO v_recipient_id FROM public.posts WHERE id = NEW.post_id;
        v_actor_id := NEW.user_id;
        v_notification_type := 'comment_post';
        v_related_type := 'post';
        v_related_id := NEW.post_id;
    ELSIF TG_TABLE_NAME = 'reposts' THEN
        -- Alguien ha compartido (reposteado) tu publicación o tu reseña.
        v_actor_id := NEW.user_id;
        IF NEW.post_id IS NOT NULL THEN
            SELECT user_id INTO v_recipient_id FROM public.posts WHERE id = NEW.post_id;
            v_notification_type := 'repost_post';
            v_related_type := 'post';
            v_related_id := NEW.post_id;
        ELSE
            SELECT user_id INTO v_recipient_id FROM public.library_entries WHERE id = NEW.review_id;
            v_notification_type := 'repost_review';
            v_related_type := 'review';
            v_related_id := NEW.review_id;
        END IF;
    ELSIF TG_TABLE_NAME = 'list_comments' THEN
        SELECT user_id INTO v_recipient_id FROM public.user_lists WHERE id = NEW.list_id;
        v_actor_id := NEW.user_id;
        v_notification_type := 'comment_list';
        v_related_type := 'list';
        v_related_id := NEW.list_id;
    ELSE
        RETURN NEW;
    END IF;

    IF v_recipient_id IS NOT NULL
       AND v_actor_id IS NOT NULL
       AND v_recipient_id <> v_actor_id THEN
        IF v_notification_type IN ('repost_post', 'repost_review') AND EXISTS (
            SELECT 1
            FROM public.notifications AS previous_repost
            WHERE previous_repost.user_id = v_recipient_id
              AND previous_repost.actor_id = v_actor_id
              AND previous_repost.type = v_notification_type
              AND previous_repost.resource_id = v_related_id
              AND previous_repost.created_at >= now() - interval '7 days'
        ) THEN
            RETURN NEW;
        END IF;

        IF v_notification_type = 'follow' AND EXISTS (
            SELECT 1
            FROM public.notifications AS previous_follow
            WHERE previous_follow.user_id = v_recipient_id
              AND previous_follow.actor_id = v_actor_id
              AND previous_follow.type = 'follow'
              AND previous_follow.created_at >= now() - interval '7 days'
        ) THEN
            RETURN NEW;
        END IF;

        INSERT INTO public.notifications (user_id, actor_id, type, resource_id, resource_type)
        VALUES (v_recipient_id, v_actor_id, v_notification_type, v_related_id, v_related_type);
    END IF;

    RETURN NEW;
END;
$$;

DO $$
BEGIN
    IF to_regclass('public.reposts') IS NOT NULL THEN
        DROP TRIGGER IF EXISTS notify_repost ON public.reposts;
        CREATE TRIGGER notify_repost AFTER INSERT ON public.reposts
            FOR EACH ROW EXECUTE FUNCTION public.create_activity_notification();
    END IF;
END;
$$;

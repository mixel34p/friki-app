-- Notificaciones push «ricas» en Android (avatar, estilo conversación, imagen grande, «Seguir también»).
-- Ejecutar DESPUÉS de native_push_tokens.sql. Solo sustituye consume_push_delivery_job: no toca tablas
-- ni datos, y la Edge Function send-push sigue funcionando igual si aún no se ha ejecutado.

-- Igual que en native_push_tokens.sql, añadiendo:
--   · 'expo_devices': token + plataforma, para mandar a Android la versión «rica» (headless).
--   · actor_id y actor_theme_color, para el botón «Seguir también» y el color de la notificación.
CREATE OR REPLACE FUNCTION public.consume_push_delivery_job(p_job_id uuid, p_token text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_notification_id uuid;
    v_payload jsonb;
BEGIN
    DELETE FROM private.push_delivery_jobs AS job
    WHERE job.id = p_job_id
      AND job.token_hash = extensions.digest(p_token, 'sha256')
    RETURNING job.notification_id INTO v_notification_id;

    IF v_notification_id IS NULL THEN
        RETURN NULL;
    END IF;

    SELECT jsonb_build_object(
        'notification', jsonb_build_object(
            'id', notice.id,
            'user_id', notice.user_id,
            'type', notice.type,
            'resource_id', notice.resource_id,
            'resource_type', notice.resource_type,
            'created_at', notice.created_at,
            'actor_name', COALESCE(actor.display_name, actor.username, 'Alguien'),
            'actor_id', actor.id,
            'actor_username', actor.username,
            'actor_theme_color', actor.theme_color,
            'actor_avatar_url', actor.avatar_url,
            'preview_image_url', private.activity_preview_image(notice.resource_type, notice.resource_id),
            'resource_title', private.activity_resource_title(notice.resource_type, notice.resource_id)
        ),
        'subscriptions', COALESCE((
            SELECT jsonb_agg(jsonb_build_object(
                'endpoint', subscription.endpoint,
                'p256dh', subscription.p256dh,
                'auth', subscription.auth
            ))
            FROM public.push_subscriptions AS subscription
            WHERE subscription.user_id = notice.user_id
        ), '[]'::jsonb),
        'expo_tokens', COALESCE((
            SELECT jsonb_agg(device.token)
            FROM public.expo_push_tokens AS device
            WHERE device.user_id = notice.user_id
        ), '[]'::jsonb),
        'expo_devices', COALESCE((
            SELECT jsonb_agg(jsonb_build_object('token', device.token, 'platform', device.platform))
            FROM public.expo_push_tokens AS device
            WHERE device.user_id = notice.user_id
        ), '[]'::jsonb),
        'vapid_private_key', (
            SELECT secret.decrypted_secret
            FROM vault.decrypted_secrets AS secret
            WHERE secret.name = 'webpush_vapid_private'
            ORDER BY secret.created_at DESC
            LIMIT 1
        ),
        'vapid_public_key', 'BLsU7w4IbNOle_tKobtNckRcPyOtactJChMrEjjds4RyAjRbgv7M05r_xq_pOgJsaeAI9xBLe4dDjaKEqF0QmIU',
        'vapid_subject', 'mailto:notifications@geeksphere.app'
    )
    INTO v_payload
    FROM public.notifications AS notice
    LEFT JOIN public.profiles AS actor ON actor.id = notice.actor_id
    WHERE notice.id = v_notification_id;

    RETURN v_payload;
END;
$$;

REVOKE ALL ON FUNCTION public.consume_push_delivery_job(uuid, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.consume_push_delivery_job(uuid, text) TO anon, authenticated;

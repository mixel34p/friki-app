-- Notificaciones push de la app nativa (Expo Push → FCM en Android / APNs en iOS).
-- Ejecutar DESPUÉS de web_push_notifications.sql. Reutiliza el mismo disparador y la misma
-- Edge Function send-push: solo añade la tabla de tokens y los incluye en el trabajo de entrega.

CREATE TABLE IF NOT EXISTS public.expo_push_tokens (
    token text PRIMARY KEY,
    user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    platform text NOT NULL DEFAULT 'android',
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS expo_push_tokens_user_idx ON public.expo_push_tokens (user_id);

ALTER TABLE public.expo_push_tokens ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users can read their expo push tokens" ON public.expo_push_tokens;
CREATE POLICY "Users can read their expo push tokens"
    ON public.expo_push_tokens FOR SELECT USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "Users can create their expo push tokens" ON public.expo_push_tokens;
CREATE POLICY "Users can create their expo push tokens"
    ON public.expo_push_tokens FOR INSERT WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "Users can update their expo push tokens" ON public.expo_push_tokens;
CREATE POLICY "Users can update their expo push tokens"
    ON public.expo_push_tokens FOR UPDATE USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "Users can delete their expo push tokens" ON public.expo_push_tokens;
CREATE POLICY "Users can delete their expo push tokens"
    ON public.expo_push_tokens FOR DELETE USING (auth.uid() = user_id);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.expo_push_tokens TO authenticated;

-- Registra el token de este móvil para la cuenta con sesión. Si el móvil estaba asociado a otra
-- cuenta (cambio de cuenta), el token pasa a esta: quien tiene el token es el propio dispositivo.
CREATE OR REPLACE FUNCTION public.register_expo_push_token(p_token text, p_platform text DEFAULT 'android')
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
    IF auth.uid() IS NULL THEN
        RAISE EXCEPTION 'not authenticated';
    END IF;
    IF p_token IS NULL OR p_token !~ '^(Expo|Exponent)PushToken\[[A-Za-z0-9_-]+\]$' THEN
        RAISE EXCEPTION 'invalid push token';
    END IF;
    INSERT INTO public.expo_push_tokens (token, user_id, platform, updated_at)
    VALUES (p_token, auth.uid(), COALESCE(p_platform, 'android'), now())
    ON CONFLICT (token) DO UPDATE
        SET user_id = auth.uid(), platform = EXCLUDED.platform, updated_at = now();
END;
$$;
REVOKE ALL ON FUNCTION public.register_expo_push_token(text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.register_expo_push_token(text, text) TO authenticated;

-- Tokens que Expo marca como DeviceNotRegistered: los borra send-push con el mismo trabajo de entrega.
CREATE OR REPLACE FUNCTION public.forget_expo_push_tokens(p_tokens text[])
RETURNS void
LANGUAGE sql
SECURITY DEFINER
SET search_path = ''
AS $$
    DELETE FROM public.expo_push_tokens WHERE token = ANY(p_tokens);
$$;
REVOKE ALL ON FUNCTION public.forget_expo_push_tokens(text[]) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.forget_expo_push_tokens(text[]) TO service_role;

-- Misma función que en web_push_notifications.sql, con los tokens nativos añadidos ('expo_tokens').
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
            'actor_username', actor.username,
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

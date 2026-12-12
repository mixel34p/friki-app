-- Biblioteca del perfil: favoritas por categoría dentro de las obras registradas.
-- · library_entries.is_favorite / favorite_position: una obra registrada puede ser favorita.
-- · Máximo 4 favoritas por categoría (anime, juego, manga) y usuario.
-- · Índices para cargar rápido «las últimas registradas» de cada categoría y las favoritas.
-- · Pasa a favoritas las obras que ya estaban en profiles.favorite_works y que el usuario tiene registradas.
-- Se puede ejecutar varias veces sin problema.

ALTER TABLE public.library_entries
    ADD COLUMN IF NOT EXISTS is_favorite boolean NOT NULL DEFAULT false,
    ADD COLUMN IF NOT EXISTS favorite_position smallint;

CREATE INDEX IF NOT EXISTS library_entries_user_type_created_idx
    ON public.library_entries (user_id, work_type, created_at DESC);

CREATE INDEX IF NOT EXISTS library_entries_user_favorites_idx
    ON public.library_entries (user_id, work_type, favorite_position)
    WHERE is_favorite;

CREATE SCHEMA IF NOT EXISTS private;

CREATE OR REPLACE FUNCTION private.enforce_library_favorite_limit()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
    IF NOT NEW.is_favorite THEN
        NEW.favorite_position := NULL;
        RETURN NEW;
    END IF;

    IF (
        SELECT count(*)
        FROM public.library_entries AS entry
        WHERE entry.user_id = NEW.user_id
          AND entry.work_type = NEW.work_type
          AND entry.is_favorite
          AND entry.id IS DISTINCT FROM NEW.id
    ) >= 4 THEN
        RAISE EXCEPTION 'Solo puedes tener 4 favoritas por categoría.'
            USING ERRCODE = 'check_violation';
    END IF;

    IF NEW.favorite_position IS NULL THEN
        NEW.favorite_position := COALESCE((
            SELECT max(entry.favorite_position) + 1
            FROM public.library_entries AS entry
            WHERE entry.user_id = NEW.user_id
              AND entry.work_type = NEW.work_type
              AND entry.is_favorite
              AND entry.id IS DISTINCT FROM NEW.id
        ), 1);
    END IF;

    RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION private.enforce_library_favorite_limit() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS enforce_library_favorite_limit ON public.library_entries;
CREATE TRIGGER enforce_library_favorite_limit
    BEFORE INSERT OR UPDATE OF is_favorite, favorite_position, work_type ON public.library_entries
    FOR EACH ROW EXECUTE FUNCTION private.enforce_library_favorite_limit();

-- Favoritos antiguos del perfil que ya están registrados → favoritas de la biblioteca (máx. 4 por categoría).
WITH old_favorites AS (
    SELECT profile.id AS user_id,
           favorite.value ->> 'id' AS work_id,
           favorite.value ->> 'type' AS work_type,
           favorite.ordinality AS position
    FROM public.profiles AS profile,
         jsonb_array_elements(COALESCE(profile.favorite_works, '[]'::jsonb)) WITH ORDINALITY AS favorite(value, ordinality)
), ranked AS (
    SELECT entry.id,
           row_number() OVER (PARTITION BY entry.user_id, entry.work_type ORDER BY old.position) AS rank
    FROM old_favorites AS old
    JOIN public.library_entries AS entry
      ON entry.user_id = old.user_id
     AND entry.work_id = old.work_id
     AND entry.work_type = old.work_type
    WHERE NOT entry.is_favorite
)
UPDATE public.library_entries AS entry
SET is_favorite = true,
    favorite_position = ranked.rank
FROM ranked
WHERE entry.id = ranked.id
  AND ranked.rank <= 4;

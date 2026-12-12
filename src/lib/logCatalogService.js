// Página /log: catálogo para registrar obras rápido (populares primero) y guardar registros.
// Compartido por la web y la app nativa (mismo archivo en src/lib y native/src/lib).
import { supabase } from './supabase'
import { compareDiscoverWorks, releaseYear } from './discoverWorksCatalog'
import { getDiscoverManga, getDiscoverWorks } from './discoverWorksService'
import { logWork } from './libraryService'
import { workAdapter } from './workAdapters'
import { normalizeCatalogWork, validateWorkIdentity } from './workTypes'
import { labelsFromRawGenres, sourceGenreFor, workCategoryLabels } from './workCategories'

export const LOG_TYPES = [
    { id: 'anime', type: 'anime', label: 'Anime' },
    { id: 'games', type: 'game', label: 'Juegos' },
    { id: 'manga', type: 'manga', label: 'Manga' },
]

export const logType = id => LOG_TYPES.find(item => item.id === id) || null
export const TYPE_LABEL = { anime: 'Anime', game: 'Juego', manga: 'Manga' }
export const POPULAR = 'populares'

// El RPC discover_manga no acepta páginas de más de 50.
const MANGA_PAGE = 48

/** Forma común de una obra para la página: { key, id, type, title, image, year }. */
export function toLogWork(type, row) {
    const work = row?.type === type && row.title ? row : normalizeCatalogWork(type, row || {})
    const image = work.image || work.image_url || work.cover_url || null
    return {
        key: `${type}:${work.id}`,
        id: String(work.id),
        type,
        title: work.title || work.name || 'Obra',
        image: bigCover(type, image),
        year: releaseYear(work) || '',
        genres: genreList(work.genres),
        // Categorías de GeekSphere (en español), las que se muestran y por las que se filtra.
        categories: workCategoryLabels(type, work.genres),
    }
}

function genreList(value) {
    if (!Array.isArray(value)) return []
    return value.map(genre => (typeof genre === 'string' ? genre : genre?.name || genre?.name_es || genre?.name_en)).filter(Boolean)
}

/** Portadas a un tamaño que se vea bien en la cuadrícula. */
function bigCover(type, url) {
    if (!url) return null
    if (type === 'game') return url.replace(/\/t_[^/]+\//, '/t_cover_big/')
    // AniList solo tiene «large» para las portadas nuevas (bx…); las antiguas solo existen en «medium».
    if (type === 'anime') return url.replace(/\/cover\/medium\/(bx\d)/, '/cover/large/$1')
    return url
}

const catalogCache = new Map()

/** Anime y juegos: el catálogo entero ordenado por popularidad (registros en la app → popularidad del catálogo). */
function sortedCatalog(type) {
    if (catalogCache.has(type)) return catalogCache.get(type)
    const request = getDiscoverWorks(type).then(works => {
        const items = [...works].sort((a, b) => compareDiscoverWorks(a, b, 'popular')).map(row => toLogWork(type, row))
        // Categorías por número de obras: las más comunes primero.
        const counts = new Map()
        items.forEach(item => item.categories.forEach(genre => counts.set(genre, (counts.get(genre) || 0) + 1)))
        const genres = [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'es')).map(([genre]) => genre)
        return { items, genres }
    })
    catalogCache.set(type, request)
    request.catch(() => catalogCache.delete(type))
    return request
}

/**
 * Catálogo de un tipo, populares primero. `genre`: una categoría (su nombre), o null/«populares» para todas.
 * Devuelve { items, genres (nombres de categoría), hasMore }; el manga va por páginas (`page`, desde 1).
 */
export async function getLogCatalog(typeId, { genre = null, page = 1, signal } = {}) {
    const descriptor = logType(typeId) || LOG_TYPES[0]
    const filter = genre && genre !== POPULAR ? genre : null
    if (descriptor.type === 'manga') {
        const result = await getDiscoverManga({ page, pageSize: MANGA_PAGE, genre: filter ? sourceGenreFor('manga', filter) : null, order: 'popular', signal })
        const items = (result.items || []).map(row => toLogWork('manga', row))
        const total = Number(result.total) || 0
        return { items, genres: labelsFromRawGenres('manga', result.genres), hasMore: total ? page * MANGA_PAGE < total : items.length === MANGA_PAGE }
    }
    const { items, genres } = await sortedCatalog(descriptor.type)
    return { items: filter ? items.filter(item => item.categories.includes(filter)) : items, genres, hasMore: false }
}

/** Búsqueda en el catálogo de un tipo. */
export async function searchLogWorks(typeId, query, { signal, limit = 30 } = {}) {
    const term = String(query || '').trim()
    if (term.length < 2) return []
    const descriptor = logType(typeId) || LOG_TYPES[0]
    const rows = await workAdapter(descriptor.type).search(term, limit, { signal })
    if (signal?.aborted) return []
    const seen = new Set()
    return (rows || []).map(row => toLogWork(descriptor.type, row)).filter(item => (seen.has(item.key) ? false : seen.add(item.key)))
}

/** Todo lo registrado por el usuario: Map('tipo:id' → entrada). */
export async function getMyLogEntries(userId) {
    const map = new Map()
    if (!userId) return map
    const { data, error } = await supabase
        .from('library_entries')
        .select('id, work_id, work_type, rating, review_text, finished_date, contains_spoiler')
        .eq('user_id', userId)
        .limit(5000)
    if (error) throw error
    ;(data || []).forEach(entry => map.set(`${entry.work_type}:${entry.work_id}`, entry))
    return map
}

/** Registra la obra si no estaba (sin tocar nada si ya estaba). Devuelve la entrada. */
export async function ensureRegistered(userId, type, workId) {
    const id = validateWorkIdentity(type, workId)
    const { data: existing, error } = await supabase
        .from('library_entries')
        .select('id, work_id, work_type, rating, review_text, finished_date, contains_spoiler')
        .eq('user_id', userId).eq('work_id', id).eq('work_type', type)
        .maybeSingle()
    if (error) throw error
    if (existing) return existing
    const { data, error: insertError } = await supabase
        .from('library_entries')
        .insert({ user_id: userId, work_id: id, work_type: type, updated_at: new Date().toISOString() })
        .select('id, work_id, work_type, rating, review_text, finished_date, contains_spoiler')
        .single()
    if (insertError) throw insertError
    return data
}

/** Guarda nota, fecha y reseña de una obra (la registra si hacía falta). */
export function saveLogDetails(userId, type, workId, { rating = null, review_text = '', finished_date = '', contains_spoiler = false } = {}) {
    return logWork(userId, String(workId), type, {
        rating: rating || null,
        review_text: String(review_text || '').trim() || null,
        finished_date: finished_date || null,
        contains_spoiler: Boolean(contains_spoiler && String(review_text || '').trim()),
    })
}

export const todayISO = () => {
    const now = new Date()
    return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`
}

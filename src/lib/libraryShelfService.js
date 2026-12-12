// Biblioteca del perfil: favoritas y obras registradas por categoría (anime, juegos, manga).
// Compartido por la web y la app nativa (mismo archivo en src/lib y native/src/lib).
import { supabase } from './supabase'
import { getWorksBatch, workBatchKey } from './workBatch'
import { workAdapter } from './workAdapters'
import { normalizeCatalogWork, validateWorkIdentity, workHref } from './workTypes'
import { normalizeSearchText } from './searchRanking'

export const LIBRARY_CATEGORIES = [
    { id: 'favorites', type: null, label: 'Favoritas', title: 'Favoritas' },
    { id: 'anime', type: 'anime', label: 'Anime', title: 'Anime' },
    { id: 'games', type: 'game', label: 'Juegos', title: 'Juegos' },
    { id: 'manga', type: 'manga', label: 'Manga', title: 'Manga' },
]

// Por defecto, de mejor a peor valoradas (las que no tienen nota, al final y de más reciente a más antigua).
export const LIBRARY_SORTS = [
    { id: 'rating', label: 'Mejor valoradas' },
    { id: 'recent', label: 'Recientes' },
    { id: 'oldest', label: 'Más antiguas' },
]

export const SHELF_SIZE = 7
export const FAVORITES_VISIBLE = 6
export const FAVORITES_PER_TYPE = 4

export const libraryCategory = id => LIBRARY_CATEGORIES.find(category => category.id === id) || null

export const entryCover = entry => (entry.work_type === 'game' ? entry.work?.cover_url : entry.work?.image_url) || entry.work?.cover_url || entry.work?.image_url || null
export const entryTitle = entry => (entry.work_type === 'game' ? entry.work?.name : entry.work?.title) || entry.work?.title || entry.work?.name || 'Obra'
// Mismo enlace que en el resto de la app (en manga, sin el prefijo «mal:manga:»).
export const entryPath = entry => workHref(entry.work_type, entry.work_id)

/** Nota en formato corto: 4,5 · 3 · ½ */
export const formatRating = rating => {
    const value = Number(rating)
    if (!Number.isFinite(value) || value <= 0) return null
    if (value === 0.5) return '½'
    return value.toLocaleString('es-ES', { maximumFractionDigits: 1 })
}

const isMissingColumn = error => error?.code === '42703' || /is_favorite|favorite_position/.test(error?.message || '')

/** Añade los datos de cada obra (portada y título); quita las que ya no existen en el catálogo. */
async function withWorks(entries) {
    // En bloque (una consulta por tipo) en vez de una petición por obra.
    const works = await getWorksBatch((entries || []).map(entry => ({ type: entry.work_type, id: entry.work_id })))
    return (entries || []).map(entry => {
        const work = works.get(workBatchKey(entry.work_type, entry.work_id))
        return work ? { ...entry, work } : null
    }).filter(Boolean)
}

function orderQuery(query, sort) {
    if (sort === 'rating') return query.order('rating', { ascending: false, nullsFirst: false }).order('created_at', { ascending: false })
    if (sort === 'oldest') return query.order('created_at', { ascending: true })
    return query.order('created_at', { ascending: false })
}

async function favoritesQuery(userId) {
    const { data, error } = await supabase
        .from('library_entries')
        .select('*')
        .eq('user_id', userId)
        .eq('is_favorite', true)
        .order('favorite_position', { ascending: true, nullsFirst: false })
        .order('created_at', { ascending: false })
        .limit(FAVORITES_PER_TYPE * 3)
    // Si aún no se ha ejecutado library_favorites.sql, simplemente no hay favoritas.
    if (error) {
        if (isMissingColumn(error)) return []
        throw error
    }
    // Mezcla las categorías en orden anime → juegos → manga dentro de cada posición.
    const typeOrder = { anime: 0, game: 1, manga: 2 }
    return (data || []).sort((a, b) => (a.favorite_position ?? 99) - (b.favorite_position ?? 99) || typeOrder[a.work_type] - typeOrder[b.work_type])
}

/**
 * Portada de la Biblioteca: favoritas (en su orden) + cada categoría de mejor a peor valorada;
 * cuando no quedan obras con nota, las últimas registradas. (Y cuántas hay en cada una.)
 */
export async function getLibraryShelves(userId, { perShelf = SHELF_SIZE } = {}) {
    if (!userId) return { favorites: [], shelves: {} }
    const shelfRequests = LIBRARY_CATEGORIES.filter(category => category.type).map(async category => {
        const { data, error, count } = await orderQuery(
            supabase.from('library_entries').select('*', { count: 'exact' }).eq('user_id', userId).eq('work_type', category.type),
            'rating',
        ).limit(perShelf)
        if (error) throw error
        return [category.id, { items: await withWorks(data), count: count || 0 }]
    })
    const [favorites, ...shelves] = await Promise.all([favoritesQuery(userId).then(withWorks), ...shelfRequests])
    return { favorites, shelves: Object.fromEntries(shelves) }
}

/** Página de una categoría: todas las obras registradas, por páginas. */
export async function getLibraryCategoryPage(userId, categoryId, { page = 0, pageSize = 36, sort = 'rating' } = {}) {
    const category = libraryCategory(categoryId)
    if (!userId || !category) return { items: [], total: 0, hasMore: false }
    if (!category.type) {
        const favorites = await withWorks(await favoritesQuery(userId))
        const sorted = sort === 'rating' ? [...favorites].sort((a, b) => (b.rating || 0) - (a.rating || 0)) : sort === 'oldest' ? [...favorites].reverse() : favorites
        return { items: sorted, total: sorted.length, hasMore: false }
    }
    const from = page * pageSize
    const { data, error, count } = await orderQuery(
        supabase.from('library_entries').select('*', { count: 'exact' }).eq('user_id', userId).eq('work_type', category.type),
        sort,
    ).range(from, from + pageSize - 1)
    if (error) throw error
    return { items: await withWorks(data), total: count || 0, hasMore: from + (data?.length || 0) < (count || 0) }
}

/** Las últimas obras registradas por un usuario (con sus datos). */
export async function getLatestLibraryEntries(userId, limit = 2) {
    if (!userId) return []
    const { data, error } = await supabase
        .from('library_entries')
        .select('*')
        .eq('user_id', userId)
        .order('created_at', { ascending: false })
        .limit(limit + 2)
    if (error) throw error
    return (await withWorks(data)).slice(0, limit)
}

/** Cuántas obras hay en cada categoría (para no ofrecer categorías vacías). */
export async function getLibraryCounts(userId) {
    if (!userId) return {}
    const counts = await Promise.all(LIBRARY_CATEGORIES.map(async category => {
        let query = supabase.from('library_entries').select('id', { count: 'exact', head: true }).eq('user_id', userId)
        query = category.type ? query.eq('work_type', category.type) : query.eq('is_favorite', true)
        const { count, error } = await query
        if (error) {
            if (!category.type && isMissingColumn(error)) return [category.id, 0]
            throw error
        }
        return [category.id, count || 0]
    }))
    return Object.fromEntries(counts)
}

/** Todas las obras de una categoría de golpe, con sus datos (para buscar dentro de la biblioteca). */
export async function getAllLibraryCategory(userId, categoryId, { sort = 'rating' } = {}) {
    const category = libraryCategory(categoryId)
    if (!userId || !category) return []
    if (!category.type) return (await getLibraryCategoryPage(userId, categoryId, { sort })).items
    const rows = []
    for (let from = 0; ; from += 1000) {
        const { data, error } = await orderQuery(
            supabase.from('library_entries').select('*').eq('user_id', userId).eq('work_type', category.type),
            sort,
        ).range(from, from + 999)
        if (error) throw error
        rows.push(...(data || []))
        if (!data || data.length < 1000) break
    }
    return withWorks(rows)
}

/** Filtra obras de la biblioteca por título (sin tildes ni mayúsculas). */
export function filterLibraryEntries(entries, query) {
    const term = normalizeSearchText(query).trim()
    if (!term) return entries
    return entries.filter(entry => normalizeSearchText(entryTitle(entry)).includes(term))
}

/** Diario: las últimas obras por fecha de terminado (o de registro), agrupadas por mes. */
export async function getLibraryDiary(userId, { months = 2, limit = 40 } = {}) {
    if (!userId) return []
    const { data, error } = await supabase
        .from('library_entries')
        .select('*')
        .eq('user_id', userId)
        .order('finished_date', { ascending: false, nullsFirst: false })
        .order('created_at', { ascending: false })
        .limit(limit)
    if (error) throw error
    const sorted = (data || []).sort((a, b) => new Date(b.finished_date || b.created_at) - new Date(a.finished_date || a.created_at))
    const groups = []
    for (const entry of sorted) {
        const date = new Date(entry.finished_date || entry.created_at)
        const key = `${date.getFullYear()}-${date.getMonth()}`
        let group = groups.find(item => item.id === key)
        if (!group) {
            if (groups.length >= months) break
            group = {
                id: key,
                shortMonth: date.toLocaleDateString('es-ES', { month: 'short' }).replace('.', '').toUpperCase().slice(0, 3),
                year: date.getFullYear(),
                entries: [],
            }
            groups.push(group)
        }
        group.entries.push({ ...entry, day: date.getDate() })
    }
    const withData = await Promise.all(groups.map(async group => ({ ...group, entries: await withWorks(group.entries) })))
    return withData.filter(group => group.entries.length)
}

const pad = value => String(value).padStart(2, '0')

/** Diario en modo calendario: lo terminado (o, si no tiene fecha, lo registrado) en un mes concreto.
 *  Devuelve { [día]: entradas[] } con los datos de cada obra. `month` va de 0 a 11. */
export async function getLibraryDiaryMonth(userId, year, month) {
    if (!userId) return {}
    const start = new Date(year, month, 1)
    const end = new Date(year, month + 1, 1)
    const startDate = `${year}-${pad(month + 1)}-01`
    const endDate = `${end.getFullYear()}-${pad(end.getMonth() + 1)}-01`
    const { data, error } = await supabase
        .from('library_entries')
        .select('*')
        .eq('user_id', userId)
        .or(`and(finished_date.gte.${startDate},finished_date.lt.${endDate}),and(finished_date.is.null,created_at.gte.${start.toISOString()},created_at.lt.${end.toISOString()})`)
        .order('created_at', { ascending: false })
        .limit(120)
    if (error) throw error
    const entries = await withWorks(data)
    const days = {}
    for (const entry of entries) {
        // finished_date es una fecha sin hora: se lee como local para no saltar de día.
        const date = entry.finished_date ? new Date(`${String(entry.finished_date).slice(0, 10)}T12:00:00`) : new Date(entry.created_at)
        if (date.getMonth() !== month || date.getFullYear() !== year) continue
        const day = date.getDate()
        ;(days[day] ||= []).push(entry)
    }
    return days
}

/** Celdas del calendario (semana de lunes a domingo): null para los huecos antes del día 1. */
export function calendarCells(year, month) {
    const first = new Date(year, month, 1)
    const offset = (first.getDay() + 6) % 7 // la semana empieza en lunes
    const total = new Date(year, month + 1, 0).getDate()
    const cells = Array.from({ length: offset }, () => null)
    for (let day = 1; day <= total; day += 1) cells.push(day)
    while (cells.length % 7) cells.push(null)
    return cells
}

export const WEEKDAYS = ['L', 'M', 'X', 'J', 'V', 'S', 'D']
export const monthLabel = (year, month) => {
    const text = new Date(year, month, 1).toLocaleDateString('es-ES', { month: 'long', year: 'numeric' })
    return text.charAt(0).toUpperCase() + text.slice(1)
}

// ─────────────────────────────────────────────────────────────
// Elegir favoritas (hasta 4 por categoría)
// ─────────────────────────────────────────────────────────────

/** Categorías en las que se eligen favoritas (sin la de «Favoritas»). */
export const FAVORITE_TYPES = LIBRARY_CATEGORIES.filter(category => category.type)

/** Favoritas actuales separadas por tipo y en su orden: { anime: [], game: [], manga: [] }. */
export async function getFavoritesByType(userId) {
    const result = { anime: [], game: [], manga: [] }
    if (!userId) return result
    const favorites = await withWorks(await favoritesQuery(userId))
    favorites.forEach(entry => { if (result[entry.work_type]) result[entry.work_type].push(entry) })
    Object.values(result).forEach(list => list.sort((a, b) => (a.favorite_position ?? 99) - (b.favorite_position ?? 99)))
    return result
}

/** Ids de todas las obras registradas de un tipo → entrada (para saber si un resultado ya está registrado). */
export async function getRegisteredWorkIds(userId, workType) {
    const map = new Map()
    if (!userId) return map
    const { data, error } = await supabase
        .from('library_entries')
        .select('id, work_id, work_type, rating, is_favorite, favorite_position, created_at')
        .eq('user_id', userId)
        .eq('work_type', workType)
        .limit(2000)
    if (error) {
        if (!isMissingColumn(error)) throw error
        const fallback = await supabase.from('library_entries').select('id, work_id, work_type, rating, created_at').eq('user_id', userId).eq('work_type', workType).limit(2000)
        if (fallback.error) throw fallback.error
        ;(fallback.data || []).forEach(entry => map.set(String(entry.work_id), entry))
        return map
    }
    ;(data || []).forEach(entry => map.set(String(entry.work_id), entry))
    return map
}

/** Obras registradas de un tipo (con portada), las más recientes primero y por páginas. */
export async function getRegisteredWorks(userId, workType, { page = 0, pageSize = 30 } = {}) {
    const category = LIBRARY_CATEGORIES.find(item => item.type === workType)
    return getLibraryCategoryPage(userId, category?.id, { page, pageSize, sort: 'recent' })
}

/**
 * Búsqueda para elegir favorita: primero las registradas que coinciden y aparte las del catálogo que no tienes.
 * `registered`: registradas ya cargadas (con obra); `registeredIds`: Map de getRegisteredWorkIds.
 */
export async function searchFavoriteCandidates({ workType, query, registered = [], registeredIds = new Map(), signal, limit = 18 }) {
    const term = String(query || '').trim()
    if (term.length < 2) return { registered, others: [] }
    const needle = normalizeSearchText(term)
    const matches = registered.filter(entry => normalizeSearchText(entryTitle(entry)).includes(needle))
    const seen = new Set(matches.map(entry => String(entry.work_id)))
    const others = []
    const results = await workAdapter(workType).search(term, limit, { signal }).catch(error => {
        if (signal?.aborted) return []
        throw error
    })
    ;(results || []).forEach(row => {
        const work = row?.type ? row : normalizeCatalogWork(workType, row)
        const id = String(work.id)
        if (seen.has(id)) return
        seen.add(id)
        const entry = registeredIds.get(id)
        if (entry) matches.push({ ...entry, work })
        else others.push({ work_id: id, work_type: workType, work })
    })
    return { registered: matches, others }
}

/**
 * Marca o desmarca una obra como favorita. Si no estaba registrada y se marca, se registra.
 * `position`: hueco concreto (1-4); si no, la base de datos la pone al final.
 */
export async function setFavoriteWork(userId, workType, workId, value, { position = null } = {}) {
    const id = validateWorkIdentity(workType, workId)
    const { data: existing, error } = await supabase
        .from('library_entries')
        .select('id')
        .eq('user_id', userId)
        .eq('work_id', id)
        .eq('work_type', workType)
        .maybeSingle()
    if (error) throw error
    const changes = value ? { is_favorite: true, favorite_position: position } : { is_favorite: false, favorite_position: null }
    if (existing) {
        const { data, error: updateError } = await supabase.from('library_entries').update(changes).eq('id', existing.id).select().single()
        if (updateError) throw updateError
        return data
    }
    if (!value) return null
    const { data, error: insertError } = await supabase
        .from('library_entries')
        .insert({ user_id: userId, work_id: id, work_type: workType, ...changes, updated_at: new Date().toISOString() })
        .select()
        .single()
    if (insertError) throw insertError
    return data
}

/** Guarda de golpe las favoritas de un tipo (ids de entradas en orden). Primero quita, luego pone. */
export async function saveFavoritesForType(userId, workType, entryIds) {
    const selected = (entryIds || []).slice(0, FAVORITES_PER_TYPE)
    const { data: current, error } = await supabase
        .from('library_entries')
        .select('id')
        .eq('user_id', userId)
        .eq('work_type', workType)
        .eq('is_favorite', true)
    if (error) throw error
    const remove = (current || []).map(entry => entry.id).filter(id => !selected.includes(id))
    if (remove.length) {
        const { error: removeError } = await supabase.from('library_entries').update({ is_favorite: false, favorite_position: null }).in('id', remove).eq('user_id', userId)
        if (removeError) throw removeError
    }
    for (const [index, id] of selected.entries()) {
        const { error: updateError } = await supabase.from('library_entries').update({ is_favorite: true, favorite_position: index + 1 }).eq('id', id).eq('user_id', userId)
        if (updateError) throw updateError
    }
}

/** Mensaje legible para los errores al guardar favoritas. */
export function favoriteErrorMessage(error) {
    if (isMissingColumn(error)) return 'Falta activar las favoritas en la base de datos (library_favorites.sql).'
    if (error?.code === '23514' || /4 favoritas/.test(error?.message || '')) return 'Solo puedes tener 4 favoritas por categoría.'
    return 'No se pudo guardar. Inténtalo de nuevo.'
}

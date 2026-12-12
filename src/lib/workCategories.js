// Categorías de GeekSphere por tipo de obra (en español y limpias), traducidas desde los géneros
// que llegan de cada fuente: AniList (anime), IGDB (juegos) y MyAnimeList (manga).
// Compartido por la web y la app nativa (mismo archivo en src/lib y native/src/lib).
// Se usan en /log, Descubrir y la biblioteca del perfil. Lo que no está aquí (contenido adulto,
// «Award Winning», público…) no se muestra como categoría.

export const WORK_CATEGORIES = {
    anime: [
        { id: 'accion', label: 'Acción', match: ['Action'] },
        { id: 'aventura', label: 'Aventura', match: ['Adventure'] },
        { id: 'comedia', label: 'Comedia', match: ['Comedy'] },
        { id: 'drama', label: 'Drama', match: ['Drama'] },
        { id: 'fantasia', label: 'Fantasía', match: ['Fantasy'] },
        { id: 'ciencia-ficcion', label: 'Ciencia ficción', match: ['Sci-Fi'] },
        { id: 'romance', label: 'Romance', match: ['Romance'] },
        { id: 'misterio', label: 'Misterio', match: ['Mystery'] },
        { id: 'psicologico', label: 'Psicológico', match: ['Psychological'] },
        { id: 'suspense', label: 'Suspense', match: ['Thriller'] },
        { id: 'terror', label: 'Terror', match: ['Horror'] },
        { id: 'sobrenatural', label: 'Sobrenatural', match: ['Supernatural'] },
        { id: 'dia-a-dia', label: 'Día a día', match: ['Slice of Life'] },
        { id: 'mecha', label: 'Mecha', match: ['Mecha'] },
        { id: 'chicas-magicas', label: 'Chicas mágicas', match: ['Mahou Shoujo'] },
        { id: 'deportes', label: 'Deportes', match: ['Sports'] },
        { id: 'musica', label: 'Música', match: ['Music'] },
    ],
    game: [
        { id: 'rpg', label: 'RPG', match: ['Role-playing (RPG)'] },
        { id: 'aventura', label: 'Aventura', match: ['Adventure'] },
        { id: 'accion', label: 'Acción', match: ["Hack and slash/Beat 'em up"] },
        { id: 'shooter', label: 'Shooter', match: ['Shooter'] },
        { id: 'plataformas', label: 'Plataformas', match: ['Platform'] },
        { id: 'estrategia', label: 'Estrategia', match: ['Strategy', 'Turn-based strategy (TBS)', 'Real Time Strategy (RTS)', 'Tactical', 'MOBA'] },
        { id: 'lucha', label: 'Lucha', match: ['Fighting'] },
        { id: 'puzles', label: 'Puzles', match: ['Puzzle'] },
        { id: 'simulacion', label: 'Simulación', match: ['Simulator'] },
        { id: 'novela-visual', label: 'Novela visual', match: ['Visual Novel'] },
        { id: 'aventura-grafica', label: 'Aventura gráfica', match: ['Point-and-click'] },
        { id: 'carreras', label: 'Carreras', match: ['Racing'] },
        { id: 'deportes', label: 'Deportes', match: ['Sport'] },
        { id: 'ritmo', label: 'Ritmo', match: ['Music'] },
        { id: 'cartas-tablero', label: 'Cartas y tablero', match: ['Card & Board Game'] },
        { id: 'arcade', label: 'Arcade', match: ['Arcade', 'Pinball'] },
        { id: 'indie', label: 'Indie', match: ['Indie'] },
        { id: 'preguntas', label: 'Preguntas', match: ['Quiz/Trivia'] },
    ],
    manga: [
        { id: 'accion', label: 'Acción', match: ['Action'] },
        { id: 'aventura', label: 'Aventura', match: ['Adventure'] },
        { id: 'comedia', label: 'Comedia', match: ['Comedy'] },
        { id: 'drama', label: 'Drama', match: ['Drama'] },
        { id: 'fantasia', label: 'Fantasía', match: ['Fantasy', 'Urban Fantasy'] },
        { id: 'ciencia-ficcion', label: 'Ciencia ficción', match: ['Sci-Fi'] },
        { id: 'romance', label: 'Romance', match: ['Romance'] },
        { id: 'misterio', label: 'Misterio', match: ['Mystery'] },
        { id: 'psicologico', label: 'Psicológico', match: ['Psychological'] },
        { id: 'suspense', label: 'Suspense', match: ['Suspense'] },
        { id: 'terror', label: 'Terror', match: ['Horror'] },
        { id: 'sobrenatural', label: 'Sobrenatural', match: ['Supernatural'] },
        { id: 'dia-a-dia', label: 'Día a día', match: ['Slice of Life'] },
        { id: 'isekai', label: 'Isekai', match: ['Isekai'] },
        { id: 'historico', label: 'Histórico', match: ['Historical'] },
        { id: 'escolar', label: 'Escolar', match: ['School'] },
        { id: 'artes-marciales', label: 'Artes marciales', match: ['Martial Arts'] },
        { id: 'superpoderes', label: 'Superpoderes', match: ['Super Power'] },
        { id: 'belico', label: 'Bélico', match: ['Military'] },
        { id: 'supervivencia', label: 'Supervivencia', match: ['Survival'] },
        { id: 'mecha', label: 'Mecha', match: ['Mecha'] },
        { id: 'mitologia', label: 'Mitología', match: ['Mythology'] },
        { id: 'deportes', label: 'Deportes', match: ['Sports'] },
        { id: 'parodia', label: 'Parodia', match: ['Parody'] },
        { id: 'gore', label: 'Gore', match: ['Gore'] },
    ],
}

const normalizeType = type => (type === 'games' ? 'game' : type)
const rawName = genre => (typeof genre === 'string' ? genre : genre?.name || genre?.name_en || genre?.name_es || '')

/** Las categorías de un tipo, en su orden. */
export function categoriesForType(type) {
    return WORK_CATEGORIES[normalizeType(type)] || []
}

/** Categoría por id o por nombre (para aceptar tanto «rpg» como «RPG»). */
export function findCategory(type, value) {
    if (!value) return null
    const key = String(value).toLowerCase()
    return categoriesForType(type).find(category => category.id === key || category.label.toLowerCase() === key) || null
}

/** Categorías (objetos) de una obra a partir de sus géneros de origen. */
export function workCategories(type, genres) {
    const names = new Set((Array.isArray(genres) ? genres : []).map(rawName).filter(Boolean))
    return categoriesForType(type).filter(category => category.match.some(name => names.has(name)))
}

/** Nombres de las categorías de una obra. */
export const workCategoryLabels = (type, genres) => workCategories(type, genres).map(category => category.label)

/** Si una obra (con sus géneros de origen) es de una categoría. */
export function workInCategory(type, genres, value) {
    const category = findCategory(type, value)
    if (!category) return true
    const names = new Set((Array.isArray(genres) ? genres : []).map(rawName))
    return category.match.some(name => names.has(name))
}

/** Pasa una lista de géneros de origen (p. ej. los que devuelve el RPC del manga) a nombres de categoría, en orden. */
export function labelsFromRawGenres(type, rawGenres) {
    const names = new Set((rawGenres || []).map(rawName))
    return categoriesForType(type).filter(category => category.match.some(name => names.has(name))).map(category => category.label)
}

/** Género de origen para filtrar en el servidor (el RPC del manga solo acepta uno). */
export function sourceGenreFor(type, value) {
    return findCategory(type, value)?.match[0] || null
}

/**
 * Categorías presentes en una lista de obras, con cuántas hay de cada una (más numerosas primero).
 * `getGenres(item)` devuelve los géneros de origen de cada elemento.
 */
export function countCategories(type, items, getGenres) {
    const counts = new Map()
    for (const item of items || []) {
        for (const category of workCategories(type, getGenres(item))) counts.set(category.id, (counts.get(category.id) || 0) + 1)
    }
    return categoriesForType(type)
        .filter(category => counts.has(category.id))
        .map(category => ({ id: category.id, label: category.label, count: counts.get(category.id) }))
        .sort((a, b) => b.count - a.count)
}

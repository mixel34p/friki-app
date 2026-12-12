// Personajes de anime y manga (AniList) y de videojuegos (IGDB). Compartido por la web y la app nativa.
// Pensado para usarse más allá de las tierlists (reseñas, fichas…). Id corto con una letra delante
// según de dónde es el personaje: «a123» anime, «m123» manga (id de AniList) y «g123» videojuegos (id de IGDB).
//
// Igual que anime/juegos: primero la tabla «characters» (caché en Supabase) y solo si no llega, AniList o IGDB.
// Lo que viene de fuera se guarda en la tabla a través de la edge function secure-sync (los clientes no escriben).
import { supabase } from './supabase'
import { rankSearchResults } from './searchRanking'

const ANILIST_API_URL = 'https://graphql.anilist.co'
const PREFIX = { anime: 'a', manga: 'm', game: 'g' }

const CHARACTER_FIELDS = `
  id
  name { full native userPreferred }
  image { large medium }
  favourites
  media(perPage: 1, sort: [POPULARITY_DESC]) { nodes { id type title { romaji english userPreferred } } }
`

/** «a123» → { kind: 'anime', rawId: '123' } */
export const characterId = (kind, rawId) => `${PREFIX[kind] || 'a'}${rawId}`
export function parseCharacterId(id) {
  const match = /^([amg])(\d+)$/.exec(String(id || ''))
  if (!match) return null
  return { kind: { a: 'anime', m: 'manga', g: 'game' }[match[1]], rawId: match[2] }
}

/** Forma común de un personaje (sirve directamente como elemento de lista). */
export function normalizeCharacter(raw) {
  if (!raw) return null
  const media = raw.media?.nodes?.[0]
  const sourceTitle = media?.title?.userPreferred || media?.title?.english || media?.title?.romaji || ''
  const name = raw.name?.userPreferred || raw.name?.full || raw.name?.native || 'Personaje'
  const image = raw.image?.large || raw.image?.medium || null
  // AniList: el mismo personaje puede salir en anime y manga; manda su obra principal.
  const kind = media?.type === 'MANGA' ? 'manga' : 'anime'
  return {
    id: characterId(kind, raw.id),
    type: 'character',
    media_type: 'character',
    name,
    title: name,
    native_name: raw.name?.native || null,
    image,
    image_url: image,
    cover_url: image,
    source_title: sourceTitle,
    source_type: kind,
    favourites: raw.favourites || 0,
  }
}

/** Fila de la tabla characters → forma común. */
export function formatCharacterRow(row) {
  if (!row) return null
  return {
    id: row.id,
    type: 'character',
    media_type: 'character',
    name: row.name,
    title: row.name,
    native_name: row.native_name || null,
    image: row.image_url || null,
    image_url: row.image_url || null,
    cover_url: row.image_url || null,
    source_title: row.source_title || '',
    source_type: row.kind,
    favourites: row.favourites || 0,
    description: row.description || null,
  }
}

/** IGDB (videojuegos), vía la edge function igdb-proxy. */
const GAME_CHARACTER_FIELDS = 'fields id, name, akas, description, mug_shot.url, games.id, games.name, games.total_rating_count;'
const igdbImage = url => url ? `https:${url}`.replace('https:https:', 'https:').replace('/t_thumb/', '/t_cover_big/') : null

export function normalizeGameCharacter(raw) {
  if (!raw) return null
  const games = (raw.games || []).filter(game => game?.name)
  const main = [...games].sort((a, b) => (b.total_rating_count || 0) - (a.total_rating_count || 0))[0]
  const image = igdbImage(raw.mug_shot?.url)
  return {
    id: characterId('game', raw.id),
    type: 'character',
    media_type: 'character',
    name: raw.name || 'Personaje',
    title: raw.name || 'Personaje',
    native_name: null,
    image,
    image_url: image,
    cover_url: image,
    source_title: main?.name || '',
    source_type: 'game',
    // IGDB no tiene «favoritos»: la popularidad es la suma de valoraciones de sus juegos.
    favourites: games.reduce((sum, game) => sum + (game.total_rating_count || 0), 0),
  }
}

async function igdb(body, signal) {
  const { data, error } = await supabase.functions.invoke('igdb-proxy', { body: { endpoint: '/characters', body }, signal })
  if (error) throw error
  if (!Array.isArray(data)) throw new Error(data?.error || 'Error de IGDB')
  return data
}

const escapeIgdb = term => term.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/[\r\n]/g, ' ')

const isAbort = (error, signal) => signal?.aborted || error?.name === 'AbortError'
// Quita lo que rompería el filtro .or() de PostgREST.
const cleanTerm = term => term.replace(/[,()%*\\]/g, ' ').trim()

/** Guarda en la tabla los personajes de AniList que aún no estén (en segundo plano). */
async function importCharacters(characters, knownIds = new Set()) {
  const parsed = characters
    .filter(character => !knownIds.has(character.id))
    .map(character => parseCharacterId(character.id))
    .filter(Boolean)
  const idsFor = game => [...new Set(parsed.filter(item => (item.kind === 'game') === game).map(item => Number(item.rawId)))].slice(0, 50)
  const batches = [['character', idsFor(false)], ['game_character', idsFor(true)]].filter(([, ids]) => ids.length)
  if (!batches.length) return
  try {
    const { data: { session } } = await supabase.auth.getSession()
    if (!session) return // secure-sync necesita usuario; sin sesión simplemente no se cachea
    for (const [type, ids] of batches) {
      const { error } = await supabase.functions.invoke('secure-sync', { body: { type, ids } })
      if (error) throw error
    }
  } catch (error) {
    console.warn('importCharacters:', error?.message || error)
  }
}

async function existingIds(ids, signal) {
  if (!ids.length) return new Set()
  const { data, error } = await supabase.from('characters').select('id').in('id', ids).abortSignal(signal)
  return error ? new Set() : new Set((data || []).map(row => row.id))
}

async function anilist(query, variables, signal) {
  const response = await fetch(ANILIST_API_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({ query, variables }),
    signal,
  })
  if (!response.ok) throw new Error(`AniList respondió ${response.status}`)
  const json = await response.json()
  if (json.errors?.length) throw new Error(json.errors[0]?.message || 'Error de AniList')
  return json.data
}

// kind: 'all' (todo), 'anime' (anime y manga, AniList) o 'game' (videojuegos, IGDB).
const KINDS_FOR = { anime: ['anime', 'manga'], game: ['game'] }
const localQuery = (kind) => {
  const query = supabase.from('characters').select('*')
  return KINDS_FOR[kind] ? query.in('kind', KINDS_FOR[kind]) : query
}

/** Mezcla de 3 en 3, como en las búsquedas de obras. */
function interleave(groups, limit) {
  const out = []
  for (let offset = 0; out.length < limit && groups.some(group => offset < group.length); offset += 3) {
    groups.forEach(group => out.push(...group.slice(offset, offset + 3)))
  }
  return out.slice(0, limit)
}

async function remoteSearch(kind, term, limit, signal) {
  if (kind === 'game') {
    const data = await igdb(`search "${escapeIgdb(term)}"; ${GAME_CHARACTER_FIELDS} where mug_shot != null; limit ${Math.min(50, limit)};`, signal)
    return data.map(normalizeGameCharacter).filter(Boolean)
  }
  const data = await anilist(`query ($search: String, $perPage: Int) {
    Page(perPage: $perPage) { characters(search: $search, sort: [SEARCH_MATCH, FAVOURITES_DESC]) { ${CHARACTER_FIELDS} } }
  }`, { search: term, perPage: Math.min(50, limit) }, signal)
  return (data?.Page?.characters || []).map(normalizeCharacter).filter(Boolean)
}

/** Búsqueda en una sola fuente: tabla local primero, la API solo si no llena la página. */
async function searchOne(kind, term, limit, signal) {
  let local = []
  try {
    const safe = cleanTerm(term)
    if (safe.length >= 2) {
      const { data, error } = await localQuery(kind)
        .or(`name.ilike.%${safe}%,native_name.ilike.%${safe}%`)
        .order('favourites', { ascending: false })
        .limit(Math.min(100, limit * 3))
        .abortSignal(signal)
      if (error && !isAbort(error, signal)) console.warn('characters local search:', error.message)
      local = (data || []).map(formatCharacterRow)
    }
  } catch (error) {
    if (isAbort(error, signal)) return []
  }
  const rank = list => rankSearchResults(list, term, character => [character.name, character.native_name].filter(Boolean), character => character.favourites)
  if (local.length >= limit) return rank(local).slice(0, limit)

  try {
    const remote = await remoteSearch(kind, term, limit, signal)
    const known = new Set(local.map(character => character.id))
    importCharacters(remote, new Set([...known, ...await existingIds(remote.map(c => c.id).filter(id => !known.has(id)), signal)]))
    // La API ya ordena por coincidencia; lo local que no haya salido va detrás.
    const seen = new Set(remote.map(character => character.id))
    return [...(kind === 'game' ? rank(remote) : remote), ...rank(local.filter(character => !seen.has(character.id)))].slice(0, limit)
  } catch (error) {
    if (isAbort(error, signal)) return []
    console.warn(`searchCharacters (${kind}):`, error?.message || error)
    return rank(local).slice(0, limit)
  }
}

/** Busca personajes por nombre. kind: 'all' | 'anime' (anime y manga) | 'game'. */
export async function searchCharacters(query, limit = 24, { signal, kind = 'all' } = {}) {
  const term = String(query || '').trim()
  if (term.length < 2) return []
  if (kind !== 'all') return searchOne(kind, term, limit, signal)
  const [anime, games] = await Promise.all([searchOne('anime', term, limit, signal), searchOne('game', term, limit, signal)])
  // Mezcladas de 3 en 3 y luego por coincidencia con el nombre (empate: el orden de la mezcla).
  const mixed = interleave([anime, games], limit * 2)
  const order = new Map(mixed.map((character, index) => [character.id, index]))
  return rankSearchResults(mixed, term, character => [character.name, character.native_name].filter(Boolean), character => -order.get(character.id)).slice(0, limit)
}

async function remotePopular(kind, limit, signal) {
  if (kind === 'game') {
    // Personajes de juegos muy valorados; se ordenan por la popularidad sumada de sus juegos.
    const data = await igdb(`${GAME_CHARACTER_FIELDS} where mug_shot != null & games.total_rating_count > 1500; limit 500;`, signal)
    return data.map(normalizeGameCharacter).filter(Boolean).sort((a, b) => b.favourites - a.favourites).slice(0, Math.max(limit, 50))
  }
  const data = await anilist(`query ($perPage: Int) {
    Page(perPage: $perPage) { characters(sort: [FAVOURITES_DESC]) { ${CHARACTER_FIELDS} } }
  }`, { perPage: Math.min(50, limit) }, signal)
  return (data?.Page?.characters || []).map(normalizeCharacter).filter(Boolean)
}

async function popularOne(kind, limit, signal) {
  try {
    const { data, error } = await localQuery(kind).order('favourites', { ascending: false }).limit(limit).abortSignal(signal)
    if (!error && (data || []).length >= limit) return data.map(formatCharacterRow)
  } catch (error) {
    if (isAbort(error, signal)) return []
  }
  try {
    const remote = await remotePopular(kind, limit, signal)
    importCharacters(remote, await existingIds(remote.map(character => character.id), signal))
    return remote.slice(0, limit)
  } catch (error) {
    if (!isAbort(error, signal)) console.warn(`getPopularCharacters (${kind}):`, error?.message || error)
    return []
  }
}

/** Los personajes más populares (para enseñar algo antes de escribir). Tabla primero. */
export async function getPopularCharacters(limit = 24, { signal, kind = 'all' } = {}) {
  if (kind !== 'all') return popularOne(kind, limit, signal)
  const [anime, games] = await Promise.all([popularOne('anime', limit, signal), popularOne('game', limit, signal)])
  return interleave([anime, games], limit)
}

/** Varios personajes por id de una vez (tabla primero; los que falten se piden a su API y se guardan). */
export async function getCharactersBatch(ids, { signal } = {}) {
  const wanted = [...new Set((ids || []).filter(id => parseCharacterId(id)))]
  if (!wanted.length) return new Map()
  const { data } = await supabase.from('characters').select('*').in('id', wanted).abortSignal(signal)
  const found = new Map((data || []).map(row => [row.id, formatCharacterRow(row)]))
  const missing = wanted.filter(id => !found.has(id))
  const missingAnilist = missing.filter(id => parseCharacterId(id).kind !== 'game')
  const missingGames = missing.filter(id => parseCharacterId(id).kind === 'game')
  const fetched = []
  await Promise.all([
    missingAnilist.length && anilist(`query ($ids: [Int], $perPage: Int) {
        Page(perPage: $perPage) { characters(id_in: $ids) { ${CHARACTER_FIELDS} } }
      }`, { ids: missingAnilist.slice(0, 50).map(id => Number(parseCharacterId(id).rawId)), perPage: Math.min(50, missingAnilist.length) }, signal)
      .then(result => fetched.push(...(result?.Page?.characters || []).map(normalizeCharacter).filter(Boolean)))
      .catch(error => { if (!isAbort(error, signal)) console.warn('getCharactersBatch AniList:', error?.message || error) }),
    missingGames.length && igdb(`${GAME_CHARACTER_FIELDS} where id = (${missingGames.slice(0, 50).map(id => parseCharacterId(id).rawId).join(',')}); limit 50;`, signal)
      .then(result => fetched.push(...result.map(normalizeGameCharacter).filter(Boolean)))
      .catch(error => { if (!isAbort(error, signal)) console.warn('getCharactersBatch IGDB:', error?.message || error) }),
  ])
  if (fetched.length) importCharacters(fetched)
  // Se casa por fuente + número: si un personaje de AniList pasó de a↔m, sigue encontrándose con el id pedido.
  for (const character of fetched) {
    const { kind, rawId } = parseCharacterId(character.id)
    const asked = missing.find(id => {
      const parsed = parseCharacterId(id)
      return parsed.rawId === rawId && (parsed.kind === 'game') === (kind === 'game')
    })
    if (asked) found.set(asked, character)
  }
  return found
}

/** Un personaje por id («a123» anime, «m123» manga, «g123» videojuego). */
export async function getCharacterById(id, { signal } = {}) {
  return (await getCharactersBatch([id], { signal })).get(id) || null
}

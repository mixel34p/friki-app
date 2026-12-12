// Carga de obras en bloque: una consulta por tipo (games / anime / manga) en vez de una por obra.
// Devuelve lo mismo que getWorkById; las obras que no estén completas en la base de datos
// (o el manga con la ficha caducada) siguen yendo una a una por getWorkById, como antes.
import { supabase } from './supabase'
import { formatAnime, isCompleteAnimeRow } from './animeService'
import { formatGame, isCompleteGameRow } from './gameService'
import { mangaSearchEnabled } from './mangaService'
import { getWorkById } from './workPageService'
import { normalizeCatalogWork } from './workTypes'

/** Identificador canónico de una obra (el manga siempre como «mal:manga:N»). */
export function canonicalWorkId(type, id) {
  const value = String(id ?? '')
  if (type === 'manga') return /^\d+$/.test(value) ? `mal:manga:${value}` : value
  return value
}
export const workBatchKey = (type, id) => `${type}:${canonicalWorkId(type, id)}`

const TABLES = { game: 'games', anime: 'anime', manga: 'manga' }

/**
 * refs: [{ type, id }] → Map(workBatchKey(type, id) → obra | null)
 */
export async function getWorksBatch(refs) {
  const result = new Map()
  const byType = new Map()
  for (const ref of refs || []) {
    if (!TABLES[ref?.type] || ref.id == null || ref.id === '') continue
    const id = canonicalWorkId(ref.type, ref.id)
    if (!byType.has(ref.type)) byType.set(ref.type, new Set())
    byType.get(ref.type).add(id)
  }

  await Promise.all([...byType.entries()].map(async ([type, idSet]) => {
    const ids = [...idSet]
    const queryIds = type === 'manga' ? ids : ids.filter(id => /^\d+$/.test(id)).map(Number)
    const rows = new Map()
    for (let index = 0; index < queryIds.length; index += 200) {
      const { data, error } = await supabase.from(TABLES[type]).select('*').in('id', queryIds.slice(index, index + 200))
      // Si la consulta en bloque falla, todo va por el camino de siempre (una a una).
      if (error) break
      for (const row of data || []) rows.set(String(row.id), row)
    }
    const fallback = []
    for (const id of ids) {
      const row = rows.get(id)
      if (type === 'game' && isCompleteGameRow(row)) result.set(`${type}:${id}`, formatGame(row))
      else if (type === 'anime' && isCompleteAnimeRow(row)) result.set(`${type}:${id}`, formatAnime(row))
      else if (type === 'manga' && (!mangaSearchEnabled || (row?.detail_expires_at && Date.parse(row.detail_expires_at) > Date.now()))) {
        result.set(`${type}:${id}`, row ? normalizeCatalogWork('manga', row) : null)
      } else fallback.push(id)
    }
    await Promise.all(fallback.map(async id => {
      const work = await getWorkById(type, /^\d+$/.test(id) ? Number(id) : id).catch(() => null)
      result.set(`${type}:${id}`, work || null)
    }))
  }))
  return result
}

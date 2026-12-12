// Convertir una lista libre (sin plantilla: tierlist, cuadrícula o alineamiento) recién publicada en plantilla. Compartido por web y nativa.
// Las plantillas son de un solo tipo (juegos, anime, manga o personajes): si la lista mezcla tipos,
// se elige uno y solo pasan esos elementos (más los personalizados, que valen para cualquiera).

const TYPE_LABEL = { game: 'Juegos', anime: 'Anime', manga: 'Manga', character: 'Personajes' }

function parseCatalogId(id) {
  const match = /^catalog:([a-z]+):(.+)$/.exec(String(id || ''))
  return match ? { type: match[1], rawId: match[2] } : null
}

/** Todos los elementos del borrador (colocados y sin colocar), sin repetir. */
function draftItems(draft) {
  const editor = draft?.editor || {}
  const placed = Object.values(editor.content || {}).flat()
  const seen = new Set()
  return [...placed, ...(editor.pool || [])].filter(item => {
    const id = String(item?.id || '')
    if (!id || seen.has(id)) return false
    seen.add(id)
    return true
  })
}

/** ¿Se puede ofrecer? Listas libres con algún elemento (los rankings no admiten plantillas). */
export function canOfferTemplate(draft) {
  const payload = draft?.payload
  return Boolean(payload && payload.list_type && payload.list_type !== 'ranking' && !payload.template_id && draftItems(draft).length)
}

/** Tipos de obra que hay en la lista, con cuántos elementos de cada uno (de más a menos). */
export function templateTypesFromDraft(draft) {
  const counts = new Map()
  for (const item of draftItems(draft)) {
    const parsed = parseCatalogId(item.id)
    if (parsed && TYPE_LABEL[parsed.type]) counts.set(parsed.type, (counts.get(parsed.type) || 0) + 1)
  }
  return [...counts.entries()]
    .sort((a, b) => b[1] - a[1])
    .map(([type, count]) => ({ type, count, label: TYPE_LABEL[type] }))
}

/** Datos para createTemplate a partir del borrador publicado y el tipo elegido. */
export function buildTemplateFromDraft(draft, type, userId) {
  const payload = draft.payload
  const types = templateTypesFromDraft(draft)
  const mediaType = type || types[0]?.type || draft.editor?.mediaType || 'game'
  const items = draftItems(draft).flatMap(item => {
    const parsed = parseCatalogId(item.id)
    const image = item.image_url || item.cover_url || ''
    if (!parsed) return [{ ...item, image_url: image, cover_url: item.cover_url || image }] // personalizados / grupos
    if (parsed.type !== mediaType) return []
    const { catalog_id, ...rest } = item
    return [{ ...rest, id: parsed.rawId, name: item.name || item.title, image_url: image, cover_url: item.cover_url || image, media_type: mediaType }]
  })
  const covers = items.filter(item => item.image_url).slice(0, 4)
    .map(item => ({ id: item.id, name: item.name || 'Portada', image_url: item.image_url, cover_url: item.image_url }))
  return {
    user_id: userId,
    title: payload.title,
    description: null,
    list_type: payload.list_type,
    media_type: mediaType,
    visibility: payload.visibility || 'public',
    // Misma estructura: niveles de la tierlist, casillas de la cuadrícula o ejes del alineamiento.
    type_config: JSON.parse(JSON.stringify(payload.type_config || {})),
    default_items: items,
    cover_items: covers,
  }
}

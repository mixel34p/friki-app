// Tarjetas de contenido de GeekSphere dentro de los mensajes privados.
// ARCHIVO COMPARTIDO: idéntico en src/lib/ y native/src/lib/.
//
// La tarjeta la escribe quien envía, así que al recibirla NO se confía en ella: solo abre rutas internas
// conocidas y solo carga portadas de los sitios que usa la app. Si no, alguien podría poner una imagen de
// su propio servidor y ver la dirección IP de quien abre el chat.

const KINDS = {
  post: { label: 'Publicación', route: /^\/posts\/[\w-]+$/ },
  review: { label: 'Reseña', route: /^\/reviews\/[\w-]+$/ },
  list: { label: 'Lista', route: /^\/lists\/[\w-]+$/ },
  template: { label: 'Plantilla', route: /^\/(?:templates\/[\w-]+|lists\/new\?template=[\w-]+)$/ },
  work: { label: 'Obra', route: /^\/(?:game|anime|manga)\/[\w:%.-]+$/ },
  profile: { label: 'Perfil', route: /^\/profile\/[\w.%-]+$/ },
  // Los personajes aún no tienen página propia: la tarjeta se ve, pero no se abre.
  character: { label: 'Personaje', route: null },
}
const IMAGE_HOSTS = [
  'mzkesbzdgpregglmxyrf.supabase.co', 'images.igdb.com', 's4.anilist.co', 'cdn.myanimelist.net', 'i.ibb.co',
  'i.giphy.com', 'media.giphy.com', 'media0.giphy.com', 'media1.giphy.com', 'media2.giphy.com', 'media3.giphy.com', 'media4.giphy.com',
  'lh3.googleusercontent.com', 'cdn.discordapp.com', 'static-cdn.jtvnw.net', 'pbs.twimg.com',
]
const line = (value, max) => String(value ?? '').replace(/\s+/g, ' ').trim().slice(0, max)

function safeImage(value) {
  // Sin URL(): en React Native no analiza bien todas las direcciones.
  const match = /^https:\/\/([a-z0-9.-]+)\/[^\s"'<>\\]*$/i.exec(String(value || ''))
  return match && String(value).length <= 600 && IMAGE_HOSTS.includes(match[1].toLowerCase()) ? String(value) : null
}

/** Limpia una tarjeta, tanto al enviarla como al recibirla. null si no es válida. */
export function normalizeCard(card) {
  const kind = KINDS[card?.kind] && Object.hasOwn(KINDS, card.kind) ? card.kind : null
  if (!kind) return null
  const path = typeof card.path === 'string' && KINDS[kind].route?.test(card.path) ? card.path : null
  if (!path && KINDS[kind].route) return null
  return { kind, id: line(card.id, 80), path, title: line(card.title, 140), meta: line(card.meta, 120), image: safeImage(card.image) }
}

export const cardLabel = card => KINDS[card?.kind]?.label || 'Contenido'
export const cardTitle = card => card.title || `${cardLabel(card)} de GeekSphere`

// Cómo se presentan los mensajes: grupos, separadores, horas, colores y textos.
// ARCHIVO COMPARTIDO: idéntico en src/lib/ y native/src/lib/. Sin interfaz ni red.
import { cardLabel } from './chatCards.js'

export const SEPARATOR_GAP = 30 * 60 * 1000
export const QUICK_REACTIONS = ['❤️', '😂', '👍', '🔥', '😮', '😢']
export const OWN_BUBBLE = '#5b5266'

// ── Colores ────────────────────────────────────────────────────────────────
function rgb(color) {
  let hex = /^#([\da-f]{3}|[\da-f]{6})$/i.exec(color || '')?.[1]
  if (!hex) return null
  if (hex.length === 3) hex = [...hex].map(char => char + char).join('')
  return [0, 2, 4].map(index => parseInt(hex.slice(index, index + 2), 16))
}
const luminance = channels => channels.reduce((sum, value, index) => {
  const channel = value / 255
  return sum + (channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4) * [0.2126, 0.7152, 0.0722][index]
}, 0)

/**
 * Burbuja de la otra persona: su color de acento, oscurecido lo justo para que el texto blanco
 * siempre se lea (contraste mínimo 5:1) y no deslumbre sobre el fondo negro.
 */
export function peerBubbleColor(accent) {
  const base = rgb(accent) || rgb('#14b8a6')
  const ink = [10, 10, 12]
  for (let amount = 0.22; amount < 0.95; amount += 0.04) {
    const mixed = base.map((value, index) => Math.round(value * (1 - amount) + ink[index] * amount))
    if (1.05 / (luminance(mixed) + 0.05) >= 5) return `#${mixed.map(value => value.toString(16).padStart(2, '0')).join('')}`
  }
  return '#2a2a30'
}

// ── Lista de mensajes ──────────────────────────────────────────────────────
/** El servidor manda `updatedAt` en el mismo formato siempre: se puede comparar como texto. */
export const isNewer = (a, b) => !b || (a.updatedAt || '') >= (b.updatedAt || '')

/** Une mensajes nuevos con los que ya hay: sin duplicados, gana la versión más reciente, en orden. */
export function mergeMessages(current, incoming) {
  const byId = new Map(current.map(message => [message.id, message]))
  for (const message of incoming) {
    const known = byId.get(message.id)
    if (!known || known.local || isNewer(message, known)) byId.set(message.id, message)
  }
  // Los que aún se están enviando van siempre al final, en el orden en que se escribieron.
  return [...byId.values()].sort((a, b) => {
    if (Boolean(a.local) !== Boolean(b.local)) return a.local ? 1 : -1
    if (a.createdAt === b.createdAt) return a.id < b.id ? -1 : 1
    return a.createdAt < b.createdAt ? -1 : 1
  })
}

/**
 * Prepara la lista para pintarla. Devuelve elementos { type: 'separator', key, at }, { type: 'event', key, kind } y
 * { type: 'message', key, message, first, last }, donde first/last marcan los extremos de cada grupo.
 * `events`: cambios de claves de la otra persona (getKeyEvents). Los anteriores al primer mensaje no se enseñan.
 */
export function buildTimeline(messages, events = []) {
  const items = []
  const times = messages.map(message => Date.parse(message.createdAt))
  /** Entre dos mensajes basta una línea: si cambió el código, esa es la que importa. */
  const eventAfter = index => {
    const between = events.filter(event => event.at > times[index] && (index === times.length - 1 || event.at <= times[index + 1]))
    return between.findLast(event => event.kind === 'identity') || between.at(-1)
  }
  const shown = messages.map((_, index) => eventAfter(index))
  messages.forEach((message, index) => {
    const previous = messages[index - 1], next = messages[index + 1]
    const at = times[index]
    const splits = (a, b) => !a || !b || Math.abs(Date.parse(b.createdAt) - Date.parse(a.createdAt)) > SEPARATOR_GAP
    if (splits(previous, message)) items.push({ type: 'separator', key: `at-${message.id}`, at })
    items.push({
      type: 'message', key: message.id, message,
      first: splits(previous, message) || previous.senderId !== message.senderId || Boolean(shown[index - 1]),
      last: splits(message, next) || next.senderId !== message.senderId || Boolean(shown[index]),
    })
    if (shown[index]) items.push({ type: 'event', key: `event-${shown[index].id}`, kind: shown[index].kind })
  })
  return items
}

export const keyEventText = (kind, name) => (kind === 'identity' ? `El código de seguridad de ${name} ha cambiado` : `${name} usa los mensajes en un dispositivo nuevo`)

// ── Fechas y textos ────────────────────────────────────────────────────────
const time = date => `${date.getHours()}:${String(date.getMinutes()).padStart(2, '0')}`
const MONTHS = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sept', 'oct', 'nov', 'dic']
const DAYS = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado']
const midnight = date => new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime()
const daysAgo = (date, now) => Math.round((midnight(now) - midnight(date)) / 86400000)

export const messageTime = value => time(new Date(value))

/** «Hoy 18:43», «Ayer 9:05», «2 nov 6:43», «2 nov 2025 6:43». */
export function separatorLabel(value, now = new Date()) {
  const date = new Date(value), days = daysAgo(date, now)
  if (days <= 0) return `Hoy ${time(date)}`
  if (days === 1) return `Ayer ${time(date)}`
  const year = date.getFullYear() === now.getFullYear() ? '' : ` ${date.getFullYear()}`
  return `${date.getDate()} ${MONTHS[date.getMonth()]}${year} ${time(date)}`
}

/** Hora corta para la lista de chats: 18:43 · Ayer · lunes · 2 nov. */
export function listTime(value, now = new Date()) {
  if (!value) return ''
  const date = new Date(value), days = daysAgo(date, now)
  if (days <= 0) return time(date)
  if (days === 1) return 'Ayer'
  if (days < 7) return DAYS[date.getDay()]
  return `${date.getDate()} ${MONTHS[date.getMonth()]}${date.getFullYear() === now.getFullYear() ? '' : ` ${date.getFullYear()}`}`
}

const ERRORS = {
  no_key: 'Este mensaje se envió antes de activar este dispositivo',
  unsupported_version: 'Actualiza la app para leer este mensaje',
  unknown_device: 'No se ha podido comprobar quién envió este mensaje',
}

export const messageErrorText = code => ERRORS[code] || 'Este mensaje no se puede descifrar'

/** Texto de una línea para la lista y las citas. */
export function previewText(message) {
  if (!message) return ''
  if (message.deleted) return 'Mensaje eliminado'
  if (message.error) return 'Mensaje no disponible'
  const { type, text, card } = message.body || {}
  if (type === 'text') return text
  if (type === 'image') return 'Foto'
  if (type === 'card') return `${cardLabel(card)}${card.title ? `: ${card.title}` : ''}`
  return 'Mensaje de una versión más nueva'
}

/** Uno, dos o tres emojis solos se muestran en grande, sin burbuja. */
export function isEmojiOnly(text) {
  const clean = (text || '').replace(/\s/g, '')
  if (!clean || clean.length > 40 || /[\p{L}\p{P}]/u.test(clean)) return false
  const parts = typeof Intl !== 'undefined' && Intl.Segmenter ? [...new Intl.Segmenter('es', { granularity: 'grapheme' }).segment(clean)].map(part => part.segment) : [...clean]
  return parts.length <= 3 && parts.every(part => /\p{Extended_Pictographic}|\p{Regional_Indicator}/u.test(part))
}

/** Tamaño con el que se pinta una imagen en el chat, sin deformarla y sin tiras exageradas. */
export function imageFrame({ width, height }, maxWidth, maxHeight) {
  const ratio = Math.min(2.4, Math.max(0.5, width / height))
  const frameWidth = Math.min(maxWidth, maxHeight * ratio)
  return { width: Math.round(frameWidth), height: Math.round(frameWidth / ratio) }
}

/** Parte el texto en trozos normales y enlaces (solo http y https). */
export function splitLinks(text) {
  const out = []
  let last = 0
  for (const match of text.matchAll(/https?:\/\/[^\s<>"]+/gi)) {
    const url = match[0].replace(/[),.;:!?\]]+$/, '')
    if (match.index > last) out.push({ text: text.slice(last, match.index) })
    out.push({ text: url, url })
    last = match.index + url.length
  }
  if (last < text.length) out.push({ text: text.slice(last) })
  return out
}

// ── Preferencias y denuncias ───────────────────────────────────────────────
export const MUTE_OPTIONS = [['8 horas', 8], ['1 semana', 24 * 7], ['Siempre', null]]
/** `hours` null = siempre. Fecha lejana en vez de un estado aparte: la base de datos solo compara horas. */
export const muteUntil = hours => (hours === null ? '2999-01-01T00:00:00.000Z' : new Date(Date.now() + hours * 3600000).toISOString())
export const isMuted = chat => Boolean(chat?.muted_until && Date.parse(chat.muted_until) > Date.now())

export const REPORT_REASONS = [
  ['spam', 'Spam o estafa'], ['harassment', 'Acoso o amenazas'], ['hate', 'Odio o discriminación'], ['sexual', 'Contenido sexual no deseado'],
  ['minor_safety', 'Pone en riesgo a un menor'], ['impersonation', 'Se hace pasar por otra persona'], ['other', 'Otro motivo'],
]

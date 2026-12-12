// Compartir contenido con otras personas por mensaje privado (cifrado).
// ARCHIVO COMPARTIDO: idéntico en src/lib/ y native/src/lib/.
import { normalizeCard } from './chatCards.js'
import { getMessagesRuntime } from './messagesRuntime.js'
import { supabase } from './supabase'

/**
 * Personas a las que puedes enviar algo: a quien sigues, con los mutuos primero.
 * Devuelve [{ id, username, display_name, avatar_url, theme_color, mutual }].
 */
export async function getShareContacts(userId, limit = 40) {
    if (!userId) return []
    const [{ data: following, error }, { data: followers }] = await Promise.all([
        supabase.from('follows').select('following_id, created_at').eq('follower_id', userId).order('created_at', { ascending: false }).limit(200),
        supabase.from('follows').select('follower_id').eq('following_id', userId).limit(500),
    ])
    if (error) throw error
    const followerIds = new Set((followers || []).map(row => row.follower_id))
    const ids = [...new Set((following || []).map(row => row.following_id).filter(id => id && id !== userId))]
    if (!ids.length) return []
    const { data: profiles, error: profilesError } = await supabase
        .from('profiles')
        .select('id, username, display_name, avatar_url, theme_color')
        .in('id', ids.slice(0, 200))
    if (profilesError) throw profilesError
    const order = new Map(ids.map((id, index) => [id, index]))
    return (profiles || [])
        .map(profile => ({ ...profile, mutual: followerIds.has(profile.id) }))
        .sort((a, b) => Number(b.mutual) - Number(a.mutual) || (order.get(a.id) ?? 0) - (order.get(b.id) ?? 0))
        .slice(0, limit)
}

const REASONS = {
  locked: 'Activa tus mensajes en este dispositivo para poder enviar',
  peer_without_keys: 'todavía no ha activado los mensajes',
  request_pending: 'aún no ha aceptado tu solicitud',
  cannot_send: 'no puede recibir tus mensajes',
  identity_changed: 'ha cambiado su código de seguridad: abre su chat para confirmarlo',
  accept_first: 'te ha enviado una solicitud: acéptala para responder',
  rate_limited: 'Vas muy rápido. Espera un momento',
}

/**
 * Envía el contenido a cada persona: busca o crea el chat y manda una tarjeta cifrada.
 * `item`: { kind: 'list' | 'review' | 'post' | 'template' | 'work' | 'profile' | 'character', id, path, title, meta, image }.
 * Devuelve [{ recipientId, ok, code }]. Solo lanza un error si no se ha podido enviar a nadie.
 */
export async function sendToChats({ recipients, item, message = '' }) {
  const card = normalizeCard(item)
  if (!recipients?.length || !card) throw new Error('Nada que enviar')
  const { service, status } = getMessagesRuntime()
  if (!service || status !== 'ready') throw Object.assign(new Error(REASONS.locked), { code: 'locked', readable: true })
  const results = []
  // De uno en uno: cada chat lleva su propio cifrado y así no se satura el servidor.
  for (const recipient of recipients) {
    try {
      const chat = await service.openChatWith(recipient.id)
      await service.sendMessage({ conversationId: chat.id, peerId: recipient.id, body: { type: 'card', card, text: message.trim(), sentAt: Date.now() } })
      results.push({ recipientId: recipient.id, ok: true, code: null })
    } catch (error) {
      results.push({ recipientId: recipient.id, ok: false, code: error?.code || 'network' })
    }
  }
  if (results.every(result => !result.ok)) throw Object.assign(new Error(sendSummary(recipients, results)), { code: results[0].code, readable: true })
  return results
}

/** Frase para el aviso: «Enviado a Luis», «Enviado a 3 personas. Eva todavía no ha activado los mensajes». */
export function sendSummary(recipients, results) {
  const name = id => { const person = recipients.find(item => item.id === id); return person?.display_name || person?.username || 'Esa persona' }
  const sent = results.filter(result => result.ok), failed = results.filter(result => !result.ok)
  const done = !sent.length ? '' : sent.length === 1 ? `Enviado a ${name(sent[0].recipientId)}` : `Enviado a ${sent.length} personas`
  if (!failed.length) return done
  const reason = REASONS[failed[0].code]
  const problem = failed.length > 1 ? `No se pudo enviar a ${failed.length} personas`
    : !reason ? `No se pudo enviar a ${name(failed[0].recipientId)}`
      : failed[0].code === 'rate_limited' ? reason : `${name(failed[0].recipientId)} ${reason}`
  return done ? `${done}. ${problem}` : problem
}

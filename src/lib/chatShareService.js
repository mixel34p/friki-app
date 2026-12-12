// Compartir contenido con otros usuarios (preparado para los chats).
// De momento no hay chats: sendToChats() simula el envío. Cuando existan, aquí se creará/buscará la
// conversación con cada destinatario y se insertará un mensaje con el contenido adjunto.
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

/**
 * Envía el contenido a cada destinatario por chat.
 * `item`: { kind: 'list' | 'review' | 'post' | 'template', id, path, title }.
 * TODO(chats): sustituir la simulación por la creación real de mensajes.
 */
export async function sendToChats({ recipients, item, message = '' }) {
    if (!recipients?.length || !item) throw new Error('Nada que enviar')
    await new Promise(resolve => setTimeout(resolve, 650 + Math.min(recipients.length, 5) * 120))
    return recipients.map(recipient => ({ recipientId: recipient.id, ok: true, message: message.trim() || null }))
}

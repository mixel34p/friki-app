import { useCallback, useEffect, useRef, useState } from 'react'
import { useMessages } from '../../context/messagesStore'
import { mergeMessages } from '../../lib/chatPresentation'

const newest = messages => messages.reduce((max, message) => (!message.local && message.updatedAt > max ? message.updatedAt : max), '')

/** Datos de un chat abierto: carga, paginación, tiempo real y envíos. */
export default function useConversation(conversationId) {
  const { service, userId, listen, putChat, markRead, setOpenChat, chats } = useMessages()
  const [chat, setChat] = useState(() => chats?.find(item => item.id === conversationId) || null)
  const [messages, setMessages] = useState(null)
  const [quotes, setQuotes] = useState({})          // mensajes citados que no están cargados
  const [hasMore, setHasMore] = useState(false)
  const [loadingMore, setLoadingMore] = useState(false)
  const [error, setError] = useState(null)
  const messagesRef = useRef([])
  const chatRef = useRef(chat)
  const sending = useRef(Promise.resolve())         // los envíos salen de uno en uno, en orden
  const requestedQuotes = useRef(new Set())
  const loadingRef = useRef(null)

  const update = useCallback(change => {
    messagesRef.current = change(messagesRef.current)
    setMessages(messagesRef.current)
  }, [])
  const updateChat = useCallback(value => {
    // Al aceptar las claves nuevas, los mensajes cargados dejan de estar «sin verificar».
    const accepted = chatRef.current?.identityChanged && value && !value.identityChanged
    if (accepted) service.loadMessages(conversationId).then(page => update(current => mergeMessages(current, page.messages))).catch(() => {})
    chatRef.current = value
    setChat(value)
    if (value) putChat(value)
  }, [putChat, service, conversationId, update])

  const readIfVisible = useCallback(() => {
    if (document.visibilityState === 'visible' && chatRef.current?.state === 'active') markRead(conversationId)
  }, [conversationId, markRead])

  const sync = useCallback(async () => {
    let since = newest(messagesRef.current)
    for (let page = 0; since && page < 10; page++) {
      const changed = await service.syncMessages(conversationId, since)
      if (changed.length) { update(current => mergeMessages(current, changed)); readIfVisible() }
      if (changed.length < 200) return
      since = newest(messagesRef.current)
    }
  }, [service, conversationId, update, readIfVisible])

  useEffect(() => {
    let active = true
    setOpenChat(conversationId)
    Promise.all([service.getChat(conversationId), service.loadMessages(conversationId)]).then(([loadedChat, page]) => {
      if (!active) return
      if (!loadedChat) { setError('not_found'); return }
      updateChat(loadedChat)
      update(current => mergeMessages(current, page.messages))
      setHasMore(page.hasMore)
      if (loadedChat.unread_count || !loadedChat.last_read_at) readIfVisible()
    }).catch(reason => { if (active) setError(reason.code || 'network') })

    const stopListening = listen((type, detail) => {
      if (type === 'message' && detail.conversationId === conversationId) {
        const isNew = !messagesRef.current.some(message => message.id === detail.id)
        update(current => mergeMessages(current, [detail]))
        if (isNew && !detail.mine) readIfVisible()
        // Firmado con claves que no habíamos visto: hay que enseñar el aviso ya, sin esperar a escribir.
        if (!detail.mine && !detail.trusted && chatRef.current && !chatRef.current.identityChanged) service.getChat(conversationId).then(value => { if (active && value) updateChat(value) }).catch(() => {})
      } else if (type === 'read' && detail.conversationId === conversationId && detail.userId !== userId) {
        // Solo aquí: la lista lleva su propia cuenta y esta copia puede ir atrasada.
        if (chatRef.current) { chatRef.current = { ...chatRef.current, peer_last_read_at: detail.at }; setChat(chatRef.current) }
      } else if (type === 'chat' && detail.conversationId === conversationId) {
        service.getChat(conversationId).then(value => { if (active && value) updateChat(value) }).catch(() => {})
      } else if (type === 'reconnect') sync().catch(() => {})
    })
    let hiddenAt = 0
    const onVisibility = () => {
      if (document.visibilityState !== 'visible') { hiddenAt = Date.now(); return }
      readIfVisible()
      // Tras un rato en segundo plano el móvil corta la conexión: se recupera lo que falte.
      if (hiddenAt && Date.now() - hiddenAt > 30000) sync().catch(() => {})
    }
    document.addEventListener('visibilitychange', onVisibility)
    return () => {
      active = false
      setOpenChat(null)
      stopListening()
      document.removeEventListener('visibilitychange', onVisibility)
    }
  }, [conversationId, service, userId, listen, setOpenChat, update, updateChat, readIfVisible, sync])

  const loadOlder = useCallback(() => {
    if (loadingRef.current) return loadingRef.current
    const oldest = messagesRef.current.find(message => !message.local)
    if (!oldest) return Promise.resolve(false)
    setLoadingMore(true)
    loadingRef.current = service.loadMessages(conversationId, { before: oldest }).then(page => {
      update(current => mergeMessages(current, page.messages))
      setHasMore(page.hasMore)
      return page.hasMore
    }).finally(() => { loadingRef.current = null; setLoadingMore(false) })
    return loadingRef.current
  }, [service, conversationId, update])

  // Citas de mensajes que aún no están en pantalla: una sola consulta para todas.
  useEffect(() => {
    if (!messages) return
    const loaded = new Set(messages.map(message => message.id))
    const missing = [...new Set(messages.map(message => message.body?.replyTo))].filter(id => id && !loaded.has(id) && !requestedQuotes.current.has(id))
    if (!missing.length) return
    missing.forEach(id => requestedQuotes.current.add(id))
    service.loadMessagesById(conversationId, missing).then(found => {
      setQuotes(current => ({ ...current, ...Object.fromEntries(found.map(message => [message.id, message])) }))
    }).catch(() => missing.forEach(id => requestedQuotes.current.delete(id)))
  }, [messages, service, conversationId])

  const deliver = useCallback(message => {
    const run = async () => {
      try {
        let { body } = message
        if (message.source) {
          // Al reintentar, lo que ya se subió no se vuelve a subir.
          message.source.uploaded ||= await service.uploadImage(message.source)
          body = { ...message.body, image: message.source.uploaded }
        }
        const sent = await service.sendMessage({ conversationId, peerId: chatRef.current.peer.id, body, id: message.id })
        update(current => mergeMessages(current, [sent]))
      } catch (reason) {
        update(current => current.map(item => (item.id === message.id && item.local ? { ...item, local: 'failed', failure: reason.code || 'network' } : item)))
        if (reason.code) service.getChat(conversationId).then(value => value && updateChat(value)).catch(() => {})
      }
    }
    sending.current = sending.current.then(run)
  }, [service, conversationId, update, updateChat])

  /** `source`: imagen de prepareImage(); se cifra y se sube justo antes de enviar el mensaje. */
  const send = useCallback((body, source = null) => {
    const message = {
      id: crypto.randomUUID(), conversationId, senderId: userId, mine: true, createdAt: new Date().toISOString(), updatedAt: '', editedAt: null,
      deleted: false, revision: 1, body, reactions: [], trusted: true, error: null, local: 'sending', source,
    }
    update(current => [...current, message])
    deliver(message)
  }, [conversationId, userId, update, deliver])

  const retry = useCallback(message => {
    update(current => current.map(item => (item.id === message.id ? { ...item, local: 'sending', failure: null } : item)))
    deliver(message)   // Mismo id: si el primer intento sí llegó, no se duplica.
  }, [update, deliver])
  const discard = useCallback(message => update(current => current.filter(item => item.id !== message.id)), [update])

  const apply = useCallback(message => update(current => mergeMessages(current, [message])), [update])
  const edit = useCallback(async (message, text) => apply(await service.editMessage({ message, peerId: chatRef.current.peer.id, body: { ...message.body, text } })), [service, apply])
  const remove = useCallback(async message => apply(await service.deleteMessage(message.id)), [service, apply])

  const react = useCallback(async (message, emoji) => {
    const mine = message.reactions.find(item => item.userId === userId)
    const next = mine?.emoji === emoji ? null : emoji
    const rest = message.reactions.filter(item => item.userId !== userId)
    // Se ve al momento; si falla, vuelve a como estaba.
    update(current => current.map(item => (item.id === message.id ? { ...item, reactions: next ? [...rest, { userId, emoji: next }] : rest } : item)))
    try { apply(await service.reactToMessage(message, next)) } catch (reason) {
      update(current => current.map(item => (item.id === message.id ? { ...item, reactions: message.reactions } : item)))
      throw reason
    }
  }, [service, userId, update, apply])

  return { chat, updateChat, messages, quotes, hasMore, loadingMore, loadOlder, error, send, retry, discard, edit, remove, react, messagesRef }
}

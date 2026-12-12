import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useAuth } from './AuthContext'
import { MessagesContext } from './messagesStore'
import { supabase } from '../lib/supabase'
import { browserName, webKeyStore } from '../lib/dmKeyStore'
import { isNewer } from '../lib/chatPresentation'
import { setMessagesRuntime } from '../lib/messagesRuntime'
import { createPortal } from 'react-dom'
import '../pages/messages/Messages.css'

const EMPTY_UNREAD = { messages: 0, requests: 0 }
const DEFAULT_SETTINGS = { read_receipts: true, typing_indicator: true }

const sortChats = chats => [...chats].sort((a, b) => {
  if (Boolean(a.pinned_at) !== Boolean(b.pinned_at)) return a.pinned_at ? -1 : 1
  if (a.pinned_at) return b.pinned_at.localeCompare(a.pinned_at)
  return (b.last_message_at || '').localeCompare(a.last_message_at || '')
})

/**
 * Mensajes privados en toda la app: prepara las claves al entrar, mantiene la ÚNICA suscripción en tiempo
 * real y guarda la lista de chats y los no leídos. El cifrado se descarga aparte para no frenar el arranque.
 */
export function MessagesProvider({ children }) {
  const { user, profile, registerSignOutGuard } = useAuth()
  const userId = user?.id && profile ? user.id : null
  const [service, setService] = useState(null)
  const [state, setState] = useState({ status: 'idle' })
  const [attempt, setAttempt] = useState(0)
  const [unread, setUnread] = useState(EMPTY_UNREAD)
  const [chats, setChats] = useState(null)
  const [settings, setSettings] = useState(DEFAULT_SETTINGS)
  const [hasMoreChats, setHasMoreChats] = useState(false)
  const [question, setQuestion] = useState(null)
  const listeners = useRef(new Set())
  const openChat = useRef(null)
  const chatsRef = useRef(null)
  const unreadTimer = useRef(null)
  useEffect(() => { chatsRef.current = chats }, [chats])
  // «Enviar a» usa este mismo servicio desde fuera de los componentes.
  useEffect(() => { setMessagesRuntime({ service, status: state.status }) }, [service, state.status])

  const emit = useCallback((type, detail) => { listeners.current.forEach(listener => listener(type, detail)) }, [])
  /** listener(tipo, detalle): 'message' | 'read' | 'chat' | 'reconnect' | 'devices' */
  const listen = useCallback(listener => {
    listeners.current.add(listener)
    return () => { listeners.current.delete(listener) }
  }, [])

  useEffect(() => {
    if (!userId) return undefined
    let active = true
    let unsubscribe = null
    let instance = null

    const refreshUnread = () => {
      clearTimeout(unreadTimer.current)
      // Agrupa ráfagas: una consulta aunque lleguen diez mensajes seguidos.
      unreadTimer.current = setTimeout(() => {
        instance.getUnread().then(value => { if (active) setUnread(value) }).catch(() => {})
      }, 600)
    }
    const updateState = value => { if (active) setState(previous => ({ ...previous, ...value })) }

    async function refreshChat(id) {
      const chat = await instance.getChat(id).catch(() => null)
      if (!active || !chatsRef.current) return
      setChats(current => {
        const rest = current.filter(item => item.id !== id)
        return chat && chat.state !== 'rejected' && chat.last_message_at ? sortChats([...rest, chat]) : rest
      })
    }

    function receive(message) {
      emit('message', message)
      if (!message.mine) refreshUnread()
      const known = chatsRef.current?.find(chat => chat.id === message.conversationId)
      if (!chatsRef.current) return
      if (!known) { refreshChat(message.conversationId); return }
      const last = known.lastMessage
      const isNew = !last || message.createdAt > last.createdAt
      if (!isNew && !(last.id === message.id && isNewer(message, last))) return
      const reading = openChat.current === message.conversationId && document.visibilityState === 'visible'
      setChats(current => sortChats(current.map(chat => (chat.id !== message.conversationId ? chat : {
        ...chat, lastMessage: message, last_message_at: isNew ? message.createdAt : chat.last_message_at,
        archived_at: isNew ? null : chat.archived_at,
        unread_count: !isNew ? chat.unread_count : message.mine || reading ? 0 : chat.unread_count + 1,
      }))))
    }

    async function begin() {
      updateState({ status: 'starting', error: null })
      const { createDirectMessagesService } = await import('../lib/directMessagesService')
      if (!active) return
      instance = createDirectMessagesService({ client: supabase, keyStore: webKeyStore, userId, device: { name: browserName(), platform: 'web' } })
      const result = await instance.start()
      if (!active) return
      setService(instance)
      updateState(result)
      instance.getSettings().then(value => { if (active) setSettings(value) }).catch(() => {})
      // Los canales privados necesitan el token de la sesión antes de suscribirse.
      await supabase.realtime.setAuth()
      if (!active) return
      unsubscribe = instance.subscribe({
        onMessage: receive,
        onRead: detail => {
          emit('read', detail)
          if (detail.userId !== userId) return
          refreshUnread()
          setChats(current => current?.map(chat => (chat.id === detail.conversationId ? { ...chat, unread_count: 0, last_read_at: detail.at } : chat)) ?? current)
        },
        onChat: detail => { emit('chat', detail); refreshUnread(); refreshChat(detail.conversationId) },
        onDevices: () => {
          emit('devices')
          // Puede que me hayan retirado desde otro dispositivo.
          instance.start().then(updateState).catch(() => {})
        },
        onReconnect: () => {
          emit('reconnect')
          refreshUnread()
          if (chatsRef.current) instance.listChats().then(list => { if (active) setChats(sortChats(list)) }).catch(() => {})
        },
      })
      refreshUnread()
    }

    begin().catch(error => {
      console.error('No se pudieron preparar los mensajes:', error)
      updateState({ status: 'error', error: error.message })
    })

    return () => {
      active = false
      clearTimeout(unreadTimer.current)
      unsubscribe?.()
      setService(null)
      setState({ status: 'idle' })
      setUnread(EMPTY_UNREAD)
      setSettings(DEFAULT_SETTINGS)
      setChats(null)
      setHasMoreChats(false)
    }
  }, [userId, emit, attempt])

  const retry = useCallback(() => setAttempt(value => value + 1), [])

  const loadChats = useCallback(async () => {
    const list = await service.listChats()
    setHasMoreChats(list.filter(chat => !chat.pinned_at).length === 30)
    setChats(sortChats(list))
  }, [service])

  const loadMoreChats = useCallback(async () => {
    const oldest = chatsRef.current?.filter(chat => !chat.pinned_at).at(-1)
    if (!oldest) return
    const list = await service.listChats({ before: oldest.last_message_at })
    setHasMoreChats(list.length === 30)
    setChats(current => sortChats([...current.filter(chat => !list.some(item => item.id === chat.id)), ...list]))
  }, [service])

  const putChat = useCallback(chat => {
    setChats(current => {
      if (!current) return current
      const rest = current.filter(item => item.id !== chat.id)
      return chat.state !== 'rejected' && chat.last_message_at ? sortChats([...rest, chat]) : rest
    })
  }, [])

  const markRead = useCallback(async id => {
    setChats(current => current?.map(chat => (chat.id === id ? { ...chat, unread_count: 0 } : chat)) ?? current)
    // El servidor avisa con un evento «read», que actualiza el contador general.
    await service.markRead(id).catch(() => {})
  }, [service])

  const saveSettings = useCallback(async change => {
    const next = { ...settings, ...change }
    setSettings(next)
    try { await service.saveSettings({ readReceipts: next.read_receipts, typingIndicator: next.typing_indicator }) } catch (error) { setSettings(settings); throw error }
  }, [service, settings])
  const setOpenChat = useCallback(id => { openChat.current = id }, [])
  const setReady = useCallback(result => setState(previous => ({ ...previous, ...result })), [])

  /** «He sido yo»: los dispositivos nuevos dejan de avisar aquí. */
  const { newDevices } = state
  const acknowledgeDevices = useCallback(() => {
    setState(previous => ({ ...previous, newDevices: [] }))
    service.acknowledgeDevices((newDevices || []).map(device => device.id)).catch(() => {})
  }, [service, newDevices])

  /** Pregunta con el estilo de la app. Devuelve una promesa con true o false. */
  const ask = useCallback(options => new Promise(resolve => {
    setQuestion({ ...options, answer: value => { setQuestion(null); resolve(value) } })
  }), [])

  // Al cerrar sesión se borran las claves de este navegador. Sin frase guardada, antes se avisa.
  useEffect(() => registerSignOutGuard(async () => {
    if (!service || state.status !== 'ready') return true
    if (!state.hasBackup) {
      const list = chatsRef.current || await service.listChats().catch(() => [])
      if (list.length && !await ask({
        title: '¿Cerrar sesión sin guardar tu frase?',
        text: 'Las claves de tus mensajes se borran de este navegador. Si no tienes los mensajes activos en otro dispositivo, no podrás volver a leerlos. Puedes guardar tu frase de recuperación desde Mensajes.',
        confirm: 'Cerrar sesión', danger: true,
      })) return false
    }
    await service.signOutDevice()
    return true
  }), [registerSignOutGuard, service, state.status, state.hasBackup, ask])

  const value = useMemo(() => ({
    userId, service, ...state, settings, saveSettings, unread, chats, hasMoreChats, listen, retry, loadChats, loadMoreChats, putChat, markRead, setOpenChat, setReady, acknowledgeDevices, ask,
  }), [userId, service, state, settings, saveSettings, unread, chats, hasMoreChats, listen, retry, loadChats, loadMoreChats, putChat, markRead, setOpenChat, setReady, acknowledgeDevices, ask])

  return <MessagesContext.Provider value={value}>
    {children}
    {question && <ConfirmDialog {...question} />}
  </MessagesContext.Provider>
}

function ConfirmDialog({ title, text, confirm, danger, answer }) {
  useEffect(() => {
    const onKey = event => { if (event.key === 'Escape') answer(false) }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [answer])
  return createPortal(<div className="dm-dialog-backdrop" role="presentation" onMouseDown={event => { if (event.target === event.currentTarget) answer(false) }}>
    <div className="dm-dialog dm-dialog-small" role="alertdialog" aria-modal="true" aria-labelledby="dm-confirm-title">
      <h2 id="dm-confirm-title">{title}</h2>
      <p>{text}</p>
      <div className="dm-dialog-actions">
        <button type="button" className="dm-button" onClick={() => answer(false)} autoFocus>Cancelar</button>
        <button type="button" className={`dm-button ${danger ? 'is-danger' : 'is-primary'}`} onClick={() => answer(true)}>{confirm}</button>
      </div>
    </div>
  </div>, document.body)
}

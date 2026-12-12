import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useMessages } from '../../context/messagesStore'
import { useToast } from '../../components/Toast'
import { buildTimeline, keyEventText, peerBubbleColor, previewText, separatorLabel } from '../../lib/chatPresentation'
import { getVisibleAccentColor } from '../../lib/colorContrast'
import useConversation from './useConversation'
import MessageBubble from './MessageBubble'
import MessageMenu from './MessageMenu'
import Composer from './Composer'
import ChatDetails from './ChatDetails'
import { ImageViewer } from './MessageMedia'
import { MAX_IMAGES, prepareImage } from './images'
import { Avatar, Icon, Loader } from './parts'
import { chatErrorText, personName } from './helpers'

export default function ChatView({ conversationId }) {
  const navigate = useNavigate()
  const { toast } = useToast()
  const { service, userId, ask, settings } = useMessages()
  const { chat, updateChat, messages, quotes, hasMore, loadingMore, loadOlder, error, send, retry, discard, edit, remove, react, messagesRef } = useConversation(conversationId)
  const [replyTo, setReplyTo] = useState(null)
  const [editing, setEditing] = useState(null)
  const [menu, setMenu] = useState(null)
  const [highlight, setHighlight] = useState(null)
  const [away, setAway] = useState(false)
  const [images, setImages] = useState([])
  const [viewing, setViewing] = useState(null)
  const [dropping, setDropping] = useState(false)
  const [details, setDetails] = useState(null)
  const [peerTyping, setPeerTyping] = useState(false)
  const typing = useRef(null)
  const scroller = useRef(null)
  const sentinel = useRef(null)
  const composer = useRef(null)

  const peer = chat?.peer
  const peerId = peer?.id
  const timeline = useMemo(() => buildTimeline(messages || [], peerId ? service.getKeyEvents(peerId) : []), [messages, peerId, service])
  const byId = useMemo(() => new Map((messages || []).map(message => [message.id, message])), [messages])
  const lastMine = useMemo(() => (messages || []).findLast(message => message.mine && !message.deleted), [messages])
  const fail = useCallback(reason => toast({ title: chatErrorText(reason), type: 'error' }), [toast])

  // La lista va anclada abajo (column-reverse): cargar mensajes antiguos no mueve lo que se está leyendo.
  useEffect(() => {
    if (!hasMore || !sentinel.current) return undefined
    const observer = new IntersectionObserver(entries => { if (entries[0].isIntersecting) loadOlder().catch(() => {}) }, { root: scroller.current, rootMargin: '600px 0px 0px' })
    observer.observe(sentinel.current)
    return () => observer.disconnect()
    // messages.length: si la página cargada no llena la pantalla, se vuelve a comprobar.
  }, [hasMore, loadOlder, messages?.length])

  const toBottom = useCallback(behavior => scroller.current?.scrollTo({ top: 0, behavior }), [])
  const newestId = messages?.at(-1)?.id
  const newestMine = messages?.at(-1)?.mine
  useLayoutEffect(() => {
    if (newestId && newestMine) toBottom('instant')
  }, [newestId, newestMine, toBottom])

  // «Escribiendo…»: solo con el chat aceptado y si no se ha desactivado en ajustes.
  const typingAllowed = Boolean(peer && chat.state === 'active' && !chat.awaiting && !chat.blocked_by_me && settings.typing_indicator)
  useEffect(() => {
    if (!typingAllowed) return undefined
    const session = service.openTyping(conversationId, setPeerTyping)
    typing.current = session
    return () => { typing.current = null; setPeerTyping(false); session.close() }
  }, [typingAllowed, service, conversationId])
  useEffect(() => { if (newestId && !newestMine) typing.current?.clear() }, [newestId, newestMine])
  const notifyTyping = useCallback(active => typing.current?.notify(active), [])

  // Al leer el chat, sus avisos del sistema sobran.
  useEffect(() => {
    navigator.serviceWorker?.getRegistration?.().then(registration => registration?.getNotifications({ tag: `dm:${conversationId}` })).then(list => list?.forEach(item => item.close())).catch(() => {})
  }, [conversationId, newestId])

  const jumpTo = useCallback(async id => {
    // Si el original está más arriba, se van cargando páginas hasta dar con él.
    for (let page = 0; page < 25 && !messagesRef.current.some(message => message.id === id); page++) {
      if (!await loadOlder().catch(() => false) && !messagesRef.current.some(message => message.id === id)) return
    }
    setHighlight(id)
  }, [loadOlder, messagesRef])

  // Cuando el mensaje ya está pintado: se centra y se resalta un momento.
  const highlightReady = highlight !== null && byId.has(highlight)
  useLayoutEffect(() => {
    if (!highlightReady) return undefined
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    document.getElementById(`dm-${highlight}`)?.scrollIntoView({ block: 'center', behavior: reduced ? 'instant' : 'smooth' })
    const timer = setTimeout(() => setHighlight(null), 1800)
    return () => clearTimeout(timer)
  }, [highlight, highlightReady])

  const startReply = useCallback(message => { setEditing(null); setReplyTo(message); composer.current?.focus() }, [])
  const startEdit = useCallback(message => { setReplyTo(null); setEditing(message); composer.current?.focus() }, [])
  const toggleReaction = useCallback((message, emoji) => react(message, emoji).catch(fail), [react, fail])

  const submit = async text => {
    if (editing) {
      const original = editing
      setEditing(null)
      if (text !== original.body.text) await edit(original, text).catch(fail)
      return
    }
    // Cada foto es un mensaje; el texto va detrás. La respuesta acompaña al primero de todos.
    let reply = replyTo ? { replyTo: replyTo.id } : {}
    for (const image of images) {
      send({ type: 'image', image: { localUrl: image.url, preview: image.preview, width: image.full.width, height: image.full.height }, sentAt: Date.now(), ...reply }, image)
      reply = {}
    }
    if (text) send({ type: 'text', text, sentAt: Date.now(), ...reply })
    setImages([])
    setReplyTo(null)
  }
  const addImages = async files => {
    const free = MAX_IMAGES - images.length
    if (files.length > free) toast({ title: `Puedes enviar ${MAX_IMAGES} fotos a la vez`, type: 'info' })
    for (const file of files.slice(0, Math.max(0, free))) {
      try { const image = await prepareImage(file); setImages(current => [...current, image]) } catch (reason) { toast({ title: reason.message, type: 'error' }) }
    }
    composer.current?.focus()
  }
  const removeImage = id => setImages(current => current.filter(image => image.id !== id))
  const closeViewer = useCallback(() => setViewing(null), [])
  const confirmRemove = async message => {
    if (!await ask({ title: '¿Eliminar este mensaje?', text: 'Se borrará para los dos. No se puede deshacer.', confirm: 'Eliminar', danger: true })) return
    if (editing?.id === message.id) setEditing(null)
    if (replyTo?.id === message.id) setReplyTo(null)
    remove(message).catch(fail)
  }
  const editLast = () => { if (lastMine && !lastMine.local && lastMine.body?.type === 'text') startEdit(lastMine) }

  const respond = async action => {
    if (action === 'block' && !await ask({ title: `¿Bloquear a ${personName(peer)}?`, text: 'No podrá volver a escribirte. Puedes desbloquear desde Ajustes.', confirm: 'Bloquear', danger: true })) return
    try {
      const updated = await service.respondRequest(conversationId, action)
      updateChat(updated)
      if (action !== 'accept') navigate('/messages', { replace: true })
    } catch (reason) { fail(reason) }
  }
  const trustAgain = async () => {
    await service.acceptIdentity(peer.id)
    updateChat(await service.getChat(conversationId))
  }

  const unblock = async () => { try { updateChat(await service.unblock(conversationId)) } catch (reason) { fail(reason) } }

  if (error) return <section className="dm-chat is-centered"><div className="dm-empty"><h2>{error === 'not_found' ? 'Este chat no existe' : 'No se ha podido abrir el chat'}</h2><Link className="dm-button" to="/messages" replace>Volver a los chats</Link></div></section>

  const iHaveWritten = messages?.some(message => message.mine)
  const closedReason = !chat || !messages ? null
    : !peer ? 'Esta cuenta ya no existe.'
      : chat.blocked_by_me ? 'Has bloqueado a esta persona.'
        : !chat.peer_has_keys ? `${personName(peer)} todavía no ha activado los mensajes. Podrás escribirle cuando entre en la app.`
          : chat.awaiting && iHaveWritten ? 'Solicitud enviada. Podrás escribir más cuando la acepte.' : null

  // En una solicitud sin aceptar no se envían fotos.
  const canAttach = Boolean(chat && !closedReason && chat.state === 'active' && !chat.awaiting && !chat.identityChanged)
  const seenAt = chat?.peer_last_read_at
  const statusOf = message => {
    if (message.local === 'sending') return 'Enviando'
    if (message.local === 'failed') return null
    return seenAt && Date.parse(seenAt) >= Date.parse(message.createdAt) ? 'Visto' : 'Enviado'
  }

  return <section className="dm-chat" aria-label={peer ? `Chat con ${personName(peer)}` : 'Chat'} style={{ '--peer-bubble': peerBubbleColor(peer?.theme_color), '--peer-accent': getVisibleAccentColor(peer?.theme_color || '#14b8a6') }}
    onDragOver={event => { if (canAttach && [...event.dataTransfer.types].includes('Files')) { event.preventDefault(); setDropping(true) } }}
    onDragLeave={event => { if (!event.currentTarget.contains(event.relatedTarget)) setDropping(false) }}
    onDrop={event => {
      if (!canAttach) return
      event.preventDefault()
      setDropping(false)
      const files = [...event.dataTransfer.files].filter(file => file.type.startsWith('image/'))
      if (files.length) addImages(files)
    }}>
    {dropping && <div className="dm-drop"><Icon name="image" size={34} /><strong>Suelta las fotos para enviarlas</strong></div>}
    <header className="dm-chat-header">
      <Link to="/messages" className="dm-icon-button dm-back" aria-label="Volver a los chats"><Icon name="back" size={24} /></Link>
      {peer ? <Link to={`/profile/${peer.username}`} className="dm-chat-person"><Avatar person={peer} size={42} ring /><span><strong>{personName(peer)}</strong><small>@{peer.username}</small></span></Link>
        : chat && <span className="dm-chat-person"><Avatar size={42} /><span><strong>Cuenta eliminada</strong></span></span>}
      {peer && messages && <button type="button" className="dm-icon-button dm-info" onClick={() => setDetails({})} aria-label="Detalles del chat" title="Detalles"><Icon name="info" size={23} /></button>}
    </header>

    <div className="dm-scroller" ref={scroller} onScroll={event => setAway(event.currentTarget.scrollTop < -500)}>
      <div className="dm-messages" role="log" aria-live="polite">
        {hasMore && <div ref={sentinel} className="dm-sentinel">{loadingMore && <Loader label="Cargando mensajes anteriores" />}</div>}
        {messages && !hasMore && peer && <div className="dm-chat-start">
          <Avatar person={peer} size={76} ring /><strong>{personName(peer)}</strong>
          <p><Icon name="lock" size={14} /> Cifrado de extremo a extremo. Nadie más puede leer este chat, tampoco GeekSphere.</p>
        </div>}
        {!messages && <Loader label="Cargando mensajes" />}
        {timeline.map(item => (item.type === 'separator'
          ? <div key={item.key} className="dm-separator"><time dateTime={new Date(item.at).toISOString()}>{separatorLabel(item.at)}</time></div>
          : item.type === 'event' ? <button key={item.key} type="button" className="dm-event" onClick={() => setDetails({ view: 'security' })}>{keyEventText(item.kind, personName(peer))}</button>
          : <MessageBubble
            key={item.key} item={item} userId={userId} peer={peer}
            quote={item.message.body?.replyTo ? byId.get(item.message.body.replyTo) || quotes[item.message.body.replyTo] || null : undefined}
            status={item.message.id === lastMine?.id || item.message.local ? statusOf(item.message) : null}
            highlighted={highlight === item.message.id} menuOpen={menu?.message.id === item.message.id}
            canAct={!closedReason && chat?.state === 'active' && !chat?.awaiting}
            onReply={startReply} onReact={toggleReaction} onMenu={setMenu} onJump={jumpTo} onOpenImage={setViewing} hideImages={chat?.state !== 'active'} onRetry={retry} onDiscard={discard}
          />))}
        {peerTyping && <div className="dm-typing" role="status" aria-label={`${personName(peer)} está escribiendo`}><i /><i /><i /></div>}
      </div>
    </div>
    {away && <button type="button" className="dm-to-bottom" onClick={() => toBottom('smooth')} aria-label="Ir al último mensaje"><Icon name="down" /></button>}

    <footer className="dm-chat-footer">
      {chat?.identityChanged && <div className="dm-notice"><span>El código de seguridad de {personName(peer)} ha cambiado. Suele pasar al restablecer los mensajes o estrenar cuenta de mensajes. Si te extraña, pregúntale por otro medio antes de seguir.</span><button type="button" className="dm-button" onClick={trustAgain}>Entendido, continuar</button></div>}
      {chat?.state === 'pending' ? <div className="dm-request">
        <p><strong>{personName(peer)}</strong> quiere enviarte mensajes. No sabrá que has visto esto hasta que aceptes.</p>
        <div><button type="button" className="dm-button is-danger" onClick={() => respond('block')}>Bloquear</button><button type="button" className="dm-button" onClick={() => respond('reject')}>Rechazar</button><button type="button" className="dm-button is-primary" onClick={() => respond('accept')}>Aceptar</button></div>
      </div>
        : closedReason ? <p className="dm-closed">{closedReason}{peer && chat?.blocked_by_me && <> <button type="button" className="dm-link-button" onClick={unblock}>Desbloquear</button></>}</p>
          : chat && !chat.identityChanged && <Composer
            // Al empezar o terminar una edición se monta de nuevo: así el borrador no se pierde.
            key={editing?.id || 'new'} ref={composer} conversationId={conversationId} onSubmit={submit} onEditLast={editLast}
            onTyping={notifyTyping} images={images} onAddImages={canAttach ? addImages : null} onRemoveImage={removeImage}
            editing={editing} onCancelEdit={() => setEditing(null)}
            reply={replyTo && { name: replyTo.mine ? 'ti' : personName(peer), text: previewText(byId.get(replyTo.id) || replyTo), mine: replyTo.mine }} onCancelReply={() => setReplyTo(null)}
            hint={chat.awaiting ? `${personName(peer)} no te sigue: tu primer mensaje le llegará como solicitud.` : null}
          />}
    </footer>

    {viewing && <ImageViewer message={viewing} onClose={closeViewer} />}
    {details && <ChatDetails chat={chat} messages={messages} hasMore={hasMore} loadOlder={loadOlder} report={details.report} initialView={details.view} onChat={updateChat} onOpenImage={message => { setDetails(null); setViewing(message) }} onLeave={() => navigate('/messages', { replace: true })} onClose={() => setDetails(null)} />}
    {menu && <MessageMenu {...menu} userId={userId} canAct={!closedReason && chat?.state === 'active' && !chat?.awaiting} onClose={() => setMenu(null)}
      onReply={startReply} onReact={toggleReaction} onEdit={startEdit} onDelete={confirmRemove} onReport={message => setDetails({ report: message })}
      onCopy={message => navigator.clipboard.writeText(message.body.text).then(() => toast({ title: 'Mensaje copiado', type: 'copy' }), () => {})} />}
  </section>
}

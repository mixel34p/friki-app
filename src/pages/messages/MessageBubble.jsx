import { memo, useRef } from 'react'
import { isEmojiOnly, messageErrorText, messageTime, previewText, splitLinks } from '../../lib/chatPresentation'
import { CardBubble, ImageBubble } from './MessageMedia'
import { Icon } from './parts'
import { chatErrorText, personName } from './helpers'

function Text({ text }) {
  return splitLinks(text).map((part, index) => (part.url
    ? <a key={index} href={part.url} target="_blank" rel="noopener noreferrer nofollow">{part.text}</a>
    : part.text))
}

function groupReactions(reactions, userId) {
  const groups = new Map()
  for (const { emoji, userId: who } of reactions) {
    const group = groups.get(emoji) || { emoji, count: 0, mine: false }
    group.count += 1
    group.mine ||= who === userId
    groups.set(emoji, group)
  }
  return [...groups.values()]
}

const MessageBubble = memo(function MessageBubble({ item, userId, peer, quote, status, highlighted, menuOpen, canAct, onReply, onReact, onMenu, onJump, onRetry, onDiscard, onOpenImage, hideImages }) {
  const { message, first, last } = item
  const bubble = useRef(null)
  const press = useRef(null)
  const text = message.body?.type === 'text' ? message.body.text : null
  const readable = !message.deleted && !message.error
  const media = readable && ['image', 'card'].includes(message.body?.type) ? message.body.type : null
  const unavailable = !readable || (text === null && !media)
  const bigEmoji = !unavailable && !media && !message.body.replyTo && isEmojiOnly(text)
  const interactive = !message.deleted && !message.local && !message.error

  const openMenu = () => {
    const rect = bubble.current.getBoundingClientRect()
    onMenu({ message, rect: { top: rect.top, bottom: rect.bottom, left: rect.left, right: rect.right } })
  }
  const cancelPress = () => { clearTimeout(press.current?.timer); press.current = null }
  // Mantener pulsado (solo con el dedo): abre el menú. Moverse para hacer scroll lo cancela.
  const onPointerDown = event => {
    if (!interactive || event.pointerType === 'mouse') return
    cancelPress()
    press.current = { x: event.clientX, y: event.clientY, timer: setTimeout(() => { press.current = null; navigator.vibrate?.(12); openMenu() }, 420) }
  }
  const onPointerMove = event => { if (press.current && Math.hypot(event.clientX - press.current.x, event.clientY - press.current.y) > 9) cancelPress() }

  return <div id={`dm-${message.id}`} className={['dm-message', message.mine ? 'is-mine' : 'is-theirs', first && 'is-first', last && 'is-last', highlighted && 'is-highlighted', menuOpen && 'is-menu-open', message.reactions.length && 'has-reactions'].filter(Boolean).join(' ')}>
    {quote !== undefined && !message.deleted && <button type="button" className="dm-quote" onClick={() => onJump(message.body.replyTo)} disabled={!quote}>
      <small><Icon name="reply" size={13} /> {!quote ? 'Respuesta' : quote.mine ? 'Tú' : personName(peer)}</small>
      <span className={quote?.mine ? 'is-mine' : 'is-theirs'}><i>{quote ? previewText(quote) : 'Mensaje no disponible'}</i></span>
    </button>}
    <div className="dm-bubble-line">
      <div
        ref={bubble} className={`dm-bubble${unavailable ? ' is-unavailable' : ''}${bigEmoji ? ' is-emoji' : ''}${media ? ` is-${media}` : ''}${message.local ? ' is-local' : ''}`}
        onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={cancelPress} onPointerCancel={cancelPress}
        onContextMenu={event => { if (interactive && (media || !event.target.closest('a')) && !window.getSelection()?.toString()) { event.preventDefault(); cancelPress(); openMenu() } }}
        onDoubleClick={() => { if (interactive && canAct && !media) { window.getSelection()?.removeAllRanges(); onReact(message, '❤️') } }}
      >
        {message.deleted ? 'Mensaje eliminado' : message.error ? messageErrorText(message.error) : media === 'image' ? <ImageBubble message={message} hidden={hideImages} onOpen={onOpenImage} /> : media === 'card' ? <CardBubble body={message.body} /> : text === null ? 'Actualiza la app para ver este mensaje' : <Text text={text} />}
      </div>
      {interactive && <div className="dm-tools">
        {canAct && <button type="button" onClick={() => onReply(message)} aria-label="Responder" title="Responder"><Icon name="reply" size={17} /></button>}
        <button type="button" onClick={openMenu} aria-label="Reacciones y más opciones" title="Más" aria-haspopup="menu"><Icon name={canAct ? 'emoji' : 'more'} size={17} /></button>
      </div>}
    </div>
    {message.reactions.length > 0 && <div className="dm-reactions">
      {groupReactions(message.reactions, userId).map(group => <button key={group.emoji} type="button" className={group.mine ? 'is-mine' : ''} disabled={!canAct} onClick={() => onReact(message, group.emoji)} aria-pressed={group.mine} aria-label={`${group.emoji}, ${group.count}. ${group.mine ? 'Quitar mi reacción' : 'Reaccionar igual'}`}>{group.emoji}{group.count > 1 && <b>{group.count}</b>}</button>)}
    </div>}
    {message.local === 'failed' ? <div className="dm-meta is-failed">
      <span>{chatErrorText(message.failure)}</span>
      <button type="button" onClick={() => onRetry(message)}>Reintentar</button><button type="button" onClick={() => onDiscard(message)}>Descartar</button>
    </div> : (last || status || message.editedAt || !message.trusted) && <div className="dm-meta">
      {!message.trusted && <span title="Se envió con un código de seguridad que no has confirmado">Sin verificar</span>}
      {message.editedAt && !message.deleted && <span>Editado</span>}
      {last && <time dateTime={message.createdAt}>{messageTime(message.createdAt)}</time>}
      {status && !message.deleted && <span>{status}</span>}
    </div>}
  </div>
})

export default MessageBubble

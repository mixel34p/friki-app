import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import EmojiPicker from '../../components/EmojiPicker'
import { QUICK_REACTIONS } from '../../lib/chatPresentation'
import { Icon } from './parts'
import { pickerStyle } from './helpers'

export default function MessageMenu({ message, rect, userId, canAct, onClose, onReply, onReact, onEdit, onDelete, onCopy, onReport }) {
  const ref = useRef(null)
  const [picker, setPicker] = useState(false)
  const [position, setPosition] = useState(null)
  const mine = message.reactions.find(item => item.userId === userId)?.emoji

  useLayoutEffect(() => {
    if (picker) return
    const box = ref.current.getBoundingClientRect()
    const left = Math.max(8, Math.min(message.mine ? rect.right - box.width : rect.left, window.innerWidth - box.width - 8))
    const below = rect.bottom + 8 + box.height < window.innerHeight - 8
    setPosition({ left, top: below ? rect.bottom + 8 : Math.max(8, rect.top - box.height - 8) })
    ref.current.querySelector('button')?.focus({ preventScroll: true })
  }, [rect, message.mine, picker])

  useEffect(() => {
    const onKey = event => {
      if (event.key === 'Escape') { event.stopPropagation(); onClose() }
      if (!['ArrowDown', 'ArrowUp', 'ArrowLeft', 'ArrowRight'].includes(event.key) || picker) return
      event.preventDefault()
      const items = [...ref.current.querySelectorAll('button')]
      const step = ['ArrowDown', 'ArrowRight'].includes(event.key) ? 1 : -1
      items.at((items.indexOf(document.activeElement) + step) % items.length)?.focus()
    }
    document.addEventListener('keydown', onKey, true)
    window.addEventListener('resize', onClose)
    return () => { document.removeEventListener('keydown', onKey, true); window.removeEventListener('resize', onClose) }
  }, [onClose, picker])

  const run = action => () => { onClose(); action(message) }
  if (picker) return createPortal(<div className="dm-menu-backdrop">
    <EmojiPicker standardOnly disableMediaTabs onSelect={emoji => onReact(message, emoji)} onClose={onClose} style={pickerStyle(rect, message.mine)} />
  </div>, document.body)

  return createPortal(<div className="dm-menu-backdrop" onPointerDown={event => { if (event.target === event.currentTarget) onClose() }} onContextMenu={event => event.preventDefault()}>
    <div className="dm-menu" ref={ref} role="menu" aria-label="Opciones del mensaje" style={position ? position : { visibility: 'hidden' }}>
      {canAct && <div className="dm-menu-reactions">
        {QUICK_REACTIONS.map(emoji => <button key={emoji} type="button" role="menuitemcheckbox" aria-checked={mine === emoji} className={mine === emoji ? 'is-mine' : ''} onClick={() => { onClose(); onReact(message, emoji) }} aria-label={`Reaccionar con ${emoji}`}>{emoji}</button>)}
        <button type="button" role="menuitem" className="is-more" onClick={() => setPicker(true)} aria-label="Más emojis"><Icon name="more" size={18} /></button>
      </div>}
      <div className="dm-menu-actions">
        {canAct && <button type="button" role="menuitem" onClick={run(onReply)}><Icon name="reply" size={18} />Responder</button>}
        {message.body?.text && <button type="button" role="menuitem" onClick={run(onCopy)}><Icon name="copy" size={18} />Copiar texto</button>}
        {canAct && message.mine && message.body?.type === 'text' && <button type="button" role="menuitem" onClick={run(onEdit)}><Icon name="edit" size={18} />Editar</button>}
        {!message.mine && <button type="button" role="menuitem" className="is-danger" onClick={run(onReport)}><Icon name="flag" size={18} />Denunciar</button>}
        {message.mine && <button type="button" role="menuitem" className="is-danger" onClick={run(onDelete)}><Icon name="trash" size={18} />Eliminar para los dos</button>}
      </div>
    </div>
  </div>, document.body)
}

import { useImperativeHandle, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import EmojiPicker from '../../components/EmojiPicker'
import { pickerStyle } from './helpers'
import { Icon } from './parts'

const MAX_LENGTH = 4000
// Borradores solo en memoria: guardarlos en disco los dejaría sin cifrar.
const drafts = new Map()

export default function Composer({ ref, conversationId, onSubmit, onEditLast, editing, onCancelEdit, reply, onCancelReply, hint, images, onAddImages, onRemoveImage, onTyping }) {
  const [text, setText] = useState(() => editing?.body.text ?? drafts.get(conversationId) ?? '')
  const [picker, setPicker] = useState(null)
  const input = useRef(null)
  const emojiButton = useRef(null)
  const filePicker = useRef(null)
  const ready = Boolean(text.trim() || (!editing && images.length))

  useImperativeHandle(ref, () => ({ focus: () => setTimeout(() => input.current?.focus(), 0) }), [])

  useLayoutEffect(() => {
    const node = input.current
    node.style.height = 'auto'
    node.style.height = `${Math.min(node.scrollHeight, 148)}px`
  }, [text])

  const change = value => {
    setText(value)
    onTyping(Boolean(value.trim()))
    if (!editing) drafts.set(conversationId, value)
  }
  const submit = () => {
    const value = text.trim()
    if (!ready) return
    if (!editing) { drafts.delete(conversationId); setText('') }
    onTyping(false)
    onSubmit(value)
    input.current?.focus()
  }
  const onKeyDown = event => {
    // Con teclado táctil, Intro hace un salto de línea; con teclado físico, envía.
    if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing && window.matchMedia('(pointer: fine)').matches) { event.preventDefault(); submit() }
    if (event.key === 'Escape' && (editing || reply)) { event.preventDefault(); if (editing) onCancelEdit(); else onCancelReply() }
    if (event.key === 'ArrowUp' && !text && !editing) { event.preventDefault(); onEditLast() }
  }
  const insert = emoji => {
    const node = input.current
    const [start, end] = [node.selectionStart ?? text.length, node.selectionEnd ?? text.length]
    change((text.slice(0, start) + emoji + text.slice(end)).slice(0, MAX_LENGTH))
    requestAnimationFrame(() => { node.focus(); node.setSelectionRange(start + emoji.length, start + emoji.length) })
  }

  const context = editing ? { title: 'Editando mensaje', text: editing.body.text, cancel: onCancelEdit } : reply ? { title: `Respondiendo a ${reply.name}`, text: reply.text, cancel: onCancelReply, theirs: !reply.mine } : null

  return <div className="dm-composer">
    {hint && <p className="dm-composer-hint">{hint}</p>}
    {context && <div className={`dm-composer-context${context.theirs ? ' is-theirs' : ''}`}>
      <span><strong>{context.title}</strong><small>{context.text}</small></span>
      <button type="button" className="dm-icon-button" onClick={context.cancel} aria-label="Cancelar"><Icon name="close" size={18} /></button>
    </div>}
    {!editing && images.length > 0 && <div className="dm-attachments">
      {images.map(image => <span key={image.id}><img src={image.url} alt="Foto para enviar" /><button type="button" onClick={() => onRemoveImage(image.id)} aria-label="Quitar la foto"><Icon name="close" size={14} /></button></span>)}
    </div>}
    <div className="dm-composer-row">
      {onAddImages && !editing && <>
        <button type="button" className="dm-round" onClick={() => filePicker.current.click()} aria-label="Enviar fotos"><Icon name="image" size={23} /></button>
        <input ref={filePicker} type="file" accept="image/*" multiple hidden onChange={event => { onAddImages([...event.target.files]); event.target.value = '' }} />
      </>}
      <button ref={emojiButton} type="button" className="dm-round chat-emoji-btn" onClick={() => setPicker(picker ? null : emojiButton.current.getBoundingClientRect())} aria-label="Emojis" aria-expanded={Boolean(picker)}><Icon name="emoji" size={23} /></button>
      <textarea ref={input} rows={1} value={text} maxLength={MAX_LENGTH} onChange={event => change(event.target.value)} onKeyDown={onKeyDown} onPaste={event => {
        const pasted = [...event.clipboardData.files].filter(file => file.type.startsWith('image/'))
        if (pasted.length && onAddImages && !editing) { event.preventDefault(); onAddImages(pasted) }
      }} placeholder="mensaje..." aria-label="Escribe un mensaje" enterKeyHint="enter" />
      {/* preventDefault: tocar «enviar» no quita el foco, así el teclado del móvil no se cierra. */}
      <button type="button" className={`dm-round dm-send${ready ? ' is-ready' : ''}`} disabled={!ready} onPointerDown={event => event.preventDefault()} onClick={submit} aria-label={editing ? 'Guardar cambios' : 'Enviar'}><Icon name={editing ? 'check' : 'send'} size={22} /></button>
    </div>
    {picker && createPortal(<EmojiPicker standardOnly disableMediaTabs onSelect={insert} onClose={() => setPicker(null)} style={pickerStyle(picker, false)} />, document.body)}
  </div>
}

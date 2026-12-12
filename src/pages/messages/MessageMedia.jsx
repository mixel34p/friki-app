import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Link } from 'react-router-dom'
import { useMessages } from '../../context/messagesStore'
import { cardLabel, cardTitle } from '../../lib/chatCards'
import { imageFrame } from '../../lib/chatPresentation'
import { Icon } from './parts'

/** Descarga y descifra un archivo del chat. Devuelve { url, failed, retry }; la dirección solo existe en esta pestaña. */
function useEncryptedImage(file, mime, enabled = true) {
  const { service } = useMessages()
  const [state, setState] = useState({ url: null, failed: false })
  const [attempt, setAttempt] = useState(0)
  const { url: source, id, key } = file || {}
  useEffect(() => {
    if (!enabled || !source) return undefined
    let active = true
    let url = null
    service.loadFile({ url: source, id, key }).then(bytes => {
      if (!active) return
      url = URL.createObjectURL(new Blob([bytes], { type: mime }))
      setState({ url, failed: false })
    }).catch(() => { if (active) setState({ url: null, failed: true }) })
    return () => { active = false; if (url) URL.revokeObjectURL(url) }
  }, [service, source, id, key, mime, enabled, attempt])
  return { ...state, retry: () => { setState({ url: null, failed: false }); setAttempt(value => value + 1) } }
}

/** `hidden`: solicitud sin aceptar. No se descarga nada de alguien a quien aún no has aceptado. */
export function ImageBubble({ message, hidden, square, onOpen }) {
  const { image } = message.body
  const { url, failed, retry } = useEncryptedImage(image.thumb, image.mime, !image.localUrl && !hidden)
  const frame = square ? { width: '100%', ratio: 1 } : imageFrame(image, 300, 340)
  const source = image.localUrl || url
  const style = { width: frame.width, aspectRatio: frame.ratio || `${frame.width} / ${frame.height}`, backgroundImage: image.preview && !source ? `url(${image.preview})` : undefined }
  if (hidden) return <div className="dm-image is-failed" style={{ ...style, backgroundImage: undefined, cursor: 'default' }}><span>Acepta la solicitud para ver la foto</span></div>
  if (failed) return <button type="button" className="dm-image is-failed" style={style} onClick={retry}><span>No se pudo cargar la foto</span><b>Reintentar</b></button>
  return <button type="button" className="dm-image" style={style} onClick={() => { if (!message.local) onOpen(message) }} aria-label={message.local ? 'Enviando foto' : 'Ver la foto'}>
    {source && <img src={source} alt="" draggable={false} />}
    {message.local === 'sending' && <i className="dm-image-progress" aria-hidden="true" />}
  </button>
}

export function CardBubble({ body }) {
  const { card, text } = body
  const [broken, setBroken] = useState(false)
  const content = <>
    {card.image && !broken
      ? <img className={card.kind === 'profile' ? 'is-round' : ''} src={card.image} alt="" loading="lazy" referrerPolicy="no-referrer" onError={() => setBroken(true)} />
      : <span className="dm-card-blank"><Icon name={card.kind === 'profile' ? 'user' : 'card'} size={24} /></span>}
    <span className="dm-card-copy"><small>{cardLabel(card)}</small><strong>{cardTitle(card)}</strong>{card.meta && <em>{card.meta}</em>}</span>
  </>
  return <>
    {card.path ? <Link className="dm-card" to={card.path}>{content}</Link> : <span className="dm-card">{content}</span>}
    {text && <span className="dm-card-text">{text}</span>}
  </>
}

/** Foto a pantalla completa: primero la miniatura y, en cuanto llega, la grande. */
export function ImageViewer({ message, onClose }) {
  const { image } = message.body
  const thumb = useEncryptedImage(image.thumb, image.mime)
  const full = useEncryptedImage(image, image.mime)
  const close = useRef(null)
  useEffect(() => {
    const previous = document.activeElement
    close.current?.focus()
    const onKey = event => { if (event.key === 'Escape') { event.stopPropagation(); onClose() } }
    document.addEventListener('keydown', onKey, true)
    return () => { document.removeEventListener('keydown', onKey, true); previous?.focus?.() }
  }, [onClose])
  return createPortal(<div className="dm-viewer" role="dialog" aria-modal="true" aria-label="Foto" onClick={event => { if (!event.target.closest('img, a, button')) onClose() }}>
    <div className="dm-viewer-bar">
      {full.url && <a className="dm-icon-button" href={full.url} download={`geeksphere-${message.id.slice(0, 8)}.jpg`} aria-label="Descargar la foto" title="Descargar"><Icon name="download" /></a>}
      <button ref={close} type="button" className="dm-icon-button" onClick={onClose} aria-label="Cerrar"><Icon name="close" /></button>
    </div>
    {full.failed && !thumb.url ? <p>No se pudo cargar la foto. <button type="button" className="dm-button" onClick={full.retry}>Reintentar</button></p>
      : <img src={full.url || thumb.url || image.preview || undefined} alt="" style={{ aspectRatio: `${image.width} / ${image.height}`, width: `min(94vw, ${image.width}px, calc(86dvh * ${image.width / image.height}))`, filter: full.url || thumb.url ? undefined : 'blur(14px)' }} />}
  </div>, document.body)
}

// Menú de «Enviar / compartir» del navegador, como la hoja de la app pero adaptado:
// en PC una ventana centrada y en móvil una hoja que sube desde abajo.
// Lista limpia de amigos (mutuos primero) con buscador; abajo un mensaje + «Enviar» cuando eliges a alguien,
// o «Copiar enlace» y las redes si no.
import { useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Link } from 'react-router-dom'
import { useAuth } from '../context/AuthContext'
import { getShareContacts, sendSummary, sendToChats } from '../lib/chatShareService'
import './SendDialog.css'

const Icon = ({ d, size = 18, width = 2 }) => (
    <svg viewBox="0 0 24 24" width={size} height={size} fill="none" stroke="currentColor" strokeWidth={width} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={d} /></svg>
)
const PATHS = {
    close: 'M18 6 6 18M6 6l12 12',
    check: 'M5 12.5l4.5 4.5L19 7.5',
    more: 'M5 12h.01M12 12h.01M19 12h.01',
    link: 'M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71',
    download: 'M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M7 10l5 5 5-5M12 15V3',
}
const BRANDS = {
    whatsapp: { label: 'WhatsApp', color: '#25a766', viewBox: '0 0 448 512', d: 'M380.9 97.1C339 55.1 283.2 32 223.9 32c-122.4 0-222 99.6-222 222 0 39.1 10.2 77.3 29.6 111L0 480l117.7-30.9c32.4 17.7 68.9 27 106.1 27h.1c122.3 0 224.1-99.6 224.1-222 0-59.3-25.2-115-67.1-157zm-157 341.6c-33.2 0-65.7-8.9-94-25.7l-6.7-4-69.8 18.3L72 359.2l-4.4-7c-18.5-29.4-28.2-63.3-28.2-98.2 0-101.7 82.8-184.5 184.6-184.5 49.3 0 95.6 19.2 130.4 54.1 34.8 34.9 56.2 81.2 56.1 130.5 0 101.8-84.9 184.6-186.6 184.6zm101.2-138.2c-5.5-2.8-32.8-16.2-37.9-18-5.1-1.9-8.8-2.8-12.5 2.8-3.7 5.6-14.3 18-17.6 21.8-3.2 3.7-6.5 4.2-12 1.4-32.6-16.3-54-29.1-75.5-66-5.7-9.8 5.7-9.1 16.3-30.3 1.8-3.7.9-6.9-.5-9.7-1.4-2.8-12.5-30.1-17.1-41.2-4.5-10.8-9.1-9.3-12.5-9.5-3.2-.2-6.9-.2-10.6-.2-3.7 0-9.7 1.4-14.8 6.9-5.1 5.6-19.4 19-19.4 46.3 0 27.3 19.9 53.7 22.6 57.4 2.8 3.7 39.1 59.7 94.8 83.8 35.2 15.2 49 16.5 66.6 13.9 10.7-1.6 32.8-13.4 37.4-26.4 4.6-13 4.6-24.1 3.2-26.4-1.3-2.5-5-3.9-10.5-6.6z' },
    telegram: { label: 'Telegram', color: '#229ed9', viewBox: '0 0 496 512', d: 'M248,8C111.033,8,0,119.033,0,256S111.033,504,248,504,496,392.967,496,256,384.967,8,248,8ZM362.952,176.66c-3.732,39.215-19.881,134.378-28.1,178.3-3.476,18.584-10.322,24.816-16.948,25.425-14.4,1.326-25.338-9.517-39.287-18.661-21.827-14.308-34.158-23.215-55.346-37.177-24.485-16.135-8.612-25,5.342-39.5,3.652-3.793,67.107-61.51,68.335-66.746.153-.655.3-3.1-1.154-4.384s-3.59-.849-5.135-.5q-3.283.746-104.608,69.142-14.845,10.194-26.894,9.934c-8.855-.191-25.888-5.006-38.551-9.123-15.531-5.048-27.875-7.717-26.8-16.291q.84-6.7,18.45-13.7,108.446-47.248,144.628-62.3c68.872-28.647,83.183-33.623,92.511-33.789,2.052-.034,6.639.474,9.61,2.885a10.452,10.452,0,0,1,3.53,6.716A43.765,43.765,0,0,1,362.952,176.66Z' },
    x: { label: 'X', color: '#16171a', viewBox: '0 0 512 512', d: 'M389.2 48h70.6L305.6 224.2 487 464H345L233.7 318.6 106.5 464H35.8L200.7 275.5 26.8 48H172.4L272.9 180.9 389.2 48zM364.4 421.8h39.1L151.1 88h-42L364.4 421.8z' },
}
const initial = person => String(person.display_name || person.username || '?').trim().charAt(0).toUpperCase()

/**
 * `item.shareText`: texto para las redes (sin el enlace, que se añade solo).
 * `image`: { create: () => Promise<Blob>, filename } si el contenido tiene imagen (reviews, listas):
 * aparece «Imagen» para descargarla y las redes comparten la imagen + el texto.
 */
export default function SendDialog({ open, onClose, item, accent = 'var(--brand-primary)', image = null }) {
    const { user } = useAuth()
    const [contacts, setContacts] = useState(null)
    const [query, setQuery] = useState('')
    const [selected, setSelected] = useState([])
    const [message, setMessage] = useState('')
    const [sending, setSending] = useState(false)
    const [sentIds, setSentIds] = useState([])
    const [copied, setCopied] = useState(false)
    const [notice, setNotice] = useState('')
    const [closing, setClosing] = useState(false)
    const [imageBusy, setImageBusy] = useState('')
    const imagePromise = useRef(null)
    const messageRef = useRef(null)
    const url = `${window.location.origin}${item.path}`

    useEffect(() => {
        if (!open) return undefined
        setQuery(''); setSelected([]); setMessage(''); setSentIds([]); setCopied(false); setClosing(false); setImageBusy('')
        // La imagen se prepara al abrir: así compartirla después es inmediato (el navegador exige que sea al momento del toque).
        imagePromise.current = image ? image.create().catch(error => { imagePromise.current = null; throw error }) : null
        imagePromise.current?.catch(() => {})
        if (!user?.id) { setContacts([]); return undefined }
        let active = true
        setContacts(null)
        getShareContacts(user.id).then(list => { if (active) setContacts(list) }).catch(() => { if (active) setContacts([]) })
        return () => { active = false }
    }, [open, user?.id])

    useEffect(() => {
        if (!notice) return undefined
        const timer = window.setTimeout(() => setNotice(''), Math.max(2200, notice.length * 70))
        return () => window.clearTimeout(timer)
    }, [notice])

    const close = () => {
        setClosing(true)
        window.setTimeout(() => { setClosing(false); onClose() }, 180)
    }

    useEffect(() => {
        if (!open) return undefined
        const onKey = event => { if (event.key === 'Escape') close() }
        document.addEventListener('keydown', onKey)
        const overflow = document.body.style.overflow
        document.body.style.overflow = 'hidden'
        return () => { document.removeEventListener('keydown', onKey); document.body.style.overflow = overflow }
    }, [open])

    const filtered = useMemo(() => {
        const term = query.trim().toLowerCase()
        if (!contacts) return []
        if (!term) return contacts
        return contacts.filter(person => `${person.display_name || ''} ${person.username || ''}`.toLowerCase().includes(term))
    }, [contacts, query])

    const toggle = person => {
        if (sentIds.includes(person.id)) return
        setSelected(current => (current.includes(person.id) ? current.filter(id => id !== person.id) : [...current, person.id]))
        window.setTimeout(() => messageRef.current?.focus({ preventScroll: true }), 0)
    }

    const send = async () => {
        if (!selected.length || sending) return
        setSending(true)
        try {
            const recipients = (contacts || []).filter(person => selected.includes(person.id))
            const results = await sendToChats({ recipients, item, message })
            const sent = results.filter(result => result.ok).map(result => result.recipientId)
            setSentIds(current => [...current, ...sent])
            setNotice(sendSummary(recipients, results))
            // Quien ha fallado se queda elegido, por si quieres reintentar.
            setSelected(current => current.filter(id => !sent.includes(id)))
            if (sent.length === recipients.length) setMessage('')
        } catch (error) {
            setNotice(error.readable ? error.message : 'No se pudo enviar. Inténtalo de nuevo.')
        } finally {
            setSending(false)
        }
    }

    const copy = async () => {
        try { await navigator.clipboard.writeText(url) } catch { /* sin portapapeles */ }
        setCopied(true)
        setNotice('Enlace copiado')
        window.setTimeout(() => setCopied(false), 1600)
    }
    const shareText = item.shareText || 'Míralo en GeekSphere'
    const text = encodeURIComponent(shareText)
    const encoded = encodeURIComponent(url)
    const networks = [
        { key: 'whatsapp', href: `https://wa.me/?text=${encodeURIComponent(`${shareText}\n${url}`)}` },
        { key: 'telegram', href: `https://t.me/share/url?url=${encoded}&text=${text}` },
        { key: 'x', href: `https://twitter.com/intent/tweet?text=${text}&url=${encoded}` },
    ]
    const canNativeShare = typeof navigator !== 'undefined' && typeof navigator.share === 'function'
    const canShareFiles = (() => {
        try { return Boolean(navigator.canShare?.({ files: [new File([''], 'a.png', { type: 'image/png' })] })) } catch { return false }
    })()

    const getImage = () => {
        if (!imagePromise.current) imagePromise.current = image.create()
        return imagePromise.current
    }
    const downloadBlob = blob => {
        const href = URL.createObjectURL(blob)
        const link = document.createElement('a')
        link.href = href
        link.download = image.filename || 'geeksphere.png'
        link.click()
        window.setTimeout(() => URL.revokeObjectURL(href), 1500)
    }
    const downloadImage = async () => {
        if (imageBusy) return
        setImageBusy('download')
        try { downloadBlob(await getImage()); setNotice('Imagen descargada') } catch { setNotice('No se pudo generar la imagen') } finally { setImageBusy('') }
    }
    // Con imagen: se comparte la imagen + el texto (menú del sistema). Si el navegador no deja compartir archivos,
    // se descarga la imagen y se abre la red con el texto para adjuntarla.
    const shareWithImage = async (event, network) => {
        if (!image) return
        event.preventDefault()
        if (imageBusy) return
        // Se abre ya (en el mismo toque) para que el navegador no la bloquee; luego se le pone la dirección.
        const popup = canShareFiles ? null : window.open('', '_blank')
        if (popup) popup.opener = null
        setImageBusy(network.key)
        try {
            const blob = await getImage()
            if (canShareFiles) {
                const file = new File([blob], image.filename || 'geeksphere.png', { type: 'image/png' })
                await navigator.share({ files: [file], text: `${shareText}\n${url}` })
            } else {
                downloadBlob(blob)
                if (popup) popup.location.href = network.href
                else window.open(network.href, '_blank', 'noopener')
                setNotice('Imagen descargada: adjúntala en el mensaje')
            }
        } catch (error) {
            popup?.close()
            if (error?.name !== 'AbortError') setNotice('No se pudo compartir la imagen')
        } finally { setImageBusy('') }
    }
    const composing = selected.length > 0

    if (!open) return null
    return createPortal(
        <div className={`send-dialog-backdrop${closing ? ' is-closing' : ''}`} role="presentation" onMouseDown={event => { if (event.target === event.currentTarget) close() }}>
            <div className="send-dialog" role="dialog" aria-modal="true" aria-labelledby="send-dialog-title" style={{ '--send-accent': accent }}>
                <span className="send-dialog-handle" aria-hidden="true" />
                {notice && <div className="send-dialog-notice" role="status"><Icon d={PATHS.check} size={13} width={3} />{notice}</div>}

                <header className="send-dialog-header">
                    <div className="send-dialog-heading">
                        <h2 id="send-dialog-title">Enviar a</h2>
                    </div>
                    <button type="button" className="send-dialog-close" onClick={close} aria-label="Cerrar"><Icon d={PATHS.close} size={18} /></button>
                </header>

                {contacts?.length > 0 && (
                    <label className="send-dialog-search">
                        <input value={query} onChange={event => setQuery(event.target.value)} placeholder="Buscar" aria-label="Buscar personas" />
                    </label>
                )}

                <div className="send-dialog-list">
                    {contacts === null ? (
                        Array.from({ length: 5 }, (_, index) => (
                            <div key={index} className="send-dialog-row is-skeleton" aria-hidden="true">
                                <span className="send-dialog-avatar" /><span className="send-dialog-row-copy"><i /><i /></span>
                            </div>
                        ))
                    ) : !contacts.length ? (
                        <Link to={user?.id ? '/discover/users' : '/login'} className="send-dialog-empty" onClick={onClose}>
                            <strong>{user?.id ? 'Aún no sigues a nadie' : 'Inicia sesión para enviar'}</strong>
                            <span>{user?.id ? 'Sigue a gente y podrás mandarles listas, reviews y publicaciones.' : 'Podrás mandar cosas a tus amigos.'}</span>
                        </Link>
                    ) : filtered.length ? filtered.map(person => {
                        const isSelected = selected.includes(person.id)
                        const isSent = sentIds.includes(person.id)
                        const theme = person.theme_color || accent
                        return (
                            <button key={person.id} type="button" role="checkbox" aria-checked={isSelected} disabled={isSent} onClick={() => toggle(person)}
                                className={`send-dialog-row${isSelected ? ' is-selected' : ''}${isSent ? ' is-sent' : ''}`}>
                                <span className="send-dialog-avatar" style={{ '--contact-theme': theme }}>
                                    {person.avatar_url ? <img src={person.avatar_url} alt="" /> : <span>{initial(person)}</span>}
                                </span>
                                <span className="send-dialog-row-copy">
                                    <strong>
                                        <span className="send-dialog-row-name">{person.display_name || person.username}</span>
                                        <em>· {isSent ? 'Enviado' : person.mutual ? 'Amigos' : 'Sigues'}</em>
                                    </strong>
                                    <span>@{person.username}</span>
                                </span>
                                <span className="send-dialog-check" aria-hidden="true"><Icon d={PATHS.check} size={13} width={3.2} /></span>
                            </button>
                        )
                    }) : <p className="send-dialog-none">Nadie con ese nombre</p>}
                </div>

                <footer className="send-dialog-footer">
                    {composing ? (
                        <form className="send-dialog-composer" onSubmit={event => { event.preventDefault(); send() }}>
                            <textarea ref={messageRef} value={message} onChange={event => setMessage(event.target.value)} rows={1} maxLength={500}
                                placeholder="Añade un mensaje…" aria-label="Mensaje"
                                onKeyDown={event => { if (event.key === 'Enter' && !event.shiftKey) { event.preventDefault(); send() } }} />
                            <button type="submit" disabled={sending}>
                                {sending ? <span className="send-dialog-spinner" /> : null}
                                {selected.length > 1 ? `Enviar (${selected.length})` : 'Enviar'}
                            </button>
                        </form>
                    ) : (
                        <div className="send-dialog-share">
                            {image ? (
                                /* Con «Imagen» al lado no cabe el texto: solo el icono. */
                                <button type="button" className={`send-dialog-brand send-dialog-copy-icon${copied ? ' is-done' : ''}`} onClick={copy}
                                    aria-label={copied ? 'Enlace copiado' : 'Copiar enlace'} title={copied ? 'Enlace copiado' : 'Copiar enlace'}>
                                    <Icon d={copied ? PATHS.check : PATHS.link} size={18} />
                                </button>
                            ) : (
                                <button type="button" className={`send-dialog-copy${copied ? ' is-done' : ''}`} onClick={copy}>
                                    {copied ? 'Enlace copiado' : 'Copiar enlace'}
                                </button>
                            )}
                            {image && (
                                <button type="button" className="send-dialog-extra" onClick={downloadImage} disabled={Boolean(imageBusy)} title="Descargar imagen">
                                    {imageBusy === 'download' ? <span className="send-dialog-spinner" /> : <Icon d={PATHS.download} size={17} />}
                                    {imageBusy === 'download' ? 'Preparando…' : 'Imagen'}
                                </button>
                            )}
                            {networks.map(network => {
                                const brand = BRANDS[network.key]
                                return (
                                    <a key={network.key} className="send-dialog-brand" href={network.href} target="_blank" rel="noopener noreferrer" aria-label={`Compartir en ${brand.label}`} title={brand.label}
                                        onClick={event => shareWithImage(event, network)} aria-busy={imageBusy === network.key}>
                                        {imageBusy === network.key ? <span className="send-dialog-spinner" />
                                            : <svg viewBox={brand.viewBox} width="17" height="17" fill="currentColor" aria-hidden="true"><path d={brand.d} /></svg>}
                                    </a>
                                )
                            })}
                            {canNativeShare && (
                                <button type="button" className="send-dialog-brand" onClick={event => (image && canShareFiles ? shareWithImage(event, { key: 'more', href: url }) : navigator.share({ text: shareText, url }).catch(() => {}))} aria-label="Más opciones" title="Más">
                                    <Icon d={PATHS.more} size={20} width={3} />
                                </button>
                            )}
                        </div>
                    )}
                </footer>
            </div>
        </div>,
        document.body,
    )
}

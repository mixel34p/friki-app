// Lista terminada como invitado: misma línea que el menú de compartir (SendDialog).
// Vista previa de la imagen, descargarla o compartirla en redes, y crear cuenta para publicarla.
import { createPortal } from 'react-dom'
import { useEffect, useState } from 'react'
import './SendDialog.css'

const BRANDS = [
    { key: 'whatsapp', label: 'WhatsApp', viewBox: '0 0 448 512', d: 'M380.9 97.1C339 55.1 283.2 32 223.9 32c-122.4 0-222 99.6-222 222 0 39.1 10.2 77.3 29.6 111L0 480l117.7-30.9c32.4 17.7 68.9 27 106.1 27h.1c122.3 0 224.1-99.6 224.1-222 0-59.3-25.2-115-67.1-157zm-157 341.6c-33.2 0-65.7-8.9-94-25.7l-6.7-4-69.8 18.3L72 359.2l-4.4-7c-18.5-29.4-28.2-63.3-28.2-98.2 0-101.7 82.8-184.5 184.6-184.5 49.3 0 95.6 19.2 130.4 54.1 34.8 34.9 56.2 81.2 56.1 130.5 0 101.8-84.9 184.6-186.6 184.6zm101.2-138.2c-5.5-2.8-32.8-16.2-37.9-18-5.1-1.9-8.8-2.8-12.5 2.8-3.7 5.6-14.3 18-17.6 21.8-3.2 3.7-6.5 4.2-12 1.4-32.6-16.3-54-29.1-75.5-66-5.7-9.8 5.7-9.1 16.3-30.3 1.8-3.7.9-6.9-.5-9.7-1.4-2.8-12.5-30.1-17.1-41.2-4.5-10.8-9.1-9.3-12.5-9.5-3.2-.2-6.9-.2-10.6-.2-3.7 0-9.7 1.4-14.8 6.9-5.1 5.6-19.4 19-19.4 46.3 0 27.3 19.9 53.7 22.6 57.4 2.8 3.7 39.1 59.7 94.8 83.8 35.2 15.2 49 16.5 66.6 13.9 10.7-1.6 32.8-13.4 37.4-26.4 4.6-13 4.6-24.1 3.2-26.4-1.3-2.5-5-3.9-10.5-6.6z', href: text => `https://wa.me/?text=${encodeURIComponent(text)}` },
    { key: 'telegram', label: 'Telegram', viewBox: '0 0 496 512', d: 'M248,8C111.033,8,0,119.033,0,256S111.033,504,248,504,496,392.967,496,256,384.967,8,248,8ZM362.952,176.66c-3.732,39.215-19.881,134.378-28.1,178.3-3.476,18.584-10.322,24.816-16.948,25.425-14.4,1.326-25.338-9.517-39.287-18.661-21.827-14.308-34.158-23.215-55.346-37.177-24.485-16.135-8.612-25,5.342-39.5,3.652-3.793,67.107-61.51,68.335-66.746.153-.655.3-3.1-1.154-4.384s-3.59-.849-5.135-.5q-3.283.746-104.608,69.142-14.845,10.194-26.894,9.934c-8.855-.191-25.888-5.006-38.551-9.123-15.531-5.048-27.875-7.717-26.8-16.291q.84-6.7,18.45-13.7,108.446-47.248,144.628-62.3c68.872-28.647,83.183-33.623,92.511-33.789,2.052-.034,6.639.474,9.61,2.885a10.452,10.452,0,0,1,3.53,6.716A43.765,43.765,0,0,1,362.952,176.66Z', href: (text, url) => `https://t.me/share/url?url=${encodeURIComponent(url)}&text=${encodeURIComponent(text)}` },
    { key: 'x', label: 'X', viewBox: '0 0 512 512', d: 'M389.2 48h70.6L305.6 224.2 487 464H345L233.7 318.6 106.5 464H35.8L200.7 275.5 26.8 48H172.4L272.9 180.9 389.2 48zM364.4 421.8h39.1L151.1 88h-42L364.4 421.8z', href: (text, url) => `https://twitter.com/intent/tweet?text=${encodeURIComponent(text)}&url=${encodeURIComponent(url)}` },
]
const Icon = ({ d, size = 18, width = 2 }) => (
    <svg viewBox="0 0 24 24" width={size} height={size} fill="none" stroke="currentColor" strokeWidth={width} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={d} /></svg>
)
const CLOSE = 'M18 6 6 18M6 6l12 12'
const DOWNLOAD = 'M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M7 10l5 5 5-5M12 15V3'
const MORE = 'M5 12h.01M12 12h.01M19 12h.01'
const CHECK = 'M5 12.5l4.5 4.5L19 7.5'

export default function GuestListShareDialog({ open, onClose, title, imageUrl, imageLoading, imageError, filename, onRegister }) {
    const [closing, setClosing] = useState(false)
    const [busy, setBusy] = useState('')
    const [notice, setNotice] = useState('')
    const url = `${window.location.origin}/lists/new`
    const shareText = `${title || 'Mi lista'} · Hecha en GeekSphere\nHaz la tuya:`
    const canShareFiles = (() => {
        try { return Boolean(navigator.canShare?.({ files: [new File([''], 'a.png', { type: 'image/png' })] })) } catch { return false }
    })()

    useEffect(() => {
        if (!open) return undefined
        setClosing(false); setBusy(''); setNotice('')
        const onKey = event => { if (event.key === 'Escape') close() }
        document.addEventListener('keydown', onKey)
        const overflow = document.body.style.overflow
        document.body.style.overflow = 'hidden'
        return () => { document.removeEventListener('keydown', onKey); document.body.style.overflow = overflow }
    }, [open])
    useEffect(() => {
        if (!notice) return undefined
        const timer = window.setTimeout(() => setNotice(''), 2200)
        return () => window.clearTimeout(timer)
    }, [notice])

    const close = () => {
        setClosing(true)
        window.setTimeout(() => { setClosing(false); onClose() }, 180)
    }
    const download = () => {
        if (!imageUrl) return
        const link = document.createElement('a')
        link.href = imageUrl
        link.download = filename || 'lista.png'
        link.click()
        setNotice('Imagen descargada')
    }
    const share = async (event, brand) => {
        if (!imageUrl) { event.preventDefault(); return }
        event.preventDefault()
        if (busy) return
        const href = brand ? brand.href(shareText, url) : url
        const popup = canShareFiles ? null : window.open('', '_blank')
        if (popup) popup.opener = null
        setBusy(brand?.key || 'more')
        try {
            const blob = await fetch(imageUrl).then(response => response.blob())
            if (canShareFiles) {
                await navigator.share({ files: [new File([blob], filename || 'lista.png', { type: 'image/png' })], text: `${shareText} ${url}` })
            } else {
                download()
                if (popup) popup.location.href = href
                setNotice('Imagen descargada: adjúntala en el mensaje')
            }
        } catch (error) {
            popup?.close()
            if (error?.name !== 'AbortError') setNotice('No se pudo compartir la imagen')
        } finally { setBusy('') }
    }

    if (!open) return null
    return createPortal(
        <div className={`send-dialog-backdrop${closing ? ' is-closing' : ''}`} role="presentation" onMouseDown={event => { if (event.target === event.currentTarget) close() }}>
            <div className="send-dialog guest-share-dialog" role="dialog" aria-modal="true" aria-labelledby="guest-share-title" style={{ '--send-accent': 'var(--brand-primary)' }}>
                <span className="send-dialog-handle" aria-hidden="true" />
                {notice && <div className="send-dialog-notice" role="status"><Icon d={CHECK} size={13} width={3} />{notice}</div>}

                <header className="send-dialog-header">
                    <div className="send-dialog-heading">
                        <h2 id="guest-share-title">Tu lista está lista</h2>
                    </div>
                    <button type="button" className="send-dialog-close" onClick={close} aria-label="Cerrar"><Icon d={CLOSE} size={18} /></button>
                </header>

                <div className="guest-share-body">
                    <div className="guest-share-preview">
                        {imageLoading ? <span className="guest-share-loading"><span className="send-dialog-spinner" />Generando imagen…</span>
                            : imageUrl ? <img src={imageUrl} alt={`Vista previa de ${title || 'tu lista'}`} />
                                : <span className="guest-share-loading">{imageError || 'La vista previa aparecerá aquí.'}</span>}
                    </div>

                </div>

                <footer className="send-dialog-footer">
                    <div className="send-dialog-share">
                        <button type="button" className="send-dialog-copy guest-share-download" onClick={download} disabled={!imageUrl}>
                            <Icon d={DOWNLOAD} size={17} />Descargar imagen
                        </button>
                        {BRANDS.map(brand => (
                            <a key={brand.key} className="send-dialog-brand" href={brand.href(shareText, url)} target="_blank" rel="noopener noreferrer"
                                onClick={event => share(event, brand)} aria-label={`Compartir en ${brand.label}`} title={brand.label} aria-disabled={!imageUrl}>
                                {busy === brand.key ? <span className="send-dialog-spinner" />
                                    : <svg viewBox={brand.viewBox} width="17" height="17" fill="currentColor" aria-hidden="true"><path d={brand.d} /></svg>}
                            </a>
                        ))}
                        {canShareFiles && (
                            <button type="button" className="send-dialog-brand" onClick={event => share(event, null)} aria-label="Más opciones" title="Más" disabled={!imageUrl}>
                                {busy === 'more' ? <span className="send-dialog-spinner" /> : <Icon d={MORE} size={20} width={3} />}
                            </button>
                        )}
                    </div>
                    <button type="button" className="guest-share-register" onClick={onRegister}>Crear cuenta y publicarla</button>
                    <a className="guest-share-kofi" href="https://ko-fi.com/mixel34" target="_blank" rel="noopener noreferrer">¿Quieres apoyar? <strong>Invítanos a un café en Ko-fi</strong></a>
                </footer>
            </div>
        </div>,
        document.body,
    )
}

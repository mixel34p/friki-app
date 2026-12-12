import { useCallback, useEffect, useRef, useState } from 'react'
import { useMessages } from '../../context/messagesStore'
import { Icon, Loader } from './parts'
import { chatErrorText } from './helpers'

const REASONS = {
  new_device: 'Tus mensajes van cifrados y este navegador todavía no tiene la clave para leerlos.',
  revoked: 'Has quitado el acceso a este navegador desde otro dispositivo. Puedes volver a activarlo.',
  identity_changed: 'Has restablecido tus mensajes en otro dispositivo. Activa este de nuevo para seguir.',
}

/** Código para aprobar este navegador desde otro dispositivo, en QR y en texto. */
function LinkPanel({ onReady }) {
  const { service, listen } = useMessages()
  const [link, setLink] = useState(null)
  const [image, setImage] = useState(null)
  const [error, setError] = useState(null)
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    let active = true
    let current = null
    let finished = false
    let checking = false
    const check = async () => {
      if (!current || checking || finished) return
      checking = true
      try {
        const result = await current.complete()
        if (result.status === 'ready' && active) { finished = true; onReady(result) }
      } catch (reason) { if (active) setError(chatErrorText(reason)) } finally { checking = false }
    }
    service.requestLink().then(async created => {
      current = created
      if (!active) { created.cancel().catch(() => {}); return }
      setLink(created)
      const { default: QRCode } = await import('qrcode')
      const url = await QRCode.toDataURL(`geeksphere-link:${created.code}`, { margin: 1, width: 400, color: { dark: '#0a0a0c', light: '#ffffff' } })
      if (active) setImage(url)
    }).catch(reason => { if (active) setError(chatErrorText(reason)) })
    const stop = listen(type => { if (type === 'devices' || type === 'reconnect') check() })
    const onVisible = () => { if (document.visibilityState === 'visible') check() }
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      active = false
      stop()
      document.removeEventListener('visibilitychange', onVisible)
      if (current && !finished) current.cancel().catch(() => {})
    }
  }, [service, listen, onReady, attempt])

  if (error) return <div className="dm-gate-panel">
    <p className="dm-error" role="alert">{error}</p>
    <button type="button" className="dm-button" onClick={() => { setError(null); setLink(null); setImage(null); setAttempt(value => value + 1) }}>Crear otro código</button>
  </div>
  if (!link) return <div className="dm-gate-panel"><Loader label="Creando el código" /></div>
  return <div className="dm-gate-panel dm-link">
    {image && <img src={image} alt="Código QR para aprobar este navegador" />}
    <ol>
      <li>Abre <strong>Mensajes</strong> en un dispositivo donde ya los leas.</li>
      <li>Toca la llave y elige <strong>Aprobar un dispositivo</strong>.</li>
      <li>Escanea el QR con el móvil o escribe este código:</li>
    </ol>
    <code>{link.code}</code>
    <div className="dm-waiting"><Loader label="Esperando" /> Esperando a que lo apruebes. No cierres esta pantalla.</div>
  </div>
}

export default function KeysGate() {
  const { service, reason, hasBackup, setReady, ask } = useMessages()
  const [mode, setMode] = useState(hasBackup ? 'phrase' : 'link')
  const [phrase, setPhrase] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  const mounted = useRef(true)
  useEffect(() => { mounted.current = true; return () => { mounted.current = false } }, [])

  const restore = async event => {
    event.preventDefault()
    setBusy(true)
    setError(null)
    try { setReady({ ...await service.restoreFromPhrase(phrase), hasBackup: true }) } catch (failure) {
      if (mounted.current) { setError(chatErrorText(failure)); setBusy(false) }
    }
  }
  const onLinked = useCallback(result => setReady(result), [setReady])
  const reset = async () => {
    if (!await ask({
      title: '¿Empezar de cero?',
      text: 'Perderás para siempre todos tus mensajes anteriores: nadie podrá recuperarlos, tampoco nosotros. Tus otros dispositivos dejarán de tener acceso y tus contactos verán que tu código de seguridad ha cambiado.',
      confirm: 'Perder mis mensajes y empezar', danger: true,
    })) return
    setBusy(true)
    setError(null)
    try { setReady({ ...await service.resetIdentity(), hasBackup: false }) } catch (failure) {
      if (mounted.current) { setError(chatErrorText(failure)); setBusy(false) }
    }
  }

  return <div className="dm-gate">
    <span className="dm-gate-icon"><Icon name="lock" size={26} /></span>
    <h1>Activa tus mensajes aquí</h1>
    <p>{REASONS[reason] || REASONS.new_device}</p>

    <div className="dm-tabs" role="tablist">
      {hasBackup && <button type="button" role="tab" aria-selected={mode === 'phrase'} onClick={() => setMode('phrase')}>Con mi frase</button>}
      <button type="button" role="tab" aria-selected={mode === 'link'} onClick={() => setMode('link')}>Desde otro dispositivo</button>
    </div>

    {mode === 'phrase' ? <form className="dm-gate-panel" onSubmit={restore}>
      <label htmlFor="dm-phrase">Escribe las 8 palabras de tu frase de recuperación</label>
      <textarea id="dm-phrase" rows={3} value={phrase} onChange={event => setPhrase(event.target.value)} autoCapitalize="none" autoCorrect="off" autoComplete="off" spellCheck={false} disabled={busy} />
      <button type="submit" className="dm-button is-primary" disabled={busy || !phrase.trim()}>{busy ? 'Comprobando…' : 'Recuperar mis mensajes'}</button>
    </form> : <LinkPanel onReady={onLinked} />}

    {error && <p className="dm-error" role="alert">{error}</p>}
    <button type="button" className="dm-link-button" onClick={reset} disabled={busy}>No tengo la frase ni otro dispositivo</button>
  </div>
}

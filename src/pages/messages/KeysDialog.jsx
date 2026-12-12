import { useCallback, useEffect, useState } from 'react'
import { useMessages } from '../../context/messagesStore'
import { useToast } from '../../components/Toast'
import { listTime } from '../../lib/chatPresentation'
import { Dialog, Icon, Loader } from './parts'
import { chatErrorText } from './helpers'

const plain = text => text.normalize('NFD').replace(/[̀-ͯ]/g, '').trim().toLowerCase()

function PhraseView({ onDone }) {
  const { service, hasBackup, setReady } = useMessages()
  const { toast } = useToast()
  const [phrase, setPhrase] = useState(null)
  const [busy, setBusy] = useState(false)
  const [check, setCheck] = useState(null)
  const [answer, setAnswer] = useState('')
  const [wrong, setWrong] = useState(false)

  const create = async () => {
    setBusy(true)
    try {
      setPhrase(await service.createRecovery())
      setReady({ hasBackup: true })
    } catch (error) { toast({ title: chatErrorText(error), type: 'error' }) } finally { setBusy(false) }
  }

  if (!phrase) return <div className="dm-keys-view">
    <p>Son 8 palabras que abren tus mensajes en un dispositivo nuevo. Apúntalas en un sitio seguro: en papel o en un gestor de contraseñas.</p>
    <p><strong>Nosotros no la tenemos.</strong> Si la pierdes y tampoco te queda ningún dispositivo con los mensajes activos, no se podrán recuperar.</p>
    {hasBackup && <p className="dm-note">Ya tienes una frase. Si creas otra, la anterior deja de funcionar.</p>}
    <button type="button" className="dm-button is-primary" onClick={create} disabled={busy}>{busy ? 'Creando…' : hasBackup ? 'Crear otra frase' : 'Crear mi frase'}</button>
  </div>

  const words = phrase.split(' ')
  if (check !== null) return <form className="dm-keys-view" onSubmit={event => {
    event.preventDefault()
    if (plain(answer) !== plain(words[check])) { setWrong(true); return }
    toast({ title: 'Frase guardada', type: 'success' })
    onDone()
  }}>
    <label htmlFor="dm-word">Para comprobar que la has apuntado, escribe la palabra número {check + 1}</label>
    <input id="dm-word" className="dm-input" value={answer} onChange={event => { setAnswer(event.target.value); setWrong(false) }} autoFocus autoCapitalize="none" autoComplete="off" spellCheck={false} />
    {wrong && <p className="dm-error" role="alert">Esa no es la palabra número {check + 1}.</p>}
    <div className="dm-dialog-actions">
      <button type="button" className="dm-button" onClick={() => setCheck(null)}>Ver la frase</button>
      <button type="submit" className="dm-button is-primary" disabled={!answer.trim()}>Comprobar</button>
    </div>
  </form>

  return <div className="dm-keys-view">
    <p>Apunta las 8 palabras en orden. No volverán a mostrarse.</p>
    <ol className="dm-phrase">{words.map((word, index) => <li key={index}>{word}</li>)}</ol>
    <div className="dm-dialog-actions">
      <button type="button" className="dm-button" onClick={() => navigator.clipboard.writeText(phrase).then(() => toast({ title: 'Frase copiada', type: 'copy' }), () => {})}><Icon name="copy" size={17} />Copiar</button>
      <button type="button" className="dm-button is-primary" onClick={() => { setAnswer(''); setWrong(false); setCheck(Math.floor(Math.random() * words.length)) }}>Ya la tengo apuntada</button>
    </div>
  </div>
}

function ApproveView({ onDone }) {
  const { service } = useMessages()
  const { toast } = useToast()
  const [code, setCode] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  const approve = async event => {
    event.preventDefault()
    setBusy(true)
    setError(null)
    try {
      const device = await service.approveLink(code)
      toast({ title: `${device.name} ya puede leer tus mensajes`, type: 'success' })
      onDone()
    } catch (reason) { setError(chatErrorText(reason)); setBusy(false) }
  }
  return <form className="dm-keys-view" onSubmit={approve}>
    <p>Abre Mensajes en el dispositivo nuevo, elige <strong>Desde otro dispositivo</strong> y escribe aquí el código que aparece.</p>
    <p className="dm-note">Hazlo solo con un dispositivo tuyo que tengas delante. Quien tenga ese código podrá leer todos tus mensajes: nadie de GeekSphere te lo va a pedir nunca.</p>
    <input className="dm-input dm-code-input" value={code} onChange={event => { setCode(event.target.value.toUpperCase()); setError(null) }} placeholder="XXXXX-XXXXX-XXXXX-XXXXX-XXXXX-X" aria-label="Código del dispositivo nuevo" autoFocus autoComplete="off" spellCheck={false} />
    {error && <p className="dm-error" role="alert">{error}</p>}
    <button type="submit" className="dm-button is-primary" disabled={busy || !code.trim()}>{busy ? 'Comprobando…' : 'Aprobar dispositivo'}</button>
  </form>
}

function DevicesView({ onDone }) {
  const { service, ask, listen, retry } = useMessages()
  const { toast } = useToast()
  const [devices, setDevices] = useState(null)
  const load = useCallback(() => service.listDevices().then(setDevices).catch(() => setDevices([])), [service])
  useEffect(() => { load(); return listen(type => { if (type === 'devices') load() }) }, [load, listen])
  const revoke = async device => {
    if (!await ask({ title: `¿Quitar ${device.name}?`, text: 'Dejará de recibir y enviar mensajes. Los que ya haya leído pueden seguir en ese dispositivo. Si lo has perdido, cambia también la contraseña de tu cuenta.', confirm: 'Quitar', danger: true })) return
    try { await service.revokeDevice(device.id); load() } catch (error) { toast({ title: chatErrorText(error), type: 'error' }) }
  }
  const reset = async () => {
    if (!await ask({
      title: '¿Cambiar todas tus claves?',
      text: 'Perderás para siempre todos tus mensajes anteriores: nadie podrá recuperarlos. Solo este dispositivo seguirá activo, tu frase dejará de valer y tus contactos verán que tu código de seguridad ha cambiado.',
      confirm: 'Perder mis mensajes y cambiarlas', danger: true,
    })) return
    try { await service.resetIdentity(); onDone(); retry() } catch (error) { toast({ title: chatErrorText(error), type: 'error' }) }
  }
  if (!devices) return <Loader label="Cargando dispositivos" />
  return <><ul className="dm-devices">{devices.map(device => <li key={device.id}>
    <Icon name="devices" size={20} />
    <span><strong>{device.name}</strong><small>{device.current ? 'Este dispositivo' : `Última vez: ${listTime(device.last_seen_at)}`} · Desde: {listTime(device.created_at)}</small></span>
    {!device.current && <button type="button" className="dm-button" onClick={() => revoke(device)}>Quitar</button>}
  </li>)}</ul>
    <div className="dm-reset"><p>¿Alguien ha tenido tu frase o uno de tus dispositivos? Quitarlo no basta: cambia tus claves.</p>
      <button type="button" className="dm-link-button" onClick={reset}>Cambiar todas mis claves</button></div></>
}

function PrivacyView() {
  const { settings, saveSettings } = useMessages()
  const { toast } = useToast()
  const toggle = change => saveSettings(change).catch(error => toast({ title: chatErrorText(error), type: 'error' }))
  return <div className="dm-keys-view">
    <label className="dm-check"><input type="checkbox" role="switch" checked={settings.read_receipts} onChange={event => toggle({ read_receipts: event.target.checked })} />
      <span><strong>Mostrar «visto»</strong><small>Si lo desactivas, tampoco verás si los demás han leído tus mensajes.</small></span></label>
    <label className="dm-check"><input type="checkbox" role="switch" checked={settings.typing_indicator} onChange={event => toggle({ typing_indicator: event.target.checked })} />
      <span><strong>Mostrar «escribiendo»</strong><small>Si lo desactivas, tampoco verás cuándo escriben los demás.</small></span></label>
  </div>
}

const VIEWS = {
  privacy: { title: 'Privacidad', View: PrivacyView },
  phrase: { title: 'Frase de recuperación', View: PhraseView },
  approve: { title: 'Aprobar un dispositivo', View: ApproveView },
  devices: { title: 'Tus dispositivos', View: DevicesView },
}

export default function KeysDialog({ initialView = null, onClose }) {
  const { hasBackup } = useMessages()
  const [view, setView] = useState(initialView)
  const { title, View } = VIEWS[view] || { title: 'Seguridad y privacidad' }
  const option = (id, icon, name, description) => <button type="button" onClick={() => setView(id)}><Icon name={icon} size={21} /><span><strong>{name}</strong><small>{description}</small></span></button>
  return <Dialog title={title} onClose={onClose}>
    {View ? <View onDone={onClose} /> : <div className="dm-options">
      {option('privacy', 'eye', 'Privacidad', 'Elige si los demás ven «visto» y «escribiendo».')}
      {option('phrase', 'key', 'Frase de recuperación', hasBackup ? 'La tienes creada. Puedes cambiarla.' : 'Aún no la has creado. Sin ella puedes perder tus mensajes.')}
      {option('approve', 'check', 'Aprobar un dispositivo', 'Activa tus mensajes en otro navegador o en el móvil.')}
      {option('devices', 'devices', 'Tus dispositivos', 'Mira cuáles tienen acceso y quita los que no uses.')}
    </div>}
  </Dialog>
}

import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useMessages } from '../../context/messagesStore'
import { useToast } from '../../components/Toast'
import { cardLabel, cardTitle } from '../../lib/chatCards'
import { isMuted, MUTE_OPTIONS, muteUntil, previewText, REPORT_REASONS } from '../../lib/chatPresentation'
import { ImageBubble } from './MessageMedia'
import SecurityView from './SecurityView'
import { Avatar, Dialog, Icon } from './parts'
import { chatErrorText, personName } from './helpers'

const Row = ({ icon, title, text, danger, ...props }) => <button type="button" className={danger ? 'is-danger' : ''} {...props}><Icon name={icon} size={21} /><span><strong>{title}</strong>{text && <small>{text}</small>}</span></button>

function MuteView({ onPick }) {
  return <div className="dm-options">
    {MUTE_OPTIONS.map(([label, hours]) => <Row key={label} icon="mute" title={label} onClick={() => onPick(muteUntil(hours))} />)}
  </div>
}

function ReportView({ peer, messages, focus, onSend }) {
  const [reason, setReason] = useState('')
  const [details, setDetails] = useState('')
  const [attach, setAttach] = useState(true)
  const [busy, setBusy] = useState(false)
  // Los últimos 15, o los de alrededor del mensaje que se ha elegido denunciar.
  const readable = messages.filter(message => message.body && !message.local)
  const at = focus ? readable.findIndex(message => message.id === focus.id) : readable.length - 1
  const evidence = readable.slice(Math.max(0, at - 14), at + (focus ? 6 : 1))
  return <form className="dm-keys-view" onSubmit={async event => {
    event.preventDefault()
    setBusy(true)
    if (!await onSend({ reason, details: details.trim(), messages: attach ? evidence : [] })) setBusy(false)
  }}>
    <fieldset className="dm-reasons">
      <legend>¿Qué ocurre con {personName(peer)}?</legend>
      {REPORT_REASONS.map(([id, label]) => <label key={id}><input type="radio" name="reason" value={id} checked={reason === id} onChange={() => setReason(id)} />{label}</label>)}
    </fieldset>
    <textarea className="dm-input" rows={3} maxLength={1000} value={details} onChange={event => setDetails(event.target.value)} placeholder="Cuéntanos algo más (opcional)" aria-label="Más detalles" />
    {evidence.length > 0 && <label className="dm-check"><input type="checkbox" checked={attach} onChange={event => setAttach(event.target.checked)} />
      <span><strong>Adjuntar {evidence.length === 1 ? 'el mensaje' : `${evidence.length} mensajes`}</strong><small>Se enviarán descifrados para que podamos revisarlos. Sin ellos no podemos ver qué ha pasado, porque el chat está cifrado.</small></span></label>}
    <button type="submit" className="dm-button is-danger" disabled={!reason || busy}>{busy ? 'Enviando…' : 'Enviar denuncia'}</button>
  </form>
}

function SharedView({ messages, hasMore, loadOlder, onOpenImage, onClose }) {
  const [busy, setBusy] = useState(false)
  const images = messages.filter(message => message.body?.type === 'image' && !message.local).reverse()
  const cards = messages.filter(message => message.body?.type === 'card').reverse()
  const more = async () => { setBusy(true); await loadOlder().catch(() => {}); setBusy(false) }
  return <div className="dm-shared">
    {images.length > 0 && <div className="dm-shared-images">{images.map(message => <ImageBubble key={message.id} message={message} square onOpen={onOpenImage} />)}</div>}
    {cards.length > 0 && <div className="dm-options">{cards.map(({ id, body: { card } }) => {
      const content = <><Icon name="card" size={20} /><span><strong>{cardTitle(card)}</strong><small>{cardLabel(card)}{card.meta ? ` · ${card.meta}` : ''}</small></span></>
      return card.path ? <Link key={id} to={card.path} onClick={onClose}>{content}</Link> : <div key={id}>{content}</div>
    })}</div>}
    {!images.length && !cards.length && <p className="dm-shared-empty">{hasMore ? 'No hay nada en los mensajes recientes.' : 'Aún no habéis compartido fotos ni contenido.'}</p>}
    {hasMore && <button type="button" className="dm-button" onClick={more} disabled={busy}>{busy ? 'Buscando…' : 'Buscar en mensajes anteriores'}</button>}
  </div>
}

const TITLES = { mute: 'Silenciar durante', report: 'Denunciar', shared: 'Contenido compartido', security: 'Código de seguridad' }

/** Detalles del chat (botón «i»). `report`: mensaje concreto que se quiere denunciar. */
export default function ChatDetails({ chat, messages, hasMore, loadOlder, report = null, initialView = null, onChat, onOpenImage, onLeave, onClose }) {
  const { service, ask } = useMessages()
  const { toast } = useToast()
  const [view, setView] = useState(report ? 'report' : initialView)
  const { peer } = chat
  const muted = isMuted(chat)
  const fail = reason => toast({ title: chatErrorText(reason), type: 'error' })

  const prefs = async (change, notice) => {
    try { onChat(await service.setPrefs(chat.id, change)); if (notice) toast({ title: notice, type: 'success' }) } catch (reason) { fail(reason) }
  }
  const toggleBlock = async () => {
    if (!chat.blocked_by_me && !await ask({ title: `¿Bloquear a ${personName(peer)}?`, text: 'No podrá escribirte ni verá si lees sus mensajes. No le avisaremos.', confirm: 'Bloquear', danger: true })) return
    try { onChat(chat.blocked_by_me ? await service.unblock(chat.id) : await service.respondRequest(chat.id, 'block')) } catch (reason) { fail(reason) }
  }
  const sendReport = async data => {
    try { await service.reportChat(chat.id, data) } catch (reason) { fail(reason); return false }
    onClose()
    toast({ title: 'Denuncia enviada', message: 'La revisaremos. Gracias por avisar.', type: 'success' })
    if (!chat.blocked_by_me && await ask({ title: `¿Bloquear también a ${personName(peer)}?`, text: 'Dejará de poder escribirte.', confirm: 'Bloquear', danger: true })) {
      try { onChat(await service.respondRequest(chat.id, 'block')) } catch (reason) { fail(reason) }
    }
    return true
  }

  return <Dialog title={TITLES[view] || 'Detalles'} onClose={onClose}>
    {view === 'mute' ? <MuteView onPick={until => { prefs({ muted_until: until }, 'Chat silenciado'); setView(null) }} />
      : view === 'report' ? <ReportView peer={peer} messages={messages} focus={report} onSend={sendReport} />
        : view === 'shared' ? <SharedView messages={messages} hasMore={hasMore} loadOlder={loadOlder} onOpenImage={onOpenImage} onClose={onClose} />
          : view === 'security' ? <SecurityView chat={chat} onChat={onChat} /> : <>
            <Link className="dm-details-person" to={`/profile/${peer.username}`}><Avatar person={peer} size={84} ring /><strong>{personName(peer)}</strong><small>@{peer.username} · Ver perfil</small></Link>
            <div className="dm-options">
              {muted ? <Row icon="bell" title="Volver a recibir avisos" text="Este chat está silenciado" onClick={() => prefs({ muted_until: null }, 'Avisos activados')} />
                : <Row icon="mute" title="Silenciar" text="Sigues recibiendo mensajes, pero sin avisos" onClick={() => setView('mute')} />}
              <Row icon="pin" title={chat.pinned_at ? 'Dejar de fijar' : 'Fijar arriba'} onClick={() => prefs({ pinned: !chat.pinned_at })} />
              <Row icon="archive" title={chat.archived_at ? 'Sacar del archivo' : 'Archivar'} text={chat.archived_at ? null : 'Vuelve a la lista si llega un mensaje'} onClick={async () => { await prefs({ archived: !chat.archived_at }); if (!chat.archived_at) onLeave() }} />
              <Row icon="image" title="Contenido compartido" text="Fotos, listas, obras y demás" onClick={() => setView('shared')} />
              {chat.peer_has_keys && <Row icon="lock" title="Código de seguridad" text={chat.verified ? 'Verificado' : 'Comprueba que nadie se ha colado en el chat'} onClick={() => setView('security')} />}
              <Row icon="block" danger title={chat.blocked_by_me ? 'Desbloquear' : 'Bloquear'} onClick={toggleBlock} />
              <Row icon="flag" danger title="Denunciar" onClick={() => setView('report')} />
            </div>
          </>}
  </Dialog>
}

/** Menú de una fila de la lista (clic derecho o mantener pulsado). */
export function ChatRowMenu({ chat, onClose }) {
  const { service, putChat } = useMessages()
  const { toast } = useToast()
  const [muting, setMuting] = useState(false)
  const change = async prefs => { onClose(); try { putChat(await service.setPrefs(chat.id, prefs)) } catch (reason) { toast({ title: chatErrorText(reason), type: 'error' }) } }
  return <Dialog title={muting ? TITLES.mute : personName(chat.peer)} onClose={onClose} className="dm-row-menu">
    {muting ? <MuteView onPick={until => change({ muted_until: until })} /> : <>
      <p className="dm-row-menu-last">{previewText(chat.lastMessage)}</p>
      <div className="dm-options">
        <Row icon="pin" title={chat.pinned_at ? 'Dejar de fijar' : 'Fijar arriba'} onClick={() => change({ pinned: !chat.pinned_at })} />
        {isMuted(chat) ? <Row icon="bell" title="Volver a recibir avisos" onClick={() => change({ muted_until: null })} /> : <Row icon="mute" title="Silenciar" onClick={() => setMuting(true)} />}
        <Row icon="archive" title={chat.archived_at ? 'Sacar del archivo' : 'Archivar'} onClick={() => change({ archived: !chat.archived_at })} />
      </div>
    </>}
  </Dialog>
}

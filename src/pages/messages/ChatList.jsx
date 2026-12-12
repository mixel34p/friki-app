import { useEffect, useMemo, useRef, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { useMessages } from '../../context/messagesStore'
import { isMuted, listTime, previewText } from '../../lib/chatPresentation'
import { getVisibleAccentColor } from '../../lib/colorContrast'
import { Avatar, Icon, Loader } from './parts'
import { personName } from './helpers'
import { ChatRowMenu } from './ChatDetails'
import NewChatDialog from './NewChatDialog'
import KeysDialog from './KeysDialog'

const plain = text => String(text || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()

function ChatRow({ chat, active, onMenu }) {
  const press = useRef(null)
  const held = useRef(false)
  const cancel = () => clearTimeout(press.current)
  const unread = chat.unread_count > 0
  const last = chat.lastMessage
  return <Link to={`/messages/${chat.id}`} className={`dm-row${active ? ' is-active' : ''}${unread ? ' is-unread' : ''}${isMuted(chat) ? ' is-muted-chat' : ''}`} aria-current={active ? 'page' : undefined} style={{ '--peer-accent': getVisibleAccentColor(chat.peer?.theme_color || '#14b8a6') }}
    onContextMenu={event => { event.preventDefault(); cancel(); onMenu(chat) }}
    onPointerDown={event => { held.current = false; if (event.pointerType !== 'mouse') press.current = setTimeout(() => { held.current = true; navigator.vibrate?.(12); onMenu(chat) }, 450) }}
    onPointerMove={event => { if (Math.abs(event.movementY) > 3 || Math.abs(event.movementX) > 3) cancel() }} onPointerUp={cancel} onPointerCancel={cancel} onPointerLeave={cancel}
    onClick={event => { if (held.current) { event.preventDefault(); held.current = false } }}>
    <Avatar person={chat.peer} size={50} />
    <span className="dm-row-copy">
      <strong>{personName(chat.peer)}</strong>
      <span className={last?.deleted || last?.error ? 'is-muted' : ''}>{last?.mine && !last.deleted ? 'Tú: ' : ''}{previewText(last)}</span>
    </span>
    <span className="dm-row-side">
      <time dateTime={chat.last_message_at}>{listTime(chat.last_message_at)}</time>
      <span className="dm-row-marks">{isMuted(chat) && <Icon name="mute" size={15} />}{chat.pinned_at && <Icon name="pin" size={15} />}
      {unread && <b aria-label={`${chat.unread_count} sin leer`}>{chat.unread_count > 99 ? '99+' : chat.unread_count}</b>}</span>
    </span>
  </Link>
}

export default function ChatList({ activeId }) {
  const { chats, loadChats, loadMoreChats, hasMoreChats, hasBackup, newDevices, acknowledgeDevices } = useMessages()
  const navigate = useNavigate()
  const [params, setParams] = useSearchParams()
  const [query, setQuery] = useState('')
  const [tab, setTab] = useState('chats')
  // /messages?ajustes=1: enlace desde Ajustes.
  const [dialog, setDialog] = useState(() => (params.get('ajustes') ? 'keys' : null))
  const [rowMenu, setRowMenu] = useState(null)
  const closeDialog = () => { setDialog(null); if (params.get('ajustes')) setParams({}, { replace: true }) }
  const [failed, setFailed] = useState(false)
  const [loadingMore, setLoadingMore] = useState(false)

  const missing = chats === null
  useEffect(() => {
    if (!missing || failed) return
    loadChats().catch(() => setFailed(true))
  }, [missing, failed, loadChats])

  const requests = useMemo(() => (chats || []).filter(chat => chat.state === 'pending'), [chats])
  const archived = useMemo(() => (chats || []).filter(chat => chat.state === 'active' && chat.archived_at), [chats])
  const view = tab === 'requests' && requests.length ? 'requests' : tab === 'archived' && archived.length ? 'archived' : 'chats'
  const visible = useMemo(() => {
    const term = plain(query.trim())
    // Al buscar, también aparecen los archivados.
    const source = view === 'requests' ? requests : view === 'archived' ? archived : (chats || []).filter(chat => chat.state === 'active' && (term || !chat.archived_at))
    return term ? source.filter(chat => plain(`${chat.peer?.display_name} ${chat.peer?.username}`).includes(term)) : source
  }, [chats, requests, archived, view, query])

  const more = async () => {
    setLoadingMore(true)
    try { await loadMoreChats() } catch { /* el botón sigue ahí para reintentar */ } finally { setLoadingMore(false) }
  }

  return <section className="dm-list" aria-label="Chats">
    <header className="dm-list-header">
      <h1>Mensajes</h1>
      <button type="button" className="dm-icon-button" onClick={() => setDialog('keys')} aria-label="Seguridad y privacidad" title="Seguridad y privacidad"><Icon name="key" />{hasBackup === false && <i className="dm-dot" />}</button>
      <button type="button" className="dm-icon-button" onClick={() => setDialog('new')} aria-label="Nuevo mensaje" title="Nuevo mensaje"><Icon name="compose" /></button>
    </header>

    {chats?.length > 0 && <label className="dm-search"><Icon name="search" size={17} /><input type="search" value={query} onChange={event => setQuery(event.target.value)} placeholder="Buscar" aria-label="Buscar por nombre" /></label>}

    {view === 'archived' && <button type="button" className="dm-archive-back" onClick={() => setTab('chats')}><Icon name="back" size={19} />Archivados</button>}
    {requests.length > 0 && view !== 'archived' && <div className="dm-tabs" role="tablist">
      <button type="button" role="tab" aria-selected={view === 'chats'} onClick={() => setTab('chats')}>Chats</button>
      <button type="button" role="tab" aria-selected={view === 'requests'} onClick={() => setTab('requests')}>Solicitudes <b>{requests.length}</b></button>
    </div>}

    {newDevices?.length > 0 && <div className="dm-device-notice" role="status">
      <strong>{newDevices.length === 1 ? `${newDevices[0].name} ya puede leer tus mensajes` : `${newDevices.length} dispositivos nuevos pueden leer tus mensajes`}</strong>
      <small>Si no has sido tú, quítalo y cambia tus claves.</small>
      <span><button type="button" className="dm-button" onClick={() => setDialog('devices')}>Revisar</button><button type="button" className="dm-button" onClick={acknowledgeDevices}>He sido yo</button></span>
    </div>}

    {!hasBackup && chats?.length > 0 && view === 'chats' && <button type="button" className="dm-backup-notice" onClick={() => setDialog('keys')}>
      <Icon name="key" size={19} /><span><strong>Guarda tu frase de recuperación</strong><small>Sin ella, si pierdes este dispositivo perderás tus mensajes.</small></span>
    </button>}

    <div className="dm-rows">
      {failed ? <div className="dm-empty"><p>No se han podido cargar tus chats.</p><button type="button" className="dm-button" onClick={() => setFailed(false)}>Reintentar</button></div>
        : missing ? <Loader label="Cargando chats" />
          : visible.length ? visible.map(chat => <ChatRow key={chat.id} chat={chat} active={chat.id === activeId} onMenu={setRowMenu} />)
            : query ? <div className="dm-empty"><p>No hay ningún chat con «{query}».</p></div>
              : <div className="dm-empty"><h2>Aún no tienes chats</h2><p>Escribe a alguien a quien sigues y habla de lo que te gusta.</p><button type="button" className="dm-button is-primary" onClick={() => setDialog('new')}>Nuevo mensaje</button></div>}
      {archived.length > 0 && view === 'chats' && !query && <button type="button" className="dm-archived" onClick={() => setTab('archived')}><Icon name="archive" size={19} />Archivados<b>{archived.length}</b></button>}
      {hasMoreChats && view === 'chats' && !query && <button type="button" className="dm-button dm-more-chats" onClick={more} disabled={loadingMore}>{loadingMore ? 'Cargando…' : 'Ver más chats'}</button>}
    </div>

    {dialog === 'new' && <NewChatDialog onClose={() => setDialog(null)} onPick={person => { setDialog(null); navigate(`/messages?to=${person.id}`) }} />}
    {(dialog === 'keys' || dialog === 'devices') && <KeysDialog initialView={dialog === 'devices' ? 'devices' : null} onClose={closeDialog} />}
    {rowMenu && <ChatRowMenu chat={rowMenu} onClose={() => setRowMenu(null)} />}
  </section>
}

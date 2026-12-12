import { useEffect } from 'react'
import { useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { useMessages } from '../../context/messagesStore'
import { useToast } from '../../components/Toast'
import { useAuth } from '../../context/AuthContext'
import { getAccentTextColor } from '../../lib/colorContrast'
import ChatList from './ChatList'
import ChatView from './ChatView'
import KeysGate from './KeysGate'
import { Icon, Loader } from './parts'
import { chatErrorText } from './helpers'
import './Messages.css'

export default function MessagesPage() {
  const { conversationId } = useParams()
  const [params] = useSearchParams()
  const navigate = useNavigate()
  const { toast } = useToast()
  const { profile } = useAuth()
  const { status, service, retry } = useMessages()
  const target = params.get('to')
  const ready = status === 'ready' && service

  // /messages?to=<id>: botón «Mensaje» de los perfiles.
  useEffect(() => {
    if (!ready || !target) return undefined
    let active = true
    service.openChatWith(target)
      .then(chat => { if (active) navigate(`/messages/${chat.id}`, { replace: true }) })
      .catch(error => {
        if (!active) return
        toast({ title: chatErrorText(error), type: 'error' })
        navigate('/messages', { replace: true })
      })
    return () => { active = false }
  }, [ready, service, target, navigate, toast])

  // Con un chat abierto en el móvil, la conversación ocupa toda la pantalla y sigue al teclado.
  useEffect(() => {
    if (!conversationId) return undefined
    const viewport = window.visualViewport
    const root = document.documentElement
    const follow = () => {
      root.style.setProperty('--dm-height', `${viewport.height}px`)
      root.style.setProperty('--dm-top', `${viewport.offsetTop}px`)
    }
    document.body.classList.add('dm-chat-open')
    if (viewport) {
      follow()
      viewport.addEventListener('resize', follow)
      viewport.addEventListener('scroll', follow)
    }
    return () => {
      document.body.classList.remove('dm-chat-open')
      root.style.removeProperty('--dm-height')
      root.style.removeProperty('--dm-top')
      viewport?.removeEventListener('resize', follow)
      viewport?.removeEventListener('scroll', follow)
    }
  }, [conversationId])

  const accent = profile?.theme_color || '#14b8a6'
  const style = { '--dm-accent': accent, '--dm-accent-text': getAccentTextColor(accent) }

  if (status === 'locked') return <div className="dm-page" style={style}><KeysGate /></div>
  if (status === 'error') return <div className="dm-page is-centered" style={style}>
    <div className="dm-empty"><Icon name="lock" size={30} /><h2>No se han podido preparar tus mensajes</h2><p>Comprueba tu conexión e inténtalo otra vez.</p><button type="button" className="dm-button is-primary" onClick={retry}>Reintentar</button></div>
  </div>
  if (!ready || target) return <div className="dm-page is-centered" style={style}><Loader label="Preparando tus mensajes" /></div>

  return <div className={`dm-page${conversationId ? ' has-chat' : ''}`} style={style}>
    <ChatList activeId={conversationId} />
    {conversationId
      ? <ChatView key={conversationId} conversationId={conversationId} />
      : <section className="dm-placeholder"><Icon name="lock" size={28} /><p>Elige un chat o empieza uno nuevo.</p><small>Los mensajes van cifrados: solo los podéis leer vosotros.</small></section>}
  </div>
}

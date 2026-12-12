// Repostear: comparte un post o una reseña en tu perfil (sección «Compartidos»).
import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useAuth } from '../context/AuthContext'
import { isReposted, toggleRepost } from '../lib/repostService'
import { useToast } from './Toast'

export default function RepostButton({ type, targetId, className = 'review-post-action' }) {
  const { user } = useAuth()
  const navigate = useNavigate()
  const { toast } = useToast()
  const [reposted, setReposted] = useState(false)
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    let active = true
    setReposted(false)
    if (!user?.id || !targetId) return undefined
    isReposted(user.id, type, targetId).then(value => { if (active) setReposted(value) }).catch(() => {})
    return () => { active = false }
  }, [user?.id, type, targetId])
  const action = async event => {
    event.stopPropagation()
    if (!user) { navigate('/register'); return }
    if (busy) return
    setBusy(true)
    try {
      const next = await toggleRepost(user.id, type, targetId, reposted)
      setReposted(next)
      toast({ title: next ? 'Compartido en tu perfil' : 'Ya no lo compartes', type: 'success' })
    } catch {
      toast({ title: 'No se pudo compartir. Inténtalo de nuevo.', type: 'error' })
    } finally { setBusy(false) }
  }
  return (
    <button type="button" className={`${className} repost-button${reposted ? ' is-reposted' : ''}`} onClick={action} disabled={busy}
      aria-pressed={reposted} aria-label={reposted ? 'Dejar de compartir' : 'Repostear'} title={reposted ? 'Dejar de compartir' : 'Repostear'}>
      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m17 2 4 4-4 4M3 11V9a3 3 0 0 1 3-3h15M7 22l-4-4 4-4M21 13v2a3 3 0 0 1-3 3H3" /></svg>{reposted ? 'Compartido' : 'Repostear'}
    </button>
  )
}

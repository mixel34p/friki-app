import { useEffect, useRef } from 'react'
import { createPortal } from 'react-dom'
import DefaultAvatar from '../../components/DefaultAvatar'
import { hasCustomAvatar } from '../../lib/avatar'
import { getVisibleAccentColor } from '../../lib/colorContrast'

const PATHS = {
  back: <path d="m15 18-6-6 6-6" />,
  search: <><circle cx="11" cy="11" r="7" /><path d="m16.5 16.5 4 4" /></>,
  compose: <><path d="M12 4.5H6.5a2 2 0 0 0-2 2v11a2 2 0 0 0 2 2h11a2 2 0 0 0 2-2V12" /><path d="M18.4 3.6a1.8 1.8 0 0 1 2.5 2.5L12.5 14.6 9 15.5l.9-3.5z" /></>,
  key: <><circle cx="8" cy="15.8" r="4.7" /><path d="M11.4 12.5 20.5 3.5M15.6 8.3l3.2 3.2 2.4-2.4-3.2-3.2" /></>,
  emoji: <><circle cx="12" cy="12" r="9" /><path d="M8.5 14.2s1.2 1.9 3.5 1.9 3.5-1.9 3.5-1.9M9 9.6h.01M15 9.6h.01" /></>,
  send: <path d="M12 19V5.5M6 11.2l6-6 6 6" />,
  reply: <path d="M9.5 6 4 11.5 9.5 17M4.5 11.5H14a6 6 0 0 1 6 6v1" />,
  more: <><circle cx="5.5" cy="12" r=".9" /><circle cx="12" cy="12" r=".9" /><circle cx="18.5" cy="12" r=".9" /></>,
  copy: <><rect x="8.5" y="8.5" width="11.5" height="11.5" rx="2.5" /><path d="M15.5 8.5V6A2 2 0 0 0 13.5 4H6a2 2 0 0 0-2 2v7.5a2 2 0 0 0 2 2h2.5" /></>,
  edit: <path d="M15.8 4.7a2.1 2.1 0 0 1 3 3L8.3 18.2 4 19.5l1.3-4.3z" />,
  trash: <path d="M4.5 7h15M9.5 7V4.5h5V7M6.5 7l.8 12.5h9.4L17.5 7M10.2 11v5M13.8 11v5" />,
  close: <path d="m6.5 6.5 11 11M17.5 6.5l-11 11" />,
  check: <path d="m5 12.5 4.5 4.5L19 7.5" />,
  down: <path d="M12 5.5V18M6.5 12.5 12 18l5.5-5.5" />,
  lock: <><rect x="5" y="10.5" width="14" height="10" rx="2.5" /><path d="M8 10.5V7.8a4 4 0 0 1 8 0v2.7" /></>,
  image: <><rect x="3.5" y="4.5" width="17" height="15" rx="3" /><circle cx="9" cy="10" r="1.6" /><path d="m4.5 17.5 5-4.5 3.5 3 3-2.5 4 3.5" /></>,
  download: <path d="M12 4v11M7.5 10.8 12 15.3l4.5-4.5M5 19.5h14" />,
  info: <><circle cx="12" cy="12" r="9" /><path d="M12 11v5M12 7.8h.01" /></>,
  mute: <><path d="M17.5 13.5c-.7-1.200-1-2.800-1-5a4.500 4.500 0 0 0-8-2.800M6.700 8.500c0 5.500-2.200 6-2.200 7.500h11.500M10 19.500h4" /><path d="m4 4 16 16" /></>,
  bell: <path d="M16.500 8.500a4.500 4.500 0 0 0-9 0c0 5.500-2.500 6-2.500 7.500h14c0-1.500-2.500-2-2.500-7.500M10 19.500h4" />,
  pin: <path d="M9 4h6l-.700 6 3.200 3.500h-11L9.700 10zM12 13.500V20" />,
  archive: <><rect x="3.500" y="4.500" width="17" height="4.500" rx="1.500" /><path d="M5 9v8.500a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V9M10 13h4" /></>,
  block: <><circle cx="12" cy="12" r="8.500" /><path d="m6 6 12 12" /></>,
  flag: <path d="M6 20.500V4.500c4-2 8 2 12 0v9c-4 2-8-2-12 0" />,
  eye: <><path d="M2.500 12S6 5.500 12 5.500 21.500 12 21.500 12 18 18.500 12 18.500 2.500 12 2.500 12z" /><circle cx="12" cy="12" r="2.800" /></>,
  user: <><circle cx="12" cy="8.5" r="4" /><path d="M4.5 20.5a7.5 7.5 0 0 1 15 0" /></>,
  card: <><rect x="5" y="3.5" width="14" height="17" rx="2.5" /><path d="M8.5 8h7M8.5 11.5h7M8.5 15h4" /></>,
  devices: <><rect x="3" y="5" width="12.5" height="10" rx="1.8" /><path d="M6.5 18.5H12" /><rect x="16.5" y="9.5" width="5" height="9.5" rx="1.4" /></>,
}

export const Icon = ({ name, size = 21 }) => <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{PATHS[name]}</svg>

export function Avatar({ person, size = 48, ring = false }) {
  const accent = person?.theme_color || '#14b8a6'
  return <span className={`dm-avatar${ring ? ' has-ring' : ''}`} style={{ '--avatar-size': `${size}px`, '--avatar-accent': getVisibleAccentColor(accent) }}>
    {hasCustomAvatar(person?.avatar_url) ? <img src={person.avatar_url} alt="" /> : <DefaultAvatar accent={accent} />}
  </span>
}

/** Ventana centrada en escritorio y hoja inferior en el móvil. */
export function Dialog({ title, onClose, children, className = '' }) {
  const ref = useRef(null)
  const closeRef = useRef(onClose)
  useEffect(() => { closeRef.current = onClose }, [onClose])
  useEffect(() => {
    const previous = document.activeElement
    const onKey = event => {
      // Con una pregunta encima, las teclas son suyas.
      if (document.querySelector('[role=alertdialog]')) return
      if (event.key === 'Escape') { event.stopPropagation(); closeRef.current() }
      if (event.key !== 'Tab') return
      const items = [...ref.current.querySelectorAll('button, input, textarea, a[href]')].filter(item => !item.disabled)
      const edge = event.shiftKey ? items[0] : items.at(-1)
      if (document.activeElement === edge) { event.preventDefault(); (event.shiftKey ? items.at(-1) : items[0])?.focus() }
    }
    document.addEventListener('keydown', onKey, true)
    if (!ref.current.contains(document.activeElement)) ref.current.focus()
    return () => { document.removeEventListener('keydown', onKey, true); previous?.focus?.() }
  }, [])
  return createPortal(<div className="dm-dialog-backdrop" role="presentation" onMouseDown={event => { if (event.target === event.currentTarget) onClose() }}>
    <div className={`dm-dialog ${className}`} role="dialog" aria-modal="true" aria-label={title} tabIndex={-1} ref={ref}>
      <header className="dm-dialog-header"><h2>{title}</h2><button type="button" className="dm-icon-button" onClick={onClose} aria-label="Cerrar"><Icon name="close" /></button></header>
      {children}
    </div>
  </div>, document.body)
}

export const Loader = ({ label = 'Cargando' }) => <div className="dm-loader" role="status" aria-label={label}><i /><i /><i /></div>

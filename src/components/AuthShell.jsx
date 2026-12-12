// Marco de las páginas de acceso en el navegador: a la izquierda un muro de portadas que se mueve
// despacio con el mensaje de la marca; a la derecha el formulario. En móvil solo queda el formulario
// con una franja de portadas arriba.
import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { useAuth } from '../context/AuthContext'
import { supabase } from '../lib/supabase'
import './AuthShell.css'

const COLUMNS = 4
let coverCache = null

/** Portadas para el muro: anime y juegos mejor valorados, mezclados (se piden una vez por visita). */
function loadWallCovers() {
    if (coverCache) return coverCache
    coverCache = Promise.all([
        supabase.from('anime').select('image_url').not('image_url', 'is', null).like('image_url', '%/bx%').order('score', { ascending: false, nullsFirst: false }).limit(28),
        supabase.from('games').select('cover_url').not('cover_url', 'is', null).order('rating', { ascending: false, nullsFirst: false }).limit(20),
    ]).then(([anime, games]) => {
        const a = (anime.data || []).map(row => row.image_url.replace(/\/cover\/medium\/(bx\d)/, '/cover/large/$1'))
        const g = (games.data || []).map(row => row.cover_url.replace(/\/t_[^/]+\//, '/t_cover_big/'))
        const mixed = []
        for (let index = 0; index < Math.max(a.length, g.length); index += 1) {
            if (a[index]) mixed.push(a[index])
            if (index % 2 === 0 && g[index / 2]) mixed.push(g[index / 2])
        }
        return mixed
    }).catch(() => {
        coverCache = null
        return []
    })
    return coverCache
}

function CoverWall() {
    const [covers, setCovers] = useState([])
    useEffect(() => {
        let active = true
        loadWallCovers().then(list => { if (active) setCovers(list) })
        return () => { active = false }
    }, [])
    const columns = Array.from({ length: COLUMNS }, (_, column) => covers.filter((_, index) => index % COLUMNS === column))
    return (
        <div className={`auth-wall${covers.length ? ' is-ready' : ''}`} aria-hidden="true">
            <div className="auth-wall-tilt">
                {columns.map((list, column) => (
                    <div key={column} className={`auth-wall-col ${column % 2 ? 'is-down' : 'is-up'}`} style={{ '--wall-speed': `${70 + column * 9}s` }}>
                        {/* Dos copias seguidas para que el bucle no tenga corte */}
                        {[...list, ...list].map((src, index) => <img key={index} src={src} alt="" decoding="async" />)}
                    </div>
                ))}
            </div>
        </div>
    )
}

const COPY = {
    login: { title: <>Vuelve a tu<br /><span>esfera.</span></>, text: 'Tu biblioteca, tus listas y la gente que sigues te están esperando.' },
    register: { title: <>Tu esfera de gustos,<br /><span>en un solo lugar.</span></>, text: 'Registra lo que ves, juegas y lees, haz tierlists y descubre gente con tus mismos gustos.' },
    recover: { title: <>Recupera tu<br /><span>acceso.</span></>, text: 'Te mandamos un enlace y en un minuto vuelves a estar dentro.' },
}

export default function AuthShell({ children, variant = 'register' }) {
    const copy = COPY[variant] || COPY.register
    return (
        <div className="auth-shell">
            <aside className="auth-showcase">
                <CoverWall />
                {/* key: al cambiar de página el texto se rehace con su animación en vez de quedarse el anterior */}
                <div className="auth-showcase-copy" key={variant}>
                    <Link to="/" className="auth-showcase-brand" aria-label="GeekSphere">
                        <img src="/icons/logo.png" alt="" />
                        <span>GeekSphere</span>
                    </Link>
                    <h1>{copy.title}</h1>
                    <p>{copy.text}</p>
                </div>
            </aside>
            <main className="auth-shell-main">
                <Link to="/" className="auth-shell-mobile-brand" aria-label="GeekSphere">
                    <img src="/icons/logo.png" alt="" />
                    <span>GeekSphere</span>
                </Link>
                <div className="auth-shell-panel">{children}</div>
            </main>
        </div>
    )
}

/**
 * Enlace al final del formulario:
 * - añadiendo otra cuenta → «Cancelar» (vuelves a la cuenta que ya tenías abierta);
 * - sin ninguna cuenta guardada en este navegador → «Visitar como invitado».
 */
export function AuthBottomLink({ addAccount = false }) {
    const { user, accounts = [] } = useAuth()
    if (addAccount) return <Link to={user ? '/home' : '/login'} className="auth-bottom-link">Cancelar</Link>
    if (accounts.length || user) return null
    return <Link to="/home" className="auth-bottom-link">Visitar como invitado</Link>
}

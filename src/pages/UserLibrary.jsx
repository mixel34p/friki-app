// /profile/:username/library/:category — todo lo registrado por un usuario en una categoría.
import { useEffect, useRef, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { useAuth } from '../context/AuthContext'
import { supabase } from '../lib/supabase'
import { getLibraryCategoryPage, LIBRARY_CATEGORIES, LIBRARY_SORTS, libraryCategory } from '../lib/libraryShelfService'
import { getAccentTextColor, getVisibleAccentColor } from '../lib/colorContrast'
import { getDefaultAvatarDataUrl } from '../components/DefaultAvatar'
import { LibraryPoster } from '../components/ProfileLibrary'
import '../components/LibraryGrid.css'
import '../components/ProfileLibrary.css'
import './UserReviews.css'

const PAGE_SIZE = 36
// Posiciones de la píldora deslizante de UserReviews.css (todos · anime · manga · juegos).
const INDICATOR_CLASS = ['all', 'anime', 'manga', 'game']

export default function UserLibrary() {
    const { username, category: categoryParam } = useParams()
    const navigate = useNavigate()
    const { user } = useAuth()
    const category = libraryCategory(categoryParam) || LIBRARY_CATEGORIES[1]
    const [profile, setProfile] = useState(null)
    const [profileError, setProfileError] = useState('')
    const [sort, setSort] = useState('rating')
    const [items, setItems] = useState([])
    const [total, setTotal] = useState(0)
    const [page, setPage] = useState(0)
    const [hasMore, setHasMore] = useState(false)
    const [loading, setLoading] = useState(true)
    const [error, setError] = useState('')
    const requestRef = useRef(0)

    useEffect(() => {
        let active = true
        setProfileError('')
        supabase.from('profiles').select('id, username, display_name, avatar_url, theme_color').eq('username', username).maybeSingle()
            .then(({ data, error: fetchError }) => {
                if (!active) return
                if (fetchError || !data) setProfileError('No se encontró este perfil.')
                else setProfile(data)
            })
        return () => { active = false }
    }, [username])

    useEffect(() => {
        if (!profile?.id) return
        const requestId = ++requestRef.current
        setLoading(true)
        setError('')
        getLibraryCategoryPage(profile.id, category.id, { page, pageSize: PAGE_SIZE, sort })
            .then(result => {
                if (requestId !== requestRef.current) return
                setItems(current => (page === 0 ? result.items : [...current, ...result.items]))
                setTotal(result.total)
                setHasMore(result.hasMore)
            })
            .catch(() => { if (requestId === requestRef.current) setError('No se pudo cargar la biblioteca.') })
            .finally(() => { if (requestId === requestRef.current) setLoading(false) })
    }, [profile?.id, category.id, sort, page])

    const changeCategory = id => {
        setItems([])
        setPage(0)
        navigate(`/profile/${username}/library/${id}`, { replace: true })
    }
    const changeSort = id => { setItems([]); setPage(0); setSort(id) }

    const accent = profile?.theme_color || 'var(--brand-primary)'
    const categoryIndex = LIBRARY_CATEGORIES.findIndex(item => item.id === category.id)
    const titleLabel = category.id === 'favorites' ? 'Favoritas' : category.title

    return (
        <div
            className="page-container user-reviews-page user-library-page"
            style={profile?.theme_color ? {
                '--brand-primary': profile.theme_color,
                '--brand-dark': profile.theme_color,
                '--profile-accent-visible': getVisibleAccentColor(profile.theme_color),
                '--profile-accent-text': getAccentTextColor(profile.theme_color),
            } : undefined}
        >
            <div className="user-page-header">
                <div className="user-page-header-content">
                    <div className="user-page-title-row">
                        <Link to={`/profile/${username}`}>
                            <div className="user-page-avatar" style={{ backgroundImage: `url("${profile?.avatar_url || getDefaultAvatarDataUrl(profile?.theme_color || accent)}")` }}></div>
                        </Link>
                        <h2>{titleLabel} de <Link to={`/profile/${username}`} className="user-link">@{username}</Link></h2>
                    </div>
                </div>
                <div className={`user-diary-filter is-${INDICATOR_CLASS[categoryIndex] || 'all'}`} role="group" aria-label="Categoría de la biblioteca">
                    <span className="user-diary-filter-indicator" aria-hidden="true" />
                    {LIBRARY_CATEGORIES.map(option => (
                        <button key={option.id} type="button" className={option.id === category.id ? 'active' : ''}
                            aria-pressed={option.id === category.id} onClick={() => changeCategory(option.id)}>
                            {option.label}
                        </button>
                    ))}
                </div>
            </div>

            {profileError ? <div className="activity-empty">{profileError}</div> : (
                <>
                    <div className="user-library-toolbar">
                        <span className="user-library-total">
                            {loading && !items.length ? 'Cargando…' : `${total} ${total === 1 ? 'obra' : 'obras'}`}
                        </span>
                        <div className="user-library-actions">
                            {category.id !== 'favorites' && (
                                <div className="user-library-sort" role="group" aria-label="Ordenar">
                                    {LIBRARY_SORTS.map(option => (
                                        <button key={option.id} type="button" className={sort === option.id ? 'active' : ''}
                                            aria-pressed={sort === option.id} onClick={() => changeSort(option.id)}>{option.label}</button>
                                    ))}
                                </div>
                            )}
                            {user?.id && user.id === profile?.id && (
                                <Link to={category.type ? `/log/${category.id}` : '/log'} className="user-library-add" aria-label="Registrar obras" title="Registrar obras">
                                    <svg viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14" /></svg>
                                </Link>
                            )}
                        </div>
                    </div>

                    {error && <div className="activity-empty-box">{error}</div>}
                    {!loading && !error && items.length === 0 ? (
                        <div className="activity-empty">
                            {category.id === 'favorites' ? 'Todavía no hay obras favoritas.' : `Todavía no hay ${category.label.toLowerCase()} registrados.`}
                        </div>
                    ) : (
                        <div className="user-library-grid">
                            {items.map(entry => <LibraryPoster key={entry.id} entry={entry} />)}
                            {loading && Array.from({ length: items.length ? 6 : 18 }, (_, index) => <span key={`skeleton-${index}`} className="library-poster is-skeleton" aria-hidden="true" />)}
                        </div>
                    )}

                    {hasMore && !loading && (
                        <div className="user-library-more">
                            <button type="button" onClick={() => setPage(value => value + 1)}>Cargar más</button>
                        </div>
                    )}
                </>
            )}
        </div>
    )
}

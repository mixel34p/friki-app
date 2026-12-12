// Pestaña «Biblioteca» del perfil: favoritas, las últimas obras registradas de cada categoría
// (aunque no tengan nota, fecha ni reseña) y el diario.
import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { useAuth } from '../context/AuthContext'
import {
    calendarCells, entryCover, entryPath, entryTitle, FAVORITES_VISIBLE, formatRating,
    getLibraryDiaryMonth, getLibraryShelves, LIBRARY_CATEGORIES, SHELF_SIZE, WEEKDAYS,
} from '../lib/libraryShelfService'
import './LibraryGrid.css'
import './ProfileLibrary.css'

const STAR_PATH = 'M12 2l3.09 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l6.91-1.01L12 2z'

/** Portada de una obra con la nota abajo a la izquierda (si la tiene). */
export function LibraryPoster({ entry, large = false }) {
    const cover = entryCover(entry)
    const title = entryTitle(entry)
    const rating = formatRating(entry.rating)
    return (
        <Link to={entryPath(entry)} className={`library-poster${large ? ' is-large' : ''}`} title={title} aria-label={rating ? `${title}, ${rating} estrellas` : title}>
            {cover ? <img src={cover} alt="" loading="lazy" decoding="async" /> : <span className="library-poster-fallback">{title}</span>}
            {rating && (
                <span className="library-poster-rating">
                    <svg viewBox="0 0 24 24" aria-hidden="true"><path d={STAR_PATH} /></svg>
                    {rating}
                </span>
            )}
        </Link>
    )
}

/** Diario en modo calendario: solo el mes actual, con la portada de lo terminado cada día. */
export function DiaryCalendar({ userId, username }) {
    const today = new Date()
    const cursor = { year: today.getFullYear(), month: today.getMonth() }
    const [days, setDays] = useState({})
    const [loading, setLoading] = useState(true)

    useEffect(() => {
        if (!userId) return undefined
        let active = true
        setLoading(true)
        getLibraryDiaryMonth(userId, cursor.year, cursor.month)
            .then(result => { if (active) setDays(result) })
            .catch(() => { if (active) setDays({}) })
            .finally(() => { if (active) setLoading(false) })
        return () => { active = false }
    }, [userId, cursor.year, cursor.month])

    const isCurrentMonth = cursor.year === today.getFullYear() && cursor.month === today.getMonth()

    return (
        <section className="diary-calendar" aria-label="Diario del mes">
            <div className="diary-calendar-grid" role="grid" aria-busy={loading}>
                {WEEKDAYS.map((day, index) => <span key={`${day}-${index}`} className="diary-calendar-weekday" role="columnheader">{day}</span>)}
                {calendarCells(cursor.year, cursor.month).map((day, index) => {
                    if (!day) return <span key={`empty-${index}`} className="diary-calendar-cell is-empty" aria-hidden="true" />
                    const entries = days[day] || []
                    const first = entries[0]
                    const isToday = isCurrentMonth && day === today.getDate()
                    const className = `diary-calendar-cell${entries.length ? ' has-entry' : ''}${isToday ? ' is-today' : ''}${loading ? ' is-loading' : ''}`
                    if (!first) return <span key={day} className={className} role="gridcell"><span className="diary-calendar-day">{day}</span></span>
                    const titles = entries.map(entryTitle).join(', ')
                    return (
                        <Link key={day} to={entries.length === 1 ? entryPath(first) : `/profile/${username}/diary`} className={className}
                            role="gridcell" title={titles} aria-label={`${day}: ${titles}`}>
                            {entryCover(first) && <img src={entryCover(first)} alt="" loading="lazy" decoding="async" />}
                            <span className="diary-calendar-day">{day}</span>
                            {entries.length > 1 && <span className="diary-calendar-more">{entries.length}</span>}
                        </Link>
                    )
                })}
            </div>
        </section>
    )
}

/** En tu propio perfil, si una categoría está vacía: portada de línea discontinua con un «+» para añadir. */
export function AddPoster({ to, label, large = false }) {
    return (
        <Link to={to} className={`library-poster library-add${large ? ' is-large' : ''}`} aria-label={label} title={label}>
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14" /></svg>
        </Link>
    )
}

const DISCOVER_PATH = { anime: '/log/anime', games: '/log/games', manga: '/log/manga' }

/** Cabecera de estantería al estilo de la app: título en mayúsculas con el total y «Ver todo» a la derecha. */
function ShelfHeader({ id, title, count, to, star = false, linkLabel = 'Ver todo', action = null }) {
    return (
        <div className="library-shelf-header">
            <h3 id={id} className="library-shelf-title">
                {star && <svg className="library-shelf-icon" viewBox="0 0 24 24" aria-hidden="true"><path d={STAR_PATH} /></svg>}
                {title}
                {count > 0 && <span className="library-shelf-count">{count}</span>}
            </h3>
            <span className="library-shelf-actions">
            {action}
            {to && (
                <Link to={to} className="library-shelf-link">
                    {linkLabel}
                    <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 6l6 6-6 6" /></svg>
                </Link>
            )}
            </span>
        </div>
    )
}

function ShelfSkeleton({ count = SHELF_SIZE, large = false }) {
    return (
        <div className={large ? 'library-favorites-grid' : 'library-shelf-grid'} aria-hidden="true">
            {Array.from({ length: count }, (_, index) => <span key={index} className={`library-poster is-skeleton${large ? ' is-large' : ''}`} />)}
        </div>
    )
}

export default function ProfileLibrary({ profile, username }) {
    const { user } = useAuth()
    const isOwn = Boolean(user?.id && user.id === profile?.id)
    const [loading, setLoading] = useState(true)
    const [error, setError] = useState('')
    const [favorites, setFavorites] = useState([])
    const [shelves, setShelves] = useState({})

    useEffect(() => {
        if (!profile?.id) return undefined
        let active = true
        setLoading(true)
        setError('')
        getLibraryShelves(profile.id)
            .then(result => { if (active) { setFavorites(result.favorites); setShelves(result.shelves) } })
            .catch(() => { if (active) setError('No se pudo cargar la biblioteca.') })
            .finally(() => { if (active) setLoading(false) })
        return () => { active = false }
    }, [profile?.id])

    const base = `/profile/${username}/library`

    return (
        <div className="profile-library">
            <div className="profile-library-column">
            <div className="activity-col-header">
                <h3>Biblioteca</h3>
            </div>
            <div className="profile-library-main library-board">
                {error && <div className="activity-empty-box">{error}</div>}
                {!loading && !error && !isOwn && !favorites.length && Object.values(shelves).every(shelf => !shelf.items?.length) && (
                    <div className="library-shelf-empty">Todavía no hay obras en esta biblioteca.</div>
                )}

                {(loading || favorites.length > 0 || isOwn) && (
                    <section className="library-shelf library-shelf--favorites" aria-labelledby="library-favorites-title">
                        <ShelfHeader id="library-favorites-title" title="Favoritas" count={loading ? 0 : favorites.length}
                            to={favorites.length > FAVORITES_VISIBLE ? `${base}/favorites` : null} star linkLabel="Ver todas"
                            action={isOwn && favorites.length > 0 ? (
                                <Link to="/favorites/edit" className="library-shelf-edit">
                                    <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 20h4L19 9l-4-4L4 16v4zM14 6l4 4" /></svg>
                                    Editar
                                </Link>
                            ) : null} />
                        {loading ? <ShelfSkeleton count={FAVORITES_VISIBLE} large /> : (
                            <div className="library-favorites-grid">
                                {favorites.slice(0, FAVORITES_VISIBLE).map(entry => <LibraryPoster key={entry.id} entry={entry} large />)}
                                {isOwn && favorites.length === 0 && <AddPoster to="/favorites/edit" label="Elegir favoritas" large />}
                            </div>
                        )}
                        <span className="library-ledge" aria-hidden="true" />
                    </section>
                )}

                {LIBRARY_CATEGORIES.filter(category => category.type).map(category => {
                    const shelf = shelves[category.id] || { items: [], count: 0 }
                    // En perfiles ajenos, las categorías sin obras no se enseñan.
                    if (!loading && !isOwn && !shelf.items.length) return null
                    return (
                        <section key={category.id} className="library-shelf" aria-labelledby={`library-${category.id}-title`}>
                            <ShelfHeader id={`library-${category.id}-title`} title={category.title}
                                count={loading ? 0 : shelf.count} to={!loading && shelf.count > 0 ? `${base}/${category.id}` : null} />
                            {loading ? <ShelfSkeleton /> : shelf.items.length ? (
                                <div className="library-shelf-grid">
                                    {shelf.items.map(entry => <LibraryPoster key={entry.id} entry={entry} />)}
                                </div>
                            ) : isOwn ? (
                                <div className="library-shelf-grid">
                                    <AddPoster to={DISCOVER_PATH[category.id]} label={`Añadir ${category.label.toLowerCase()}`} />
                                </div>
                            ) : (
                                <div className="library-shelf-empty">Aún no hay {category.label.toLowerCase()} registrados.</div>
                            )}
                            <span className="library-ledge" aria-hidden="true" />
                        </section>
                    )
                })}
            </div>

            </div>

            <aside className="profile-library-diary">
                <div className="activity-col-header">
                    <h3>Diario</h3>
                    {username && <Link to={`/profile/${username}/diary`} className="activity-view-all">Ver diario</Link>}
                </div>
                <DiaryCalendar userId={profile?.id} username={username} />
            </aside>
        </div>
    )
}

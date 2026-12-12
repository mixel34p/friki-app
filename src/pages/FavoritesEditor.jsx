// /favorites/edit — elegir tus favoritas: hasta 4 por categoría (anime, juegos, manga).
// Cada hueco vacío es una portada discontinua con «+»; al pulsarlo se abre un buscador justo debajo.
// Sin texto: solo tus obras registradas. Con texto: tus registradas primero y, aparte, las del
// catálogo que no tienes (si eliges una de esas, se registra en tu biblioteca).
import { useCallback, useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { useAuth } from '../context/AuthContext'
import {
    entryCover, entryTitle, FAVORITE_TYPES, FAVORITES_PER_TYPE, favoriteErrorMessage, getFavoritesByType,
    getRegisteredWorkIds, getRegisteredWorks, searchFavoriteCandidates, setFavoriteWork,
} from '../lib/libraryShelfService'
import '../components/LibraryGrid.css'
import '../components/ProfileLibrary.css'
import './FavoritesEditor.css'

const PAGE_SIZE = 30
const EMPTY = { anime: [], game: [], manga: [] }

const PLUS = <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14" /></svg>
const CLOSE = <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" /></svg>
const CHECK = <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5" /></svg>
const SEARCH = <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="6.5" /><path d="M20 20l-4.2-4.2" /></svg>

/** Portada pequeña en el buscador, con el título debajo. */
function CandidateCard({ candidate, chosen, disabled, onPick, unregistered = false }) {
    const title = entryTitle(candidate)
    const cover = entryCover(candidate)
    return (
        <button type="button" className={`favorites-candidate${chosen ? ' is-chosen' : ''}`} disabled={disabled || chosen} onClick={() => onPick(candidate)}
            aria-label={chosen ? `${title} (ya es favorita)` : unregistered ? `Registrar y elegir ${title}` : `Elegir ${title}`}>
            <span className="favorites-candidate-cover">
                {cover ? <img src={cover} alt="" loading="lazy" decoding="async" /> : <span className="library-poster-fallback">{title}</span>}
                {chosen && <span className="favorites-candidate-check">{CHECK}</span>}
                {unregistered && !chosen && <span className="favorites-candidate-register" aria-hidden="true">{PLUS}Registrar</span>}
            </span>
            <span className="favorites-candidate-title">{title}</span>
        </button>
    )
}

/** Buscador que se abre justo debajo de los huecos de la categoría que estás eligiendo. */
function FavoritePicker({ userId, type, label, slotNumber, favorites, saving, error, onPick, onClose }) {
    const [query, setQuery] = useState('')
    const [registered, setRegistered] = useState([])
    const [registeredIds, setRegisteredIds] = useState(new Map())
    const [page, setPage] = useState(0)
    const [hasMore, setHasMore] = useState(false)
    const [loading, setLoading] = useState(true)
    const [results, setResults] = useState(null)
    const [searching, setSearching] = useState(false)
    const [searchError, setSearchError] = useState('')
    const inputRef = useRef(null)
    const panelRef = useRef(null)

    useEffect(() => {
        inputRef.current?.focus({ preventScroll: true })
        panelRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' })
    }, [])

    useEffect(() => {
        const onKey = event => { if (event.key === 'Escape') onClose() }
        window.addEventListener('keydown', onKey)
        return () => window.removeEventListener('keydown', onKey)
    }, [onClose])

    useEffect(() => {
        let active = true
        getRegisteredWorkIds(userId, type).then(map => { if (active) setRegisteredIds(map) }).catch(() => {})
        return () => { active = false }
    }, [userId, type])

    useEffect(() => {
        let active = true
        setLoading(true)
        getRegisteredWorks(userId, type, { page, pageSize: PAGE_SIZE })
            .then(result => {
                if (!active) return
                setRegistered(current => (page === 0 ? result.items : [...current, ...result.items]))
                setHasMore(result.hasMore)
            })
            .catch(() => { if (active) setHasMore(false) })
            .finally(() => { if (active) setLoading(false) })
        return () => { active = false }
    }, [userId, type, page])

    useEffect(() => {
        const term = query.trim()
        if (term.length < 2) { setResults(null); setSearching(false); setSearchError(''); return undefined }
        const controller = new AbortController()
        setSearching(true)
        setSearchError('')
        const timer = setTimeout(() => {
            searchFavoriteCandidates({ workType: type, query: term, registered, registeredIds, signal: controller.signal })
                .then(result => { if (!controller.signal.aborted) setResults(result) })
                .catch(() => { if (!controller.signal.aborted) setSearchError('No se pudo buscar ahora mismo.') })
                .finally(() => { if (!controller.signal.aborted) setSearching(false) })
        }, 320)
        return () => { clearTimeout(timer); controller.abort() }
    }, [query, type, registered, registeredIds])

    const chosenIds = new Set(favorites.map(entry => String(entry.work_id)))
    const list = results ? results.registered : registered
    const others = results ? results.others : []
    const typing = query.trim().length >= 2

    return (
        <section ref={panelRef} className="favorites-picker" style={{ '--slot-index': slotNumber - 1 }} aria-labelledby="favorites-sheet-title">
                <span className="favorites-picker-notch" aria-hidden="true" />
                <header className="favorites-sheet-header">
                    <div>
                        <h3 id="favorites-sheet-title">Elegir {label.toLowerCase()}</h3>
                        <p>Hueco {slotNumber} de {FAVORITES_PER_TYPE}</p>
                    </div>
                    <button type="button" className="favorites-icon-button" onClick={onClose} aria-label="Cerrar">{CLOSE}</button>
                </header>

                <label className="favorites-search">
                    {SEARCH}
                    <input ref={inputRef} type="search" value={query} onChange={event => setQuery(event.target.value)}
                        placeholder={`Busca entre tus ${label.toLowerCase()} o en todo el catálogo`} aria-label="Buscar obra" />
                </label>

                {error && <p className="favorites-sheet-error" role="alert">{error}</p>}

                <div className="favorites-sheet-body" aria-busy={loading || searching}>
                    <div className="favorites-sheet-section">
                        <h4>{typing ? 'En tu biblioteca' : 'Tus registradas'}</h4>
                        {list.length > 0 ? (
                            <div className="favorites-candidates">
                                {list.map(candidate => (
                                    <CandidateCard key={`r-${candidate.work_id}`} candidate={candidate} chosen={chosenIds.has(String(candidate.work_id))} disabled={saving} onPick={onPick} />
                                ))}
                            </div>
                        ) : !(loading || searching) && (
                            <p className="favorites-sheet-empty">
                                {typing ? 'Ninguna de tus registradas coincide.' : `Aún no tienes ${label.toLowerCase()} registrados. Busca arriba para añadir uno.`}
                            </p>
                        )}
                        {(loading || (typing && searching && !results)) && (
                            <div className="favorites-candidates" aria-hidden="true">
                                {Array.from({ length: 6 }, (_, index) => <span key={index} className="favorites-candidate is-skeleton"><span className="favorites-candidate-cover" /></span>)}
                            </div>
                        )}
                        {!typing && hasMore && !loading && (
                            <button type="button" className="favorites-more" onClick={() => setPage(value => value + 1)}>Cargar más</button>
                        )}
                    </div>

                    {typing && (
                        <div className="favorites-sheet-section">
                            <h4>Otras obras</h4>
                            {searchError ? <p className="favorites-sheet-empty">{searchError}</p> : others.length > 0 ? (
                                <div className="favorites-candidates">
                                    {others.map(candidate => (
                                        <CandidateCard key={`o-${candidate.work_id}`} candidate={candidate} chosen={chosenIds.has(String(candidate.work_id))} disabled={saving} onPick={onPick} unregistered />
                                    ))}
                                </div>
                            ) : !searching && <p className="favorites-sheet-empty">No hay más resultados.</p>}
                        </div>
                    )}
                </div>
        </section>
    )
}

export default function FavoritesEditor() {
    const { user, profile } = useAuth()
    const [favorites, setFavorites] = useState(EMPTY)
    const [loading, setLoading] = useState(true)
    const [loadError, setLoadError] = useState('')
    const [slot, setSlot] = useState(null) // { type, index }
    const [saving, setSaving] = useState(false)
    const [error, setError] = useState('')

    const reload = useCallback(() => {
        if (!user?.id) return Promise.resolve()
        return getFavoritesByType(user.id).then(setFavorites)
    }, [user?.id])

    useEffect(() => {
        let active = true
        setLoading(true)
        reload()
            .catch(() => { if (active) setLoadError('No se pudieron cargar tus favoritas.') })
            .finally(() => { if (active) setLoading(false) })
        return () => { active = false }
    }, [reload])

    const closeSheet = useCallback(() => { setSlot(null); setError('') }, [])

    const pick = async candidate => {
        if (!slot || saving) return
        const { type, index } = slot
        const current = favorites[type][index]
        setSaving(true)
        setError('')
        try {
            if (current) await setFavoriteWork(user.id, type, current.work_id, false)
            const saved = await setFavoriteWork(user.id, type, candidate.work_id, true, { position: current?.favorite_position ?? null })
            setFavorites(previous => {
                const next = [...previous[type]]
                const entry = { ...candidate, ...saved, work: candidate.work }
                if (current) next[index] = entry
                else next.push(entry)
                return { ...previous, [type]: next }
            })
            setSlot(null)
        } catch (pickError) {
            setError(favoriteErrorMessage(pickError))
            reload().catch(() => {})
        } finally {
            setSaving(false)
        }
    }

    const remove = async (type, entry) => {
        if (saving) return
        setSaving(true)
        setFavorites(previous => ({ ...previous, [type]: previous[type].filter(item => item.id !== entry.id) }))
        try {
            await setFavoriteWork(user.id, type, entry.work_id, false)
        } catch {
            reload().catch(() => {})
        } finally {
            setSaving(false)
        }
    }


    return (
        <div className="page-container favorites-editor-page">
            <header className="favorites-editor-header">
                <Link to={profile?.username ? `/profile/${profile.username}` : '/profile'} className="favorites-back" aria-label="Volver al perfil">
                    <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m15 18-6-6 6-6" /></svg>
                </Link>
                <div className="favorites-editor-heading">
                    <h1>Tus favoritas</h1>
                    <p>Elige hasta {FAVORITES_PER_TYPE} por categoría. Salen las primeras en tu biblioteca.</p>
                </div>
                {profile?.username && <Link to={`/profile/${profile.username}`} className="favorites-done">Listo</Link>}
            </header>

            {loadError ? <div className="activity-empty-box">{loadError}</div> : (
                <div className="favorites-editor-list">
                    {FAVORITE_TYPES.map(category => {
                        const list = favorites[category.type] || []
                        return (
                            <section key={category.type} className="favorites-category" aria-labelledby={`favorites-${category.type}`}>
                                <div className="favorites-category-header">
                                    <h2 id={`favorites-${category.type}`}>
                                        {category.title}
                                        <span className="favorites-category-count">{loading ? '…' : `${list.length}/${FAVORITES_PER_TYPE}`}</span>
                                    </h2>
                                </div>
                                <div className="favorites-editor-slots">
                                    {Array.from({ length: FAVORITES_PER_TYPE }, (_, index) => {
                                        if (loading) return <span key={index} className="library-poster is-large is-skeleton" aria-hidden="true" />
                                        const entry = list[index]
                                        const active = slot?.type === category.type && (slot.index === index || (!entry && slot.index === list.length && index === list.length))
                                        if (!entry) {
                                            const isNext = index === list.length
                                            return (
                                                <button key={index} type="button" className={`library-poster library-add is-large${active ? ' is-active' : ''}${isNext ? '' : ' is-idle'}`}
                                                    onClick={() => setSlot({ type: category.type, index: list.length })} aria-label={`Añadir favorita en ${category.title}`}>
                                                    {PLUS}
                                                </button>
                                            )
                                        }
                                        const title = entryTitle(entry)
                                        const cover = entryCover(entry)
                                        return (
                                            <div key={entry.id || index} className={`favorites-slot${active ? ' is-active' : ''}`}>
                                                <button type="button" className="library-poster is-large" onClick={() => setSlot({ type: category.type, index })}
                                                    title={`Cambiar ${title}`} aria-label={`Cambiar ${title}`}>
                                                    {cover ? <img src={cover} alt="" loading="lazy" decoding="async" /> : <span className="library-poster-fallback">{title}</span>}
                                                    <span className="favorites-slot-change">Cambiar</span>
                                                </button>
                                                <button type="button" className="favorites-slot-remove" onClick={() => remove(category.type, entry)} disabled={saving}
                                                    aria-label={`Quitar ${title} de favoritas`} title="Quitar">
                                                    {CLOSE}
                                                </button>
                                            </div>
                                        )
                                    })}
                                </div>
                                {slot?.type === category.type && (
                                    <FavoritePicker
                                        key={`${slot.type}-${slot.index}`}
                                        userId={user.id}
                                        type={slot.type}
                                        label={category.label}
                                        slotNumber={slot.index + 1}
                                        favorites={list}
                                        saving={saving}
                                        error={error}
                                        onPick={pick}
                                        onClose={closeSheet}
                                    />
                                )}
                            </section>
                        )
                    })}
                </div>
            )}

        </div>
    )
}

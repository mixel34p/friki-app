// /log/:tipo (anime, games, manga) — registrar obras rápido.
// Arriba: buscador y modo «Una / Varias». Debajo: categorías del tipo (Populares y los géneros) y la
// cuadrícula de obras (populares primero). Modo «Una»: pulsar una obra la registra al momento y abre
// un minimenú para nota, fecha y reseña (o para editar tu registro si ya la tenías). Modo «Varias»:
// seleccionas varias, «Registrar (n)» abre una lista para rellenar cada una y guardar todo u omitir.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { useAuth } from '../context/AuthContext'
import { deleteWorkLog } from '../lib/libraryService'
import {
    ensureRegistered, getLogCatalog, getMyLogEntries, LOG_TYPES, logType, POPULAR,
    saveLogDetails, searchLogWorks, todayISO, TYPE_LABEL,
} from '../lib/logCatalogService'
import { emptyValues, Icon, LogFields, SingleLogDialog, toBody, useEscape, valuesFromEntry } from '../components/WorkLogDialog'
import './LogPage.css'

const STEP = 60

/* ─────────── Minipantalla de «Varias» ─────────── */

function BulkLogDialog({ works, entries, progress, error, onSaveAll, onSkip, onRemoveItem, onClose }) {
    const [values, setValues] = useState(() => Object.fromEntries(works.map(work => [work.key, valuesFromEntry(entries.get(work.key))])))
    const saving = progress != null
    useEscape(saving ? () => {} : onClose)
    useEffect(() => { if (!works.length) onClose() }, [works.length, onClose])

    return toBody(
        <div className="lp-layer" role="presentation" onMouseDown={event => { if (!saving && event.target === event.currentTarget) onClose() }}>
            <section className="lp-dialog lp-dialog--bulk" role="dialog" aria-modal="true" aria-labelledby="lp-bulk-title">
                <header className="lp-bulk-head">
                    <button type="button" className="lp-icon-button" onClick={onClose} disabled={saving} aria-label="Volver a la selección">{Icon.back}</button>
                    <div>
                        <h2 id="lp-bulk-title">Registrar {works.length} {works.length === 1 ? 'obra' : 'obras'}</h2>
                        <small>Ponles nota, fecha o reseña si quieres. Todo es opcional.</small>
                    </div>
                </header>

                <ol className="lp-bulk-list">
                    {works.map(work => {
                        return (
                            <li key={work.key} className="lp-bulk-item">
                                <span className="lp-bulk-cover">{work.image ? <img src={work.image} alt="" loading="lazy" /> : null}</span>
                                <div className="lp-bulk-body">
                                    <div className="lp-bulk-title">
                                        <div>
                                            <strong>{work.title}</strong>
                                            <small>{[TYPE_LABEL[work.type], work.year].filter(Boolean).join(' · ')}</small>
                                        </div>
                                        <button type="button" className="lp-icon-button is-small" onClick={() => onRemoveItem(work)} disabled={saving}
                                            aria-label={`Quitar ${work.title} de la selección`} title="Quitar de la selección">{Icon.close}</button>
                                    </div>
                                    <LogFields compact value={values[work.key] || emptyValues()} idPrefix={`bulk-${work.key.replace(/[^a-z0-9]/gi, '')}`}
                                        onChange={next => setValues(current => ({ ...current, [work.key]: next }))} />
                                </div>
                            </li>
                        )
                    })}
                </ol>

                {error && <p className="lp-error" role="alert">{error}</p>}
                <footer className="lp-dialog-foot">
                    <span className="lp-bulk-progress">{saving ? `Guardando ${progress} de ${works.length}…` : ''}</span>
                    <div className="lp-bulk-actions">
                        <button type="button" className="lp-ghost" onClick={onSkip} disabled={saving}>Omitir</button>
                        <button type="button" className="lp-primary" onClick={() => onSaveAll(values)} disabled={saving}>Guardar todo</button>
                    </div>
                </footer>
            </section>
        </div>
    )
}

/* ─────────── Tarjeta de obra ─────────── */

function WorkCard({ work, entry, selectedIndex, multi, busy, onPress }) {
    const selected = selectedIndex >= 0
    return (
        <button type="button" className={`lp-card${entry ? ' is-registered' : ''}${selected ? ' is-selected' : ''}${busy ? ' is-busy' : ''}`}
            onClick={() => onPress(work)} aria-pressed={multi ? selected : undefined}
            aria-label={`${work.title}${entry ? ' (registrada)' : ''}`}>
            <span className="lp-card-cover">
                {work.image ? <img src={work.image} alt="" loading="lazy" decoding="async" /> : <span className="lp-card-fallback">{work.title}</span>}
                {entry && <span className="lp-card-registered" title="Registrada">{Icon.check}</span>}
                {multi && !entry && <span className={`lp-card-select${selected ? ' is-on' : ''}`} aria-hidden="true">{selected ? selectedIndex + 1 : ''}</span>}
                {busy && <span className="lp-card-spinner" aria-hidden="true" />}
            </span>
            <span className="lp-card-title">{work.title}</span>
            <span className="lp-card-year">{work.year || ' '}</span>
        </button>
    )
}

/* ─────────── Página ─────────── */

export default function LogPage() {
    const { category: typeParam } = useParams()
    const navigate = useNavigate()
    const { user } = useAuth()
    const type = logType(typeParam) || LOG_TYPES[0]

    const [query, setQuery] = useState('')
    const [mode, setMode] = useState('single')
    const [genre, setGenre] = useState(POPULAR)
    const [genres, setGenres] = useState([])
    const [catalog, setCatalog] = useState({ loading: true, error: '', items: [], hasMore: false, page: 1 })
    const [retry, setRetry] = useState(0)
    const [visible, setVisible] = useState(STEP)
    const [loadingMore, setLoadingMore] = useState(false)
    const [search, setSearch] = useState({ loading: false, error: '', items: null })
    const [entries, setEntries] = useState(new Map())
    const [selection, setSelection] = useState([])
    const [busyKey, setBusyKey] = useState(null)
    const [dialog, setDialog] = useState(null) // { work, entry, justRegistered }
    const [dialogError, setDialogError] = useState('')
    const [saving, setSaving] = useState(false)
    const [bulkOpen, setBulkOpen] = useState(false)
    const [bulkProgress, setBulkProgress] = useState(null)
    const [bulkError, setBulkError] = useState('')
    const [toast, setToast] = useState('')
    const sentinelRef = useRef(null)

    useEffect(() => {
        if (!logType(typeParam)) navigate(`/log/${LOG_TYPES[0].id}`, { replace: true })
    }, [typeParam, navigate])

    // Al cambiar de tipo: vuelve a «Populares» y vacía la selección.
    useEffect(() => { setGenre(POPULAR); setGenres([]); setSelection([]); setQuery('') }, [type.id])

    useEffect(() => {
        if (!user?.id) return
        getMyLogEntries(user.id).then(setEntries).catch(() => {})
    }, [user?.id])

    useEffect(() => {
        let active = true
        const controller = new AbortController()
        setCatalog({ loading: true, error: '', items: [], hasMore: false, page: 1 })
        setVisible(STEP)
        getLogCatalog(type.id, { genre, page: 1, signal: controller.signal })
            .then(result => {
                if (!active) return
                setCatalog({ loading: false, error: '', items: result.items, hasMore: result.hasMore, page: 1 })
                if (result.genres?.length) setGenres(current => (current.length ? current : result.genres))
            })
            .catch(() => { if (active) setCatalog({ loading: false, error: 'No se pudo cargar el catálogo.', items: [], hasMore: false, page: 1 }) })
        return () => { active = false; controller.abort() }
    }, [type.id, genre, retry])

    useEffect(() => {
        const term = query.trim()
        if (term.length < 2) { setSearch({ loading: false, error: '', items: null }); return undefined }
        const controller = new AbortController()
        setSearch(current => ({ ...current, loading: true, error: '' }))
        const timer = setTimeout(() => {
            searchLogWorks(type.id, term, { signal: controller.signal })
                .then(items => { if (!controller.signal.aborted) setSearch({ loading: false, error: '', items }) })
                .catch(() => { if (!controller.signal.aborted) setSearch({ loading: false, error: 'No se pudo buscar ahora mismo.', items: [] }) })
        }, 320)
        return () => { clearTimeout(timer); controller.abort() }
    }, [query, type.id])

    useEffect(() => {
        if (!toast) return undefined
        const timer = setTimeout(() => setToast(''), 3200)
        return () => clearTimeout(timer)
    }, [toast])

    const searching = query.trim().length >= 2
    const list = searching ? (search.items || []) : catalog.items.slice(0, visible)
    const canGrow = !searching && !catalog.loading && (visible < catalog.items.length || catalog.hasMore)

    // Carga más al llegar al final (anime y juegos ya están enteros; el manga va por páginas).
    const grow = useCallback(async () => {
        if (loadingMore) return
        if (visible < catalog.items.length) { setVisible(value => value + STEP); return }
        if (!catalog.hasMore) return
        setLoadingMore(true)
        try {
            const next = catalog.page + 1
            const result = await getLogCatalog(type.id, { genre, page: next })
            setCatalog(current => {
                const seen = new Set(current.items.map(item => item.key))
                return { ...current, items: [...current.items, ...result.items.filter(item => !seen.has(item.key))], hasMore: result.hasMore && result.items.length > 0, page: next }
            })
            setVisible(value => value + STEP)
        } catch {
            setCatalog(current => ({ ...current, hasMore: false }))
        } finally {
            setLoadingMore(false)
        }
    }, [loadingMore, visible, catalog.items.length, catalog.hasMore, catalog.page, type.id, genre])

    useEffect(() => {
        const node = sentinelRef.current
        if (!node || !canGrow) return undefined
        const observer = new IntersectionObserver(items => { if (items.some(item => item.isIntersecting)) grow() }, { rootMargin: '600px 0px' })
        observer.observe(node)
        return () => observer.disconnect()
    }, [canGrow, grow])

    const setEntry = (key, entry) => setEntries(current => {
        const next = new Map(current)
        if (entry) next.set(key, entry)
        else next.delete(key)
        return next
    })

    const selectionIndex = useMemo(() => new Map(selection.map((work, index) => [work.key, index])), [selection])

    const openEditor = (work, entry, justRegistered) => { setDialogError(''); setDialog({ work, entry, justRegistered }) }

    const press = async work => {
        if (!user?.id) { navigate('/login'); return }
        const existing = entries.get(work.key)
        // Las ya registradas no se seleccionan: se abre su registro para modificarlo.
        if (existing) { openEditor(work, existing, false); return }
        if (mode === 'multi') {
            setSelection(current => (current.some(item => item.key === work.key) ? current.filter(item => item.key !== work.key) : [...current, work]))
            return
        }
        if (busyKey) return
        setBusyKey(work.key)
        try {
            const entry = await ensureRegistered(user.id, work.type, work.id)
            setEntry(work.key, entry)
            openEditor(work, entry, true)
        } catch {
            setToast('No se pudo registrar. Inténtalo de nuevo.')
        } finally {
            setBusyKey(null)
        }
    }

    const finishSingle = async values => {
        if (!dialog) return
        setSaving(true)
        setDialogError('')
        try {
            const saved = await saveLogDetails(user.id, dialog.work.type, dialog.work.id, values)
            setEntry(dialog.work.key, saved)
            setDialog(null)
        } catch (error) {
            setDialogError(error?.message?.includes('valoración') ? error.message : 'No se pudo guardar. Inténtalo de nuevo.')
        } finally {
            setSaving(false)
        }
    }

    const removeSingle = async () => {
        if (!dialog) return
        setSaving(true)
        try {
            await deleteWorkLog(user.id, dialog.work.id, dialog.work.type)
            setEntry(dialog.work.key, null)
            setToast(`«${dialog.work.title}» ya no está en tu biblioteca`)
            setDialog(null)
        } catch {
            setDialogError('No se pudo quitar. Inténtalo de nuevo.')
        } finally {
            setSaving(false)
        }
    }

    const closeDialog = useCallback(() => setDialog(null), [])
    const closeBulk = useCallback(() => { setBulkOpen(false); setBulkError('') }, [])

    const runBulk = async withDetails => {
        setBulkError('')
        const works = [...selection]
        let done = 0
        const failed = []
        setBulkProgress(0)
        for (const work of works) {
            try {
                const saved = withDetails
                    ? await saveLogDetails(user.id, work.type, work.id, withDetails[work.key] || emptyValues())
                    : await ensureRegistered(user.id, work.type, work.id)
                setEntry(work.key, saved)
            } catch {
                failed.push(work)
            }
            done += 1
            setBulkProgress(done)
        }
        setBulkProgress(null)
        if (failed.length) {
            setSelection(failed)
            setBulkError(`No se pudieron guardar ${failed.length}. Vuelve a intentarlo.`)
            return
        }
        setSelection([])
        setBulkOpen(false)
        setToast(`${works.length} ${works.length === 1 ? 'obra registrada' : 'obras registradas'}`)
    }

    const changeMode = next => {
        setMode(next)
        if (next === 'single') setSelection([])
    }

    const typeLabel = type.label.toLowerCase()

    return (
        <div className={`page-container lp-page${mode === 'multi' && selection.length ? ' has-selection-bar' : ''}`}>
            <header className="lp-header">
                <div>
                    <h1>Registrar {typeLabel}</h1>
                    <p>{mode === 'single' ? 'Pulsa una obra para registrarla y ponerle nota, fecha o reseña.' : 'Selecciona varias y regístralas de golpe.'}</p>
                </div>
                <nav className="lp-types" aria-label="Tipo de obra">
                    {LOG_TYPES.map(item => (
                        <Link key={item.id} to={`/log/${item.id}`} replace className={item.id === type.id ? 'active' : ''} aria-current={item.id === type.id ? 'page' : undefined}>{item.label}</Link>
                    ))}
                </nav>
            </header>

            <div className="lp-toolbar">
                <label className="lp-search">
                    {Icon.search}
                    <input type="search" value={query} onChange={event => setQuery(event.target.value)} placeholder={`Buscar ${typeLabel}`} aria-label="Buscar obra" />
                    {query && <button type="button" className="lp-search-clear" onClick={() => setQuery('')} aria-label="Borrar búsqueda">{Icon.close}</button>}
                </label>
                <div className={`lp-mode is-${mode}`} role="group" aria-label="Modo de registro">
                    <span className="lp-mode-indicator" aria-hidden="true" />
                    <button type="button" className={mode === 'single' ? 'active' : ''} aria-pressed={mode === 'single'} onClick={() => changeMode('single')}>Una</button>
                    <button type="button" className={mode === 'multi' ? 'active' : ''} aria-pressed={mode === 'multi'} onClick={() => changeMode('multi')}>Varias</button>
                </div>
            </div>

            {!searching && (
                <nav className="lp-categories" aria-label="Categoría">
                    {[POPULAR, ...genres].map(item => (
                        <button key={item} type="button" className={item === genre ? 'active' : ''} aria-pressed={item === genre} onClick={() => setGenre(item)}>
                            {item === POPULAR ? 'Populares' : item}
                        </button>
                    ))}
                </nav>
            )}

            {searching && <h2 className="lp-section-title">{search.loading && !search.items ? 'Buscando…' : `Resultados para «${query.trim()}»`}</h2>}

            {(searching ? search.error : catalog.error) ? (
                <div className="lp-state">
                    <p>{searching ? search.error : catalog.error}</p>
                    {!searching && <button type="button" onClick={() => setRetry(value => value + 1)}>Reintentar</button>}
                </div>
            ) : (searching ? (search.loading && !search.items) : catalog.loading) ? (
                <div className="lp-grid" aria-busy="true">
                    {Array.from({ length: 18 }, (_, index) => <span key={index} className="lp-card is-skeleton"><span className="lp-card-cover" /><span className="lp-skeleton-line" /><span className="lp-skeleton-line is-short" /></span>)}
                </div>
            ) : list.length === 0 ? (
                <div className="lp-state"><p>{searching ? 'No hay obras con ese nombre.' : 'No hay obras en esta categoría.'}</p></div>
            ) : (
                <div className="lp-grid">
                    {list.map(work => (
                        <WorkCard key={work.key} work={work} entry={entries.get(work.key)} multi={mode === 'multi'}
                            selectedIndex={selectionIndex.has(work.key) ? selectionIndex.get(work.key) : -1}
                            busy={busyKey === work.key} onPress={press} />
                    ))}
                </div>
            )}

            {canGrow && <div ref={sentinelRef} className="lp-sentinel" aria-hidden="true">{loadingMore && <span className="lp-card-spinner" />}</div>}

            {mode === 'multi' && selection.length > 0 && !bulkOpen && toBody(
                <div className="lp-selection-bar" role="region" aria-label="Selección">
                    <span className="lp-selection-covers" aria-hidden="true">
                        {selection.slice(-3).map(work => <span key={work.key}>{work.image ? <img src={work.image} alt="" /> : null}</span>)}
                    </span>
                    <span className="lp-selection-count">{selection.length} {selection.length === 1 ? 'seleccionada' : 'seleccionadas'}</span>
                    <button type="button" className="lp-ghost" onClick={() => setSelection([])}>Borrar selección</button>
                    <button type="button" className="lp-primary" onClick={() => { setBulkError(''); setBulkOpen(true) }}>Registrar ({selection.length})</button>
                </div>
            )}

            {dialog && (
                <SingleLogDialog key={dialog.work.key} work={dialog.work} entry={dialog.entry} justRegistered={dialog.justRegistered}
                    saving={saving} error={dialogError} onDone={finishSingle} onRemove={removeSingle} onClose={closeDialog} />
            )}

            {bulkOpen && (
                <BulkLogDialog works={selection} entries={entries} progress={bulkProgress} error={bulkError}
                    onSaveAll={values => runBulk(values)} onSkip={() => runBulk(null)} onClose={closeBulk}
                    onRemoveItem={work => setSelection(current => current.filter(item => item.key !== work.key))} />
            )}

            {toast && toBody(<div className="lp-toast" role="status">{Icon.check}{toast}</div>)}
        </div>
    )
}

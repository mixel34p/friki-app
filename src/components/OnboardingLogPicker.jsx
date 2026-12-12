// Paso del onboarding: un /log simplificado, siempre en modo «Varias».
// Se marcan las portadas de lo que ya has jugado, visto o leído y al terminar se registran todas.
import { useEffect, useMemo, useState } from 'react'
import { getLogCatalog, LOG_TYPES, searchLogWorks } from '../lib/logCatalogService'
import './OnboardingLogPicker.css'

const PLACEHOLDER = { anime: 'Buscar anime', games: 'Buscar juego', manga: 'Buscar manga' }
const CHECK = <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="3.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5" /></svg>

export default function OnboardingLogPicker({ selection, onToggle }) {
    const [typeId, setTypeId] = useState('games')
    const [query, setQuery] = useState('')
    const [catalog, setCatalog] = useState({ loading: true, error: '', items: [] })
    const [retry, setRetry] = useState(0)
    const [search, setSearch] = useState({ loading: false, items: null })

    useEffect(() => {
        let active = true
        setCatalog({ loading: true, error: '', items: [] })
        getLogCatalog(typeId, { page: 1 })
            .then(result => { if (active) setCatalog({ loading: false, error: '', items: result.items.slice(0, 120) }) })
            .catch(() => { if (active) setCatalog({ loading: false, error: 'No se pudo cargar el catálogo.', items: [] }) })
        return () => { active = false }
    }, [typeId, retry])

    useEffect(() => {
        const term = query.trim()
        if (term.length < 2) { setSearch({ loading: false, items: null }); return undefined }
        const controller = new AbortController()
        setSearch(current => ({ ...current, loading: true }))
        const timer = setTimeout(() => {
            searchLogWorks(typeId, term, { signal: controller.signal })
                .then(items => { if (!controller.signal.aborted) setSearch({ loading: false, items }) })
                .catch(() => { if (!controller.signal.aborted) setSearch({ loading: false, items: [] }) })
        }, 320)
        return () => { clearTimeout(timer); controller.abort() }
    }, [query, typeId])

    const selected = useMemo(() => new Set(selection.map(work => work.key)), [selection])
    const countByType = useMemo(() => selection.reduce((counts, work) => ({ ...counts, [work.type]: (counts[work.type] || 0) + 1 }), {}), [selection])

    const searching = query.trim().length >= 2
    const list = searching ? (search.items || []) : catalog.items
    const loading = searching ? search.loading && !search.items : catalog.loading

    return (
        <div className="olp">
            <div className="olp-tabs" role="tablist" aria-label="Tipo de obra">
                {LOG_TYPES.map(type => {
                    const count = countByType[type.type] || 0
                    return (
                        <button key={type.id} type="button" role="tab" aria-selected={type.id === typeId}
                            className={`olp-tab${type.id === typeId ? ' is-active' : ''}`}
                            onClick={() => { setTypeId(type.id); setQuery('') }}>
                            {type.label}
                            {count > 0 && <span className="olp-tab-count">{count}</span>}
                        </button>
                    )
                })}
            </div>

            <label className="olp-search">
                <svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M11 4.5a6.5 6.5 0 1 0 0 13 6.5 6.5 0 0 0 0-13zM20 20l-4.2-4.2" /></svg>
                <input type="search" value={query} onChange={event => setQuery(event.target.value)} placeholder={PLACEHOLDER[typeId]} aria-label={PLACEHOLDER[typeId]} />
                {query && <button type="button" className="olp-clear" onClick={() => setQuery('')} aria-label="Borrar búsqueda">×</button>}
            </label>

            <div className="olp-scroll">
                {!searching && catalog.error ? (
                    <div className="olp-state">
                        <p>{catalog.error}</p>
                        <button type="button" className="olp-retry" onClick={() => setRetry(value => value + 1)}>Reintentar</button>
                    </div>
                ) : loading ? (
                    <div className="olp-grid" aria-busy="true">
                        {Array.from({ length: 10 }, (_, index) => <span key={index} className="olp-skeleton" />)}
                    </div>
                ) : !list.length ? (
                    <div className="olp-state"><p>No hay obras con ese nombre.</p></div>
                ) : (
                    <div className="olp-grid">
                        {list.map(work => {
                            const isOn = selected.has(work.key)
                            return (
                                <button key={work.key} type="button" className={`olp-card${isOn ? ' is-selected' : ''}`} aria-pressed={isOn} onClick={() => onToggle(work)} title={work.title}>
                                    <span className="olp-cover">
                                        {work.image ? <img src={work.image} alt="" decoding="async" /> : <span className="olp-fallback">{work.title}</span>}
                                        <span className="olp-check" aria-hidden="true">{isOn ? CHECK : null}</span>
                                    </span>
                                    <span className="olp-title">{work.title}</span>
                                </button>
                            )
                        })}
                    </div>
                )}
            </div>
        </div>
    )
}

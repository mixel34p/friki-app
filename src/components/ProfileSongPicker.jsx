// Selector de la canción del perfil (Editar perfil en el navegador): portada cuadrada con «+» o la canción
// elegida; al pulsar se abre debajo un buscador como el de favoritas. Sin texto salen las canciones más
// escuchadas ahora en Deezer; cada resultado se puede escuchar 30 s antes de elegirlo.
import { useCallback, useEffect, useRef, useState } from 'react'
import './ProfileSongPicker.css'

let jsonpCounter = 0

/** Deezer no permite CORS desde el navegador: se pide por JSONP con un callback único por petición. */
function deezerJsonp(path, params = {}) {
    return new Promise((resolve, reject) => {
        const callback = `__gsDeezer${Date.now()}${++jsonpCounter}`
        const script = document.createElement('script')
        let timer = null
        const cleanup = () => {
            clearTimeout(timer)
            delete window[callback]
            script.remove()
        }
        window[callback] = data => { cleanup(); resolve(data) }
        script.onerror = () => { cleanup(); reject(new Error('No se pudo contactar con Deezer')) }
        timer = setTimeout(() => { cleanup(); reject(new Error('Deezer tardó demasiado')) }, 9000)
        const query = new URLSearchParams({ ...params, output: 'jsonp', callback })
        script.src = `https://api.deezer.com/${path}?${query}`
        document.body.appendChild(script)
    })
}

const toTrack = track => ({
    trackId: track.id,
    name: track.title,
    artist: track.artist?.name || '',
    cover: track.album?.cover_medium || track.album?.cover || '',
    previewUrl: track.preview,
})

const parseTracks = data => (data?.data || data?.tracks?.data || []).map(toTrack).filter(track => track.previewUrl)

const PLUS = <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14" /></svg>
const CLOSE = <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" /></svg>
const SEARCH = <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="6.5" /><path d="M20 20l-4.2-4.2" /></svg>
const CHECK = <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5" /></svg>
const PLAY = <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5.5v13l11-6.5z" /></svg>
const PAUSE = <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 5h3.5v14H7zM13.5 5H17v14h-3.5z" /></svg>
const NOTE = <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 18V5l11-2v13" /><circle cx="6" cy="18" r="3" /><circle cx="17" cy="16" r="3" /></svg>

/** Un único reproductor para las previsualizaciones de 30 s. */
function usePreview() {
    const audioRef = useRef(null)
    const [playingId, setPlayingId] = useState(null)

    const stop = useCallback(() => {
        audioRef.current?.pause()
        setPlayingId(null)
    }, [])

    const toggle = useCallback(track => {
        if (!track?.previewUrl) return
        if (!audioRef.current) {
            audioRef.current = new Audio()
            audioRef.current.volume = 0.6
            audioRef.current.addEventListener('ended', () => setPlayingId(null))
        }
        const audio = audioRef.current
        if (playingId === track.trackId) { stop(); return }
        audio.src = track.previewUrl
        audio.play().then(() => setPlayingId(track.trackId)).catch(() => setPlayingId(null))
    }, [playingId, stop])

    useEffect(() => () => { audioRef.current?.pause(); audioRef.current = null }, [])
    return { playingId, toggle, stop }
}

function TrackCard({ track, chosen, playing, onPick, onPreview }) {
    return (
        <div className={`song-candidate${chosen ? ' is-chosen' : ''}${playing ? ' is-playing' : ''}`}>
            <button type="button" className="song-candidate-pick" onClick={() => onPick(track)} disabled={chosen}
                aria-label={chosen ? `${track.name} (elegida)` : `Elegir ${track.name} de ${track.artist}`}>
                <span className="song-candidate-cover">
                    {track.cover ? <img src={track.cover} alt="" loading="lazy" decoding="async" /> : <span className="song-candidate-fallback">{NOTE}</span>}
                    {chosen && <span className="song-candidate-check">{CHECK}</span>}
                </span>
                <span className="song-candidate-text">
                    <strong>{track.name}</strong>
                    <small>{track.artist}</small>
                </span>
            </button>
            <button type="button" className="song-candidate-play" onClick={() => onPreview(track)}
                aria-label={playing ? `Parar ${track.name}` : `Escuchar ${track.name}`} title={playing ? 'Parar' : 'Escuchar 30 s'}>
                {playing ? PAUSE : PLAY}
            </button>
        </div>
    )
}

export default function ProfileSongPicker({ value, onChange }) {
    const song = value && typeof value === 'object' ? value : null
    const [open, setOpen] = useState(false)
    const [query, setQuery] = useState('')
    const [results, setResults] = useState([])
    const [popular, setPopular] = useState(null)
    const [loading, setLoading] = useState(false)
    const [error, setError] = useState('')
    const inputRef = useRef(null)
    const panelRef = useRef(null)
    const requestRef = useRef(0)
    const { playingId, toggle, stop } = usePreview()

    const close = useCallback(() => { setOpen(false); setQuery(''); setResults([]); setError(''); stop() }, [stop])

    useEffect(() => {
        if (!open) return undefined
        inputRef.current?.focus({ preventScroll: true })
        panelRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' })
        const onKey = event => { if (event.key === 'Escape') { event.stopPropagation(); close() } }
        window.addEventListener('keydown', onKey, true)
        return () => window.removeEventListener('keydown', onKey, true)
    }, [open, close])

    // Sin texto: lo más escuchado ahora (se pide una vez).
    useEffect(() => {
        if (!open || popular) return
        deezerJsonp('chart/0/tracks', { limit: 12 })
            .then(data => setPopular(parseTracks(data)))
            .catch(() => setPopular([]))
    }, [open, popular])

    useEffect(() => {
        const term = query.trim()
        if (term.length < 2) { setResults([]); setLoading(false); setError(''); return undefined }
        const requestId = ++requestRef.current
        setLoading(true)
        setError('')
        const timer = setTimeout(() => {
            deezerJsonp('search', { q: term, limit: 12 })
                .then(data => { if (requestId === requestRef.current) setResults(parseTracks(data)) })
                .catch(() => { if (requestId === requestRef.current) setError('No se pudo buscar ahora mismo.') })
                .finally(() => { if (requestId === requestRef.current) setLoading(false) })
        }, 350)
        return () => clearTimeout(timer)
    }, [query])

    const pick = track => { onChange(track); close() }
    const typing = query.trim().length >= 2
    const list = typing ? results : (popular || [])
    const showSkeleton = typing ? loading && !results.length : popular === null

    return (
        <div className="song-picker">
            <div className="song-picker-current">
                {song ? (
                    <div className={`song-selected${open ? ' is-active' : ''}`}>
                        <button type="button" className="song-selected-cover" onClick={() => toggle(song)}
                            aria-label={playingId === song.trackId ? 'Parar' : `Escuchar ${song.name}`}>
                            {song.cover ? <img src={song.cover} alt="" /> : NOTE}
                            <span className="song-selected-play">{playingId === song.trackId ? PAUSE : PLAY}</span>
                        </button>
                        <span className="song-selected-text">
                            <strong>{song.name}</strong>
                            <small>{song.artist}</small>
                        </span>
                        <button type="button" className="song-selected-change" onClick={() => (open ? close() : setOpen(true))}>
                            {open ? 'Cerrar' : 'Cambiar'}
                        </button>
                        <button type="button" className="song-icon-button" onClick={() => { stop(); onChange(null) }} aria-label="Quitar canción" title="Quitar">
                            {CLOSE}
                        </button>
                    </div>
                ) : (
                    <button type="button" className={`song-add${open ? ' is-active' : ''}`} onClick={() => (open ? close() : setOpen(true))}
                        aria-expanded={open} aria-label="Elegir canción del perfil">
                        <span className="song-add-slot">{PLUS}</span>
                        <span className="song-add-text">
                            <strong>Añadir canción</strong>
                            <small>Sonará cuando entren en tu perfil</small>
                        </span>
                    </button>
                )}
            </div>

            {open && (
                <section ref={panelRef} className="song-panel" aria-label="Buscar canción">
                    <span className="song-panel-notch" aria-hidden="true" />
                    <header className="song-panel-header">
                        <h3>Elegir canción</h3>
                        <button type="button" className="song-icon-button" onClick={close} aria-label="Cerrar">{CLOSE}</button>
                    </header>

                    <label className="song-search">
                        {SEARCH}
                        <input ref={inputRef} type="search" value={query} onChange={event => setQuery(event.target.value)}
                            placeholder="Busca una canción o un artista" aria-label="Buscar canción o artista" />
                    </label>

                    <div className="song-panel-body" aria-busy={loading || popular === null}>
                        <h4>{typing ? 'Resultados' : 'Lo más escuchado ahora'}</h4>
                        {error ? <p className="song-panel-empty">{error}</p> : list.length > 0 ? (
                            <div className="song-candidates">
                                {list.map(track => (
                                    <TrackCard key={track.trackId} track={track} chosen={song?.trackId === track.trackId}
                                        playing={playingId === track.trackId} onPick={pick} onPreview={toggle} />
                                ))}
                            </div>
                        ) : showSkeleton ? (
                            <div className="song-candidates" aria-hidden="true">
                                {Array.from({ length: 8 }, (_, index) => <div key={index} className="song-candidate is-skeleton"><span className="song-candidate-cover" /></div>)}
                            </div>
                        ) : (
                            <p className="song-panel-empty">{typing ? 'No hay canciones con ese nombre.' : 'Escribe arriba para buscar.'}</p>
                        )}
                    </div>
                </section>
            )}
        </div>
    )
}

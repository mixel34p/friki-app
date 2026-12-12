// Menú para registrar una obra (nota, fecha, reseña y spoiler), el mismo en toda la web:
// página /log, ficha de la obra, reviews y buscador global.
import { useCallback, useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useAuth } from '../context/AuthContext'
import { deleteWorkLog } from '../lib/libraryService'
import { saveLogDetails, todayISO, TYPE_LABEL } from '../lib/logCatalogService'
import '../pages/LogPage.css'

const STAR = 'M12 2l3.09 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l6.91-1.01L12 2z'

export const Icon = {
    search: <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="6.5" /><path d="M20 20l-4.2-4.2" /></svg>,
    close: <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" /></svg>,
    check: <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5" /></svg>,
    back: <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m15 18-6-6 6-6" /></svg>,
}

/** Capas superpuestas fuera del contenedor de la página (que puede tener transformaciones). */

export const toBody = node => createPortal(node, document.body)

/* ─────────── Campos de registro ─────────── */

/** Estrellas con medias (mitad izquierda = media). Pulsar la nota que ya tienes la quita. */
function StarInput({ value, onChange, size = 34, idPrefix }) {
    const [hover, setHover] = useState(0)
    const shown = hover || value || 0
    return (
        <div className="lp-stars" style={{ '--star': `${size}px` }} onMouseLeave={() => setHover(0)}>
            <div className="lp-stars-row" role="radiogroup" aria-label="Valoración">
                {[1, 2, 3, 4, 5].map(star => {
                    const fill = shown >= star ? 'full' : shown === star - 0.5 ? 'half' : 'none'
                    const clip = `${idPrefix}-half-${star}`
                    return (
                        <span key={star} className={`lp-star is-${fill}`}>
                            <svg viewBox="0 0 24 24" aria-hidden="true">
                                <defs><clipPath id={clip}><rect x="0" y="0" width="12" height="24" /></clipPath></defs>
                                <path d={STAR} className="lp-star-base" />
                                {fill !== 'none' && <path d={STAR} className="lp-star-fill" clipPath={fill === 'half' ? `url(#${clip})` : undefined} />}
                            </svg>
                            {[star - 0.5, star].map(option => (
                                <button key={option} type="button" className={`lp-star-hit ${option === star ? 'is-right' : 'is-left'}`}
                                    role="radio" aria-checked={value === option} aria-label={`${String(option).replace('.', ',')} estrellas`}
                                    onMouseEnter={() => setHover(option)} onFocus={() => setHover(option)} onBlur={() => setHover(0)}
                                    onClick={() => onChange(option === value ? null : option)} />
                            ))}
                        </span>
                    )
                })}
            </div>
            <span className={`lp-stars-value${shown ? '' : ' is-empty'}`}>{shown ? String(shown).replace('.', ',') : 'Sin nota'}</span>
        </div>
    )
}

/** Caja de texto que crece con lo que escribes. */
function AutoTextarea({ value, onChange, minRows = 3, ...props }) {
    const ref = useRef(null)
    useEffect(() => {
        const node = ref.current
        if (!node) return
        node.style.height = 'auto'
        node.style.height = `${node.scrollHeight + 2}px`
    }, [value])
    return <textarea ref={ref} rows={minRows} value={value} onChange={onChange} {...props} />
}

const yesterdayISO = () => {
    const date = new Date()
    date.setDate(date.getDate() - 1)
    return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
}

/** Nota, fecha y reseña. `compact` para las filas de «Varias». */
export function LogFields({ value, onChange, compact = false, idPrefix }) {
    const set = (field, fieldValue) => onChange({ ...value, [field]: fieldValue })
    const hasReview = Boolean(String(value.review_text || '').trim())
    const today = todayISO()
    const yesterday = yesterdayISO()
    const date = value.finished_date ? String(value.finished_date).slice(0, 10) : ''
    return (
        <div className={`lp-fields${compact ? ' is-compact' : ''}`}>
            <section className="lp-field">
                <span className="lp-label">Valoración</span>
                <StarInput value={value.rating} onChange={rating => set('rating', rating)} size={compact ? 26 : 34} idPrefix={idPrefix} />
            </section>

            <section className="lp-field">
                <span className="lp-label">Terminado</span>
                <div className="lp-date-chips" role="group" aria-label="Fecha">
                    <button type="button" className={date === today ? 'active' : ''} aria-pressed={date === today} onClick={() => set('finished_date', today)}>Hoy</button>
                    <button type="button" className={date === yesterday ? 'active' : ''} aria-pressed={date === yesterday} onClick={() => set('finished_date', yesterday)}>Ayer</button>
                    {/* El selector siempre enseña la fecha puesta (también si es hoy o ayer) */}
                    <label className={`lp-date-pick${date ? ' active' : ''}`}>
                        <input type="date" value={date} max={today} aria-label="Fecha en que la terminaste" onChange={event => set('finished_date', event.target.value)} />
                    </label>
                    {date && <button type="button" className="lp-date-none" onClick={() => set('finished_date', '')}>Sin fecha</button>}
                </div>
            </section>

            <section className="lp-field">
                <label className="lp-label" htmlFor={`${idPrefix}-review`}>Reseña <small>opcional</small></label>
                <AutoTextarea id={`${idPrefix}-review`} className="lp-review" value={value.review_text || ''} maxLength={5000}
                    minRows={compact ? 2 : 3} placeholder="¿Qué te ha parecido?" onChange={event => set('review_text', event.target.value)} />
                {hasReview && (
                    <label className={`lp-switch${value.contains_spoiler ? ' is-on' : ''}`}>
                        <input type="checkbox" checked={Boolean(value.contains_spoiler)} onChange={event => set('contains_spoiler', event.target.checked)} />
                        <span className="lp-switch-track" aria-hidden="true"><span /></span>
                        <span className="lp-switch-text">Contiene spoilers</span>
                    </label>
                )}
            </section>
        </div>
    )
}

export const emptyValues = () => ({ rating: null, finished_date: '', review_text: '', contains_spoiler: false })
export const valuesFromEntry = entry => (entry ? {
    rating: entry.rating == null ? null : Number(entry.rating),
    finished_date: entry.finished_date ? String(entry.finished_date).slice(0, 10) : '',
    review_text: entry.review_text || '',
    contains_spoiler: Boolean(entry.contains_spoiler),
} : emptyValues())

export function useEscape(onEscape) {
    useEffect(() => {
        const onKey = event => { if (event.key === 'Escape') onEscape() }
        window.addEventListener('keydown', onKey)
        const previous = document.body.style.overflow
        document.body.style.overflow = 'hidden'
        return () => { window.removeEventListener('keydown', onKey); document.body.style.overflow = previous }
    }, [onEscape])
}

/* ─────────── Menú de una obra ─────────── */

export function SingleLogDialog({ work, entry, justRegistered, saving, error, onDone, onRemove, onClose }) {
    const [values, setValues] = useState(() => valuesFromEntry(entry))
    const [confirmRemove, setConfirmRemove] = useState(false)
    useEscape(onClose)
    return toBody(
        <div className="lp-layer" role="presentation" onMouseDown={event => { if (event.target === event.currentTarget) onClose() }}>
            <section className="lp-dialog" role="dialog" aria-modal="true" aria-labelledby="lp-dialog-title">
                <header className="lp-dialog-head">
                    <span className="lp-dialog-cover">{work.image ? <img src={work.image} alt="" /> : null}</span>
                    <div className="lp-dialog-info">
                        <span className={`lp-dialog-status${justRegistered ? ' is-new' : ''}`}>{Icon.check}{justRegistered ? 'Registrada' : 'En tu biblioteca'}</span>
                        <h2 id="lp-dialog-title">{work.title}</h2>
                        <small>{[TYPE_LABEL[work.type], work.year].filter(Boolean).join(' · ')}</small>
                    </div>
                    <button type="button" className="lp-icon-button" onClick={onClose} aria-label="Cerrar (sigue registrada)" title="Cerrar">{Icon.close}</button>
                </header>

                <LogFields value={values} onChange={setValues} idPrefix={`single-${work.key.replace(/[^a-z0-9]/gi, '')}`} />
                {error && <p className="lp-error" role="alert">{error}</p>}

                <footer className="lp-dialog-foot">
                    {confirmRemove ? (
                        <div className="lp-remove-confirm">
                            <span>¿Quitar de tu biblioteca?</span>
                            <button type="button" className="lp-ghost" onClick={() => setConfirmRemove(false)} disabled={saving}>No</button>
                            <button type="button" className="lp-danger" onClick={onRemove} disabled={saving}>Quitar</button>
                        </div>
                    ) : (
                        <button type="button" className="lp-remove" onClick={() => setConfirmRemove(true)} disabled={saving}>Quitar de mi biblioteca</button>
                    )}
                    {!confirmRemove && <button type="button" className="lp-primary" onClick={() => onDone(values)} disabled={saving}>{saving ? 'Guardando…' : 'Hecho'}</button>}
                </footer>
            </section>
        </div>
    )
}

/**
 * El menú con su lógica: guarda (y registra si hacía falta) o quita la obra.
 * `work`: { id, type, title, image, year }. `onChange(entrada | null)` tras guardar o quitar.
 */
export default function WorkLogDialog({ work, entry, justRegistered = false, onClose, onChange }) {
    const { user } = useAuth()
    const [saving, setSaving] = useState(false)
    const [error, setError] = useState('')
    const key = work ? `${work.type}:${work.id}` : ''

    const done = async values => {
        if (!user?.id || !work) return
        setSaving(true)
        setError('')
        try {
            const saved = await saveLogDetails(user.id, work.type, work.id, values)
            onChange?.(saved)
            onClose?.()
        } catch (saveError) {
            setError(saveError?.message?.includes('valoración') ? saveError.message : 'No se pudo guardar. Inténtalo de nuevo.')
        } finally {
            setSaving(false)
        }
    }

    const remove = async () => {
        if (!user?.id || !work) return
        setSaving(true)
        try {
            await deleteWorkLog(user.id, work.id, work.type)
            onChange?.(null)
            onClose?.()
        } catch {
            setError('No se pudo quitar. Inténtalo de nuevo.')
        } finally {
            setSaving(false)
        }
    }

    const close = useCallback(() => onClose?.(), [onClose])
    if (!work) return null
    return <SingleLogDialog key={key} work={{ ...work, key, id: String(work.id) }} entry={entry} justRegistered={justRegistered}
        saving={saving} error={error} onDone={done} onRemove={remove} onClose={close} />
}

import { useState, useEffect, useRef } from 'react'
import { createPortal } from 'react-dom'
import { useNavigate } from 'react-router-dom'
import { useAuth } from '../context/AuthContext'
import { claimInvitation } from '../lib/invitationService'
import { clearInvitation, invitationFromSearch, readInvitation } from '../lib/invitations'
import { supabase } from '../lib/supabase'
import { createList, incrementTemplateUses } from '../lib/listService'
import { clearGuestListDraft, readGuestListDraft } from '../lib/guestListDraft'
import { navigatePwaRoute } from '../lib/pwaRouteTransition'
import LoadingSpinner from '../components/LoadingSpinner'
import DefaultAvatar from '../components/DefaultAvatar'
import ImageCropperModal from '../components/ImageCropperModal'
import OnboardingLogPicker from '../components/OnboardingLogPicker'
import { ensureRegistered } from '../lib/logCatalogService'

import './Auth.css'
import './Onboarding.css'

const DEFAULT_THEME_COLOR = '#14b8a6'

const getAgeFromBirthDate = (value) => {
    const [year, month, day] = value.split('-').map(Number)
    const today = new Date()
    let age = today.getFullYear() - year
    const birthdayHasNotPassed = today.getMonth() + 1 < month ||
        (today.getMonth() + 1 === month && today.getDate() < day)
    if (birthdayHasNotPassed) age -= 1
    return age
}

const getBirthDateError = (value) => {
    const [year, month, day] = value.split('-').map(Number)
    if (!year || !month || !day) return 'La fecha no es correcta.'

    const birthDate = new Date(year, month - 1, day)
    const today = new Date()
    today.setHours(0, 0, 0, 0)
    if (
        birthDate.getFullYear() !== year ||
        birthDate.getMonth() !== month - 1 ||
        birthDate.getDate() !== day ||
        birthDate > today
    ) return 'La fecha no es correcta.'

    const age = getAgeFromBirthDate(value)
    if (age < 16) return 'Tienes que tener 16 años o más para acceder.'

    return ''
}

export default function Onboarding() {
    const { user, refreshProfile, signOut } = useAuth()
    const navigate = useNavigate()
    const onboardingStepStorageKey = user?.id ? `geeksphere-onboarding-step:${user.id}` : null
    const onboardingDraftStorageKey = user?.id ? `geeksphere-onboarding-draft:${user.id}` : null
    const [savedDraft, setSavedDraft] = useState(() => {
        if (!onboardingDraftStorageKey || typeof window === 'undefined') return {}
        try {
            return JSON.parse(window.sessionStorage.getItem(onboardingDraftStorageKey) || '{}')
        } catch {
            return {}
        }
    })
    const [hydratedDraftKey, setHydratedDraftKey] = useState(onboardingDraftStorageKey)
    
    const [step, setStep] = useState(() => {
        if (!onboardingStepStorageKey || typeof window === 'undefined') return 1
        try {
            return window.sessionStorage.getItem(onboardingStepStorageKey) === '2' ? 2 : 1
        } catch {
            return 1
        }
    })
    const [loading, setLoading] = useState(false)
    const [error, setError] = useState(null)
    const [fieldErrors, setFieldErrors] = useState({})
    
    // Form State
    const [username, setUsername] = useState(savedDraft.username || '')
    const [usernameAvailability, setUsernameAvailability] = useState('idle')
    const [displayName, setDisplayName] = useState(savedDraft.displayName || '')
    // Collected in the onboarding UI; persistence will be added with the profile schema change.
    const [birthDate, setBirthDate] = useState(savedDraft.birthDate || '')
    const [showBirthDateConfirm, setShowBirthDateConfirm] = useState(false)
    const birthDateInputRef = useRef(null)
    // Files
    const [avatarFile, setAvatarFile] = useState(null)
    const [avatarPreview, setAvatarPreview] = useState(null)

    // Cropper State
    const [cropModal, setCropModal] = useState({ isOpen: false, type: null, src: null, aspect: 1 })

    // Paso 2: obras ya disfrutadas que se registran al terminar (/log simplificado)
    const [selection, setSelection] = useState(Array.isArray(savedDraft.selection) ? savedDraft.selection : [])
    const [registered, setRegistered] = useState(null)
    const toggleWork = work => setSelection(current => (
        current.some(item => item.key === work.key) ? current.filter(item => item.key !== work.key) : [...current, work]
    ))

    useEffect(() => {
        if (!onboardingDraftStorageKey || hydratedDraftKey === onboardingDraftStorageKey) return

        let draft = {}
        try {
            draft = JSON.parse(window.sessionStorage.getItem(onboardingDraftStorageKey) || '{}')
        } catch {}

        setSavedDraft(draft)
        setUsername(draft.username || '')
        setDisplayName(draft.displayName || '')
        setBirthDate(draft.birthDate || '')
        setSelection(Array.isArray(draft.selection) ? draft.selection : [])
        try {
            setStep(window.sessionStorage.getItem(onboardingStepStorageKey) === '2' ? 2 : 1)
        } catch {
            setStep(1)
        }
        setHydratedDraftKey(onboardingDraftStorageKey)
    }, [onboardingDraftStorageKey, onboardingStepStorageKey, hydratedDraftKey])

    useEffect(() => {
        if (!onboardingStepStorageKey || hydratedDraftKey !== onboardingDraftStorageKey) return
        try {
            window.sessionStorage.setItem(onboardingStepStorageKey, String(step))
        } catch {}
    }, [onboardingDraftStorageKey, onboardingStepStorageKey, hydratedDraftKey, step])

    useEffect(() => {
        if (!onboardingDraftStorageKey || hydratedDraftKey !== onboardingDraftStorageKey) return
        try {
            window.sessionStorage.setItem(onboardingDraftStorageKey, JSON.stringify({
                username,
                displayName,
                birthDate,
                selection
            }))
        } catch {}
    }, [onboardingDraftStorageKey, hydratedDraftKey, username, displayName, birthDate, selection])

    useEffect(() => {
        if (!user || hydratedDraftKey !== onboardingDraftStorageKey) return
        const metadata = user.user_metadata || {}
        const emailName = user.email?.split('@')[0] || ''
        const discordIdentity = user.identities?.find(identity => identity.provider === 'discord')
        const discordMetadata = discordIdentity?.identity_data || {}
        const twitchIdentity = user.identities?.find(identity => identity.provider === 'twitch')
        const twitchMetadata = twitchIdentity?.identity_data || {}
        const discordCustomClaims = discordMetadata.custom_claims || metadata.custom_claims || {}
        const isDiscordSignup = user.app_metadata?.provider === 'discord' || Boolean(discordIdentity)
        const isTwitchSignup = user.app_metadata?.provider === 'twitch' || Boolean(twitchIdentity)
        const discordUsername = discordMetadata.username || discordMetadata.user_name || discordMetadata.preferred_username ||
            metadata.username || metadata.user_name || metadata.preferred_username || metadata.full_name || metadata.name || emailName
        const twitchUsername = twitchMetadata.login || twitchMetadata.preferred_username || twitchMetadata.user_name || twitchMetadata.username ||
            metadata.login || metadata.preferred_username || metadata.user_name || metadata.username || metadata.name || metadata.full_name || emailName
        const sourceUsername = isDiscordSignup
            ? discordUsername
            : isTwitchSignup
                ? twitchUsername
                : metadata.username || metadata.preferred_username || metadata.user_name || emailName || metadata.name || metadata.full_name || ''
        const safeUsername = sourceUsername
            .split('#')[0]
            .normalize('NFD')
            .replace(/[\u0300-\u036f]/g, '')
            .toLowerCase()
            .replace(/[^a-z0-9_]/g, '')
            .slice(0, 20)
        const autoTwitchUsernameCandidates = [emailName, metadata.login, metadata.preferred_username, metadata.user_name, metadata.username, metadata.name, metadata.full_name]
            .filter(Boolean)
            .map(value => value.replace(/^@/, '').trim().toLowerCase())
        const savedUsernameIsOldAutoTwitchValue = isTwitchSignup && savedDraft.username &&
            autoTwitchUsernameCandidates.includes(savedDraft.username.replace(/^@/, '').trim().toLowerCase())
        if (!savedDraft.username || savedUsernameIsOldAutoTwitchValue) {
            setUsername(safeUsername.length >= 3 ? safeUsername : `geek${user.id.replace(/-/g, '').slice(0, 8)}`)
        }
        const discordDisplayName = discordMetadata.global_name || discordCustomClaims.global_name ||
            discordMetadata.display_name || metadata.global_name || metadata.custom_claims?.global_name ||
            metadata.display_name || metadata.full_name || metadata.name || metadata.username || emailName
        const previousDiscordNameSuggestions = [
            discordMetadata.username,
            discordMetadata.user_name,
            discordMetadata.full_name,
            discordMetadata.name,
            metadata.username,
            metadata.user_name,
            metadata.full_name,
            metadata.name
        ].filter(Boolean).map(value => value.split('#')[0].replace(/^@/, '').trim().toLowerCase())
        const savedDisplayNameIsOldDiscordUsername = isDiscordSignup && savedDraft.displayName &&
            previousDiscordNameSuggestions.includes(savedDraft.displayName.replace(/^@/, '').trim().toLowerCase())
        const autoTwitchDisplayNameCandidates = [emailName, metadata.name, metadata.full_name, metadata.display_name, metadata.username, metadata.user_name]
            .filter(Boolean)
            .map(value => value.replace(/^@/, '').trim().toLowerCase())
        const savedDisplayNameIsOldAutoTwitchValue = isTwitchSignup && savedDraft.displayName &&
            autoTwitchDisplayNameCandidates.includes(savedDraft.displayName.replace(/^@/, '').trim().toLowerCase())
        if (!savedDraft.displayName || savedDisplayNameIsOldAutoTwitchValue) setDisplayName(isDiscordSignup
            ? discordDisplayName
            : isTwitchSignup
                ? twitchUsername
                : metadata.full_name || metadata.name || metadata.display_name || metadata.username || emailName || '')
        else if (savedDisplayNameIsOldDiscordUsername && discordDisplayName) setDisplayName(discordDisplayName)
    }, [user, onboardingDraftStorageKey, hydratedDraftKey, savedDraft.username, savedDraft.displayName])

    useEffect(() => {
        const normalizedUsername = username.trim().toLowerCase()
        if (!/^[a-zA-Z0-9_]{3,20}$/.test(normalizedUsername)) {
            setUsernameAvailability('idle')
            return
        }

        let isCurrent = true
        setUsernameAvailability('checking')
        const timeout = setTimeout(async () => {
            const { data, error: availabilityError } = await supabase
                .from('profiles')
                .select('id')
                .eq('username', normalizedUsername)
                .maybeSingle()

            if (!isCurrent) return
            if (availabilityError) setUsernameAvailability('error')
            else setUsernameAvailability(data && data.id !== user?.id ? 'taken' : 'available')
        }, 350)

        return () => {
            isCurrent = false
            clearTimeout(timeout)
        }
    }, [username, user?.id])

    const handleFileChange = (e, type) => {
        const file = e.target.files[0]
        if (!file) return
        
        if (file.size > 5 * 1024 * 1024) {
            setError('El archivo es demasiado grande (Máx: 5MB)')
            return
        }

        const previewUrl = URL.createObjectURL(file)
        setCropModal({
            isOpen: true,
            type,
            src: previewUrl,
            aspect: type === 'avatar' ? 1 : 16/5
        })
        setError(null)
        e.target.value = '' // Reset input
    }

    const handleCropComplete = (croppedBlob, croppedUrl) => {
        setAvatarFile(croppedBlob)
        setAvatarPreview(croppedUrl)
        setCropModal({ isOpen: false, type: null, src: null, aspect: 1 })
    }

    const uploadImage = async (file, folder) => {
        const fileExt = file.name?.split('.').pop() || file.type?.split('/')[1] || 'jpg'
        const fileName = `${user.id}-${Math.random()}.${fileExt}`
        const filePath = `${folder}/${fileName}`
        
        const { error: uploadError } = await supabase.storage
            .from('avatars')
            .upload(filePath, file, { contentType: file.type || `image/${fileExt}` })
            
        if (uploadError) throw uploadError
        
        const { data } = supabase.storage
            .from('avatars')
            .getPublicUrl(filePath)
            
        return data.publicUrl
    }

    const checkUsernameAvailability = async () => {
        if (!username || username.length < 3) return false
        
        const { data, error } = await supabase
            .from('profiles')
            .select('id')
            .eq('username', username)
            .maybeSingle()
        if (error) throw error
        return !data || data.id === user?.id // The profile may already exist if guest-list publication needs a retry.
    }

    const handleNextStep = async () => {
        setError(null)
        
        if (step === 1) {
            const nextFieldErrors = {
                username: !username.trim() ? 'Añade un nombre de usuario.' : '',
                displayName: !displayName.trim() ? 'Añade un nombre para mostrar.' : '',
                birthDate: !birthDate ? 'Añade tu fecha de nacimiento.' : ''
            }
            setFieldErrors(nextFieldErrors)
            if (Object.values(nextFieldErrors).some(Boolean)) return

            const birthDateError = getBirthDateError(birthDate)
            if (birthDateError) {
                setFieldErrors(current => ({ ...current, birthDate: birthDateError }))
                return
            }

            if (!/^[a-zA-Z0-9_]{3,20}$/.test(username)) {
                setFieldErrors(current => ({ ...current, username: 'Usa entre 3 y 20 letras, números o guiones bajos.' }))
                return
            }
            try {
                if (!(await checkUsernameAvailability())) {
                    setUsernameAvailability('taken')
                    return
                }
            } catch {
                setError('No se pudo comprobar el nombre de usuario. Inténtalo de nuevo.')
                return
            }
            
            setShowBirthDateConfirm(true)
        } else if (step === 2) {
            handleSubmit()
        }
    }

    const handleSubmit = async () => {
        setLoading(true)
        setError(null)
        
        try {
            let publishedGuestListId = null
            let finalAvatarUrl = null
            if (avatarFile) {
                let url = await uploadImage(avatarFile, 'avatars')
                finalAvatarUrl = url ? `${url}?t=${Date.now()}` : null
            }

            const invitation = readInvitation() || invitationFromSearch(window.location.search)
            if (invitation) {
                await claimInvitation(invitation)
                clearInvitation(invitation.code)
            }

            const { error: profileError } = await supabase
                .from('profiles')
                .insert({
                    id: user.id,
                    username: username.toLowerCase(),
                    display_name: displayName,
                    bio: '',
                    avatar_url: finalAvatarUrl,
                    banner_url: null,
                    pronouns: '',
                    platforms: [],
                    theme_color: DEFAULT_THEME_COLOR,
                    favorite_games: [],
                    favorite_animes: [],
                    onboarding_completed: true
                })
                
            if (profileError) {
                if (profileError.code === '23505') {
                    const { data: existingProfile, error: profileLookupError } = await supabase
                        .from('profiles').select('id').eq('id', user.id).maybeSingle()
                    if (profileLookupError) throw profileLookupError
                    if (!existingProfile) throw new Error('Ese nombre de usuario ya está registrado.')
                } else throw profileError
            }

            // Lo elegido en el paso 2 entra en la biblioteca, sin nota ni reseña (como «Registrar» en /log).
            // Si alguna falla no se bloquea la entrada: se puede registrar luego.
            for (const [index, work] of selection.entries()) {
                setRegistered(index + 1)
                try { await ensureRegistered(user.id, work.type, work.id) }
                catch (registerError) { console.warn('No se pudo registrar', work.key, registerError) }
            }

            const guestListDraft = readGuestListDraft(null, { requireRegistration: true })
            if (guestListDraft?.payload) {
                const baseTitle = guestListDraft.baseTitle || guestListDraft.payload.title || guestListDraft.templateTitle || 'Mi lista'
                const publishedList = await createList({
                    ...guestListDraft.payload,
                    title: `${baseTitle} (${displayName.trim()})`,
                    user_id: user.id,
                    visibility: 'public',
                })
                publishedGuestListId = publishedList?.id || null
                if (guestListDraft.payload.template_id) {
                    try { await incrementTemplateUses(guestListDraft.payload.template_id) }
                    catch (counterError) { console.error('La lista se publicó, pero no se pudo actualizar el contador de usos:', counterError) }
                }
                if (publishedList?.id) clearGuestListDraft()
            }
            
            try {
                if (onboardingStepStorageKey) window.sessionStorage.removeItem(onboardingStepStorageKey)
                if (onboardingDraftStorageKey) window.sessionStorage.removeItem(onboardingDraftStorageKey)
            } catch {}
            await refreshProfile()
            if (publishedGuestListId) navigatePwaRoute(navigate, `/lists/${publishedGuestListId}`)
            else navigate(`/profile/${username.toLowerCase()}`)
            
        } catch (err) {
            console.error('Onboarding Error:', err)
            setError(err.message || 'Hubo un error al guardar tu perfil. Inténtalo de nuevo.')
            setLoading(false)
            setRegistered(null)
        }
    }

    return (
        <div className="onboarding-page onboarding-in-layout" style={{ '--brand-primary': DEFAULT_THEME_COLOR, '--brand-dark': DEFAULT_THEME_COLOR }}>
            <div className="onboarding-content-shell">
                <header className="onboarding-hero">
                    <img src="/icons/logo.png" alt="GeekSphere" />
                    <h1>Solo un paso<br /><span>más</span></h1>
                </header>

                <section className="onboarding-container" aria-label="Completa tu perfil">
                    <div className="register-progress" aria-label={`Paso ${step} de 2`}>
                        <div className="register-progress-track"><span style={{ width: `${(step / 2) * 100}%` }} /></div>
                        <div className="register-progress-labels">
                            {['Identidad', 'Tu biblioteca'].map((label, index) => (
                                <span className={index + 1 <= step ? 'active' : ''} key={label}>{label}</span>
                            ))}
                        </div>
                    </div>

                    {error && <div className="onboarding-error">{error}</div>}

                    <div key={step} className={`onboarding-stage onboarding-stage-${step}`}>
                {step === 1 && (
                    <div className="onboarding-step step-1 onboarding-identity-form auth-form">
                        <div className="onboarding-avatar-field">
                            <div className="onboarding-avatar-control">
                                <input id="onboarding-avatar" type="file" accept="image/*" onChange={event => handleFileChange(event, 'avatar')} hidden />
                                <label className="onboarding-avatar-photo" htmlFor="onboarding-avatar" title="Cambiar foto de perfil">
                                    {avatarPreview ? <img src={avatarPreview} alt="Cambiar foto de perfil" /> : <DefaultAvatar accent={DEFAULT_THEME_COLOR} />}
                                </label>
                                <label className="onboarding-avatar-add" htmlFor="onboarding-avatar" title="Cambiar foto de perfil" aria-label="Cambiar foto de perfil">
                                    <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2.5" aria-hidden="true"><path d="M12 5v14M5 12h14" /></svg>
                                </label>
                            </div>
                            <span>Foto de perfil</span>
                        </div>

                        <div className="input-group">
                            <label className="input-label" htmlFor="onboarding-username">Nombre de usuario</label>
                            <div className="onboarding-username-input">
                                <span aria-hidden="true">@</span>
                                <input
                                    id="onboarding-username"
                                    type="text"
                                    className="auth-input"
                                    value={username}
                                    onChange={event => {
                                        setUsername(event.target.value.toLowerCase().replace(/[^a-z0-9_]/g, '').slice(0, 20))
                                        setShowBirthDateConfirm(false)
                                        setFieldErrors(current => ({ ...current, username: '' }))
                                    }}
                                    placeholder="Ej.: mikasa_42"
                                    autoComplete="username"
                                    maxLength={20}
                                    aria-invalid={Boolean(fieldErrors.username)}
                                />
                            </div>
                            <div className="onboarding-username-preview" aria-live="polite">
                                <span className="onboarding-username-url">geeksphere.vercel.app/profile/</span>
                                <span className="onboarding-username-highlight">{username || 'tu_usuario'}</span>
                                {usernameAvailability !== 'idle' && (
                                    <span className={`onboarding-username-status is-${usernameAvailability}`}>
                                        {usernameAvailability === 'checking' && 'Comprobando...'}
                                        {usernameAvailability === 'taken' && 'En uso'}
                                        {usernameAvailability === 'available' && 'Es tuyo'}
                                        {usernameAvailability === 'error' && 'No se pudo comprobar'}
                                    </span>
                                )}
                            </div>
                            {fieldErrors.username && <span className="onboarding-field-error">{fieldErrors.username}</span>}
                        </div>
                        <div className="input-group">
                            <label className="input-label" htmlFor="onboarding-display-name">Nombre a mostrar</label>
                            <input 
                                id="onboarding-display-name"
                                type="text" 
                                className="auth-input"
                                value={displayName}
                                onChange={(e) => {
                                    setDisplayName(e.target.value)
                                    setShowBirthDateConfirm(false)
                                    setFieldErrors(current => ({ ...current, displayName: '' }))
                                }}
                                placeholder="Tu apodo genial"
                                maxLength={30}
                                aria-invalid={Boolean(fieldErrors.displayName)}
                            />
                            {fieldErrors.displayName && <span className="onboarding-field-error">{fieldErrors.displayName}</span>}
                        </div>
                        <div className="input-group">
                            <label className="input-label" htmlFor="onboarding-birth-date">Fecha de nacimiento</label>
                            <input
                                id="onboarding-birth-date"
                                type="date"
                                className="auth-input onboarding-date-input"
                                ref={birthDateInputRef}
                                value={birthDate}
                                onChange={event => {
                                    setBirthDate(event.target.value)
                                    setShowBirthDateConfirm(false)
                                    setFieldErrors(current => ({ ...current, birthDate: '' }))
                                }}
                                max={new Date().toISOString().slice(0, 10)}
                                aria-invalid={Boolean(fieldErrors.birthDate)}
                            />
                            {fieldErrors.birthDate
                                ? <span className="onboarding-field-error">{fieldErrors.birthDate}</span>
                                : <span className="onboarding-field-hint">No registramos tu fecha de nacimiento; es para comprobar que cumples con los requisitos de edad.</span>}
                        </div>
                    </div>
                )}

                {step === 2 && (
                    <div className="onboarding-step step-2 onboarding-library-step">
                        <div className="onboarding-library-intro">
                            <h2>¿Qué has disfrutado ya?</h2>
                            <p>Marca lo que ya has jugado, visto o leído y lo añadimos a tu biblioteca. Puedes saltarlo y hacerlo más tarde.</p>
                        </div>
                        <OnboardingLogPicker selection={selection} onToggle={toggleWork} />
                    </div>
                )}
                </div>

                    <div className="onboarding-actions">
                        <div className="onboarding-action-main">
                            <button className="btn btn-primary onboarding-next" onClick={handleNextStep} disabled={loading}>
                                {loading
                                    ? (registered && selection.length ? `Registrando ${registered} de ${selection.length}…` : <LoadingSpinner size="sm" />)
                                    : step === 2
                                        ? (selection.length ? `Registrar ${selection.length} ${selection.length === 1 ? 'obra' : 'obras'} y entrar` : 'Saltar por ahora')
                                        : 'Siguiente'}
                            </button>
                        </div>
                        {step === 1 ? (
                            <button type="button" className="onboarding-signout" onClick={signOut} disabled={loading}>Cerrar sesión</button>
                        ) : (
                            <button type="button" className="onboarding-signout" onClick={() => setStep(step - 1)} disabled={loading}>Atrás</button>
                        )}
                    </div>
                </section>
            </div>

            {showBirthDateConfirm && createPortal(
                <div className="onboarding-age-overlay">
                    <section className="onboarding-age-dialog" role="dialog" aria-modal="true" aria-labelledby="onboarding-age-title" aria-describedby="onboarding-age-description">
                        <div className="onboarding-age-dialog-heading">
                            <h2 id="onboarding-age-title">¿Estás seguro?</h2>
                            <button type="button" className="onboarding-age-close" aria-label="Corregir fecha de nacimiento" onClick={() => {
                                setShowBirthDateConfirm(false)
                                birthDateInputRef.current?.focus()
                            }}>
                                <svg viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="m18 6-12 12M6 6l12 12" /></svg>
                            </button>
                        </div>
                        <p id="onboarding-age-description">Según tu fecha de nacimiento, tienes {getAgeFromBirthDate(birthDate)} años.</p>
                        <div className="onboarding-age-dialog-actions">
                            <button type="button" className="onboarding-age-pill onboarding-age-pill-secondary" onClick={() => {
                                setShowBirthDateConfirm(false)
                                birthDateInputRef.current?.focus()
                            }}>Corregir</button>
                            <button type="button" className="onboarding-age-pill onboarding-age-pill-primary" onClick={() => {
                                setShowBirthDateConfirm(false)
                                setStep(2)
                            }}>Es correcto</button>
                        </div>
                    </section>
                </div>,
                document.body
            )}
            
            {cropModal.isOpen && (
                <ImageCropperModal 
                    imageSrc={cropModal.src}
                    aspect={cropModal.aspect}
                    onCropComplete={handleCropComplete}
                    onCancel={() => setCropModal({ isOpen: false, type: null, src: null, aspect: 1 })}
                />
            )}
        </div>
    )
}


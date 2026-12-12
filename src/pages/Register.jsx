import { useEffect, useState } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { useAuth } from '../context/AuthContext'
import SEO from '../components/SEO'
import AuthProviderButtons from '../components/AuthProviderButtons'
import AuthShell, { AuthBottomLink } from '../components/AuthShell'
import AuthInput from '../components/AuthInput'
import { invitationFromSearch, readInvitation, rememberInvitation, setInvitationFollow } from '../lib/invitations'
import './Auth.css'

export default function Register() {
    const [step, setStep] = useState(1)
    const [username, setUsername] = useState('')
    const [email, setEmail] = useState('')
    const [password, setPassword] = useState('')
    const [error, setError] = useState('')
    const [loading, setLoading] = useState(false)
    const [providerLoading, setProviderLoading] = useState('')
    const [showEmailForm, setShowEmailForm] = useState(false)
    const { signUp, signInWithProvider, rememberCurrentAccount } = useAuth()
    const location = useLocation()
    const navigate = useNavigate()
    const [invitation, setInvitation] = useState(() => {
        const incoming = invitationFromSearch(location.search)
        return readInvitation() || (incoming ? rememberInvitation(incoming) : null)
    })
    const addAccount = new URLSearchParams(location.search).get('addAccount') === '1'

    useEffect(() => {
        setShowEmailForm(false)
        setStep(1)
        setError('')
    }, [location.key])

    const handleNext = event => {
        event.preventDefault()
        setError('')
        if (step === 1) {
            if (username.length < 3) return setError('El nombre de usuario debe tener al menos 3 caracteres')
            if (username.length > 20) return setError('El nombre de usuario no puede superar los 20 caracteres')
            if (!/^[a-zA-Z0-9_]+$/.test(username)) return setError('El nombre solo puede contener letras, números y guiones bajos')
            setStep(2)
        } else if (step === 2) {
            if (!email.includes('@')) return setError('Introduce un correo válido')
            setStep(3)
        }
    }

    const handleSubmit = async event => {
        event.preventDefault()
        setError('')
        if (password.length < 6) return setError('La contraseña debe tener al menos 6 caracteres')
        setLoading(true)
        sessionStorage.setItem('geeksphere.pending-signup-email', email.trim().toLowerCase())
        if (addAccount) sessionStorage.setItem('geeksphere.add-account-pending', '1')
        try {
            const result = await signUp(email, password, username, invitation)
            if (addAccount && result?.session) await rememberCurrentAccount()
            navigate('/confirm-email')
        } catch (err) {
            sessionStorage.removeItem('geeksphere.pending-signup-email')
            if (addAccount) sessionStorage.removeItem('geeksphere.add-account-pending')
            setError(err.message || 'Error al registrarse')
            setLoading(false)
        }
    }

    const handleProvider = async provider => {
        setError('')
        setProviderLoading(provider)
        try {
            await signInWithProvider(provider, { addAccount, invitation })
        } catch (err) {
            setError(err.message || `No se pudo continuar con ${provider}`)
            setProviderLoading('')
        }
    }

    const titles = [
        ['Elige tu nombre de usuario', 'Así te encontrarán. Podrás poner un nombre visible distinto después.'],
        ['¿Cuál es tu correo?', 'Lo usaremos para verificar tu cuenta y para recuperarla si hace falta.'],
        ['Crea una contraseña', 'Usa al menos 6 caracteres. Mejor si mezclas letras y números.'],
    ]
    const [heading, subheading] = showEmailForm ? titles[step - 1] : ['Crea tu cuenta', 'Únete en un momento y empieza a llenar tu biblioteca.']
    const strength = passwordStrength(password)

    return (
        <div className="auth-page auth-register-page">
            <SEO title="Únete a GeekSphere" description="Únete a GeekSphere y empieza a organizar tus gustos en anime y videojuegos." />
            <AuthShell>
                {showEmailForm && (
                    <div className="auth-steps-top">
                        <button type="button" className="auth-round-back" aria-label={step > 1 ? 'Paso anterior' : 'Otras opciones'}
                            onClick={() => { setError(''); if (step > 1) setStep(step - 1); else setShowEmailForm(false) }}>
                            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m15 18-6-6 6-6" /></svg>
                        </button>
                        <div className="auth-steps" aria-label={`Paso ${step} de 3`}>
                            {[1, 2, 3].map(index => <span key={index} className={index <= step ? 'is-on' : ''} />)}
                        </div>
                        <span className="auth-steps-count">{step}/3</span>
                    </div>
                )}
                <header className="auth-heading" key={showEmailForm ? step : 0}>
                    <h2 id="register-title">{heading}</h2>
                    <p>{subheading}</p>
                </header>
                {invitation && <div className="register-invitation">
                    <strong>{invitation.username ? `Te ha invitado @${invitation.username}` : 'Te unes con una invitación'}</strong>
                    <label><input type="checkbox" checked={invitation.autoFollow} onChange={event => {
                        const autoFollow = event.target.checked
                        setInvitationFollow(autoFollow)
                        setInvitation(previous => ({ ...previous, autoFollow }))
                    }} /><span>Seguir a quien me ha invitado al completar mi perfil. Podré dejar de seguirle cuando quiera.</span></label>
                </div>}
                {error && <div className="auth-error" role="alert">{error}</div>}
                {!showEmailForm ? <>
                    <AuthProviderButtons onProvider={handleProvider} loadingProvider={providerLoading} />
                    <div className="auth-divider"><span>o</span></div>
                    <button type="button" className="auth-secondary" onClick={() => { setError(''); setShowEmailForm(true) }}>Registrarme con correo</button>
                </> : <form onSubmit={step === 3 ? handleSubmit : handleNext} className="auth-form register-form" key={step}>
                    {step === 1 && <AuthInput id="register-username" label="Nombre de usuario" placeholder="mikasa_42" value={username}
                        onChange={value => setUsername(value.toLowerCase().replace(/\s/g, '').slice(0, 20))} autoComplete="username" autoFocus maxLength={20} required
                        hint={<><b>@{username || 'tu_nombre'}</b> · 3–20 caracteres, letras, números y _</>} />}
                    {step === 2 && <AuthInput id="register-email" label="Correo electrónico" type="email" placeholder="tu@correo.com" value={email} onChange={setEmail} autoComplete="email" autoFocus required />}
                    {step === 3 && <>
                        <AuthInput id="register-password" label="Contraseña" type="password" placeholder="Mínimo 6 caracteres" value={password} onChange={setPassword} autoComplete="new-password" autoFocus required />
                        <div className={`auth-strength is-${strength}`} aria-live="polite">
                            <span /><span /><span />
                            <small>{password ? ['Muy corta', 'Débil', 'Aceptable', 'Fuerte'][strength] : ' '}</small>
                        </div>
                    </>}
                    <button type="submit" className="auth-submit" disabled={loading}>{loading ? 'Creando tu cuenta…' : step === 3 ? 'Crear cuenta' : 'Continuar'}</button>
                </form>}
                <div className="auth-card-footer"><span>¿Ya tienes cuenta?</span><Link to={`/login${addAccount ? '?addAccount=1' : ''}`}>Inicia sesión</Link></div>
                <p className="auth-legal">Al continuar aceptas los <Link to="/terms">Términos</Link>, la <Link to="/privacy">Política de privacidad</Link> y las <Link to="/community-guidelines">Normas de la comunidad</Link>.</p>
                <AuthBottomLink addAccount={addAccount} />
            </AuthShell>
        </div>
    )
}

/** 0–3: longitud y mezcla de tipos de caracteres. */
function passwordStrength(password) {
    if (password.length < 6) return 0
    let score = 1
    if (password.length >= 10) score += 1
    if (/[0-9]/.test(password) && /[a-zA-Z]/.test(password) && (/[^a-zA-Z0-9]/.test(password) || /[A-Z]/.test(password))) score += 1
    return Math.min(score, 3)
}

import { useEffect, useState } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { useAuth } from '../context/AuthContext'
import SEO from '../components/SEO'
import AuthProviderButtons from '../components/AuthProviderButtons'
import AuthShell, { AuthBottomLink } from '../components/AuthShell'
import AuthInput from '../components/AuthInput'
import './Auth.css'

const PASSWORD_LOGIN_PENDING_KEY = 'geeksphere.password-login-pending'

export default function Login() {
    const [email, setEmail] = useState('')
    const [password, setPassword] = useState('')
    const [error, setError] = useState('')
    const [loading, setLoading] = useState(false)
    const [providerLoading, setProviderLoading] = useState('')
    const { signIn, signInWithProvider, rememberCurrentAccount, supabase } = useAuth()
    const navigate = useNavigate()
    const location = useLocation()
    const addAccount = new URLSearchParams(location.search).get('addAccount') === '1'

    useEffect(() => {
        sessionStorage.removeItem(PASSWORD_LOGIN_PENDING_KEY)
    }, [])

    const handleSubmit = async event => {
        event.preventDefault()
        setError('')
        setLoading(true)
        sessionStorage.setItem(PASSWORD_LOGIN_PENDING_KEY, '1')
        try {
            const { user: signedInUser } = await signIn(email, password)
            const { data: profile, error: profileError } = await supabase
                .from('profiles')
                .select('id')
                .eq('id', signedInUser.id)
                .maybeSingle()

            if (profileError) throw profileError
            if (addAccount) await rememberCurrentAccount()
            navigate(profile ? '/home' : '/onboarding', { replace: true })
            window.setTimeout(() => sessionStorage.removeItem(PASSWORD_LOGIN_PENDING_KEY), 0)
        } catch (err) {
            sessionStorage.removeItem(PASSWORD_LOGIN_PENDING_KEY)
            setError(err.message || 'Error al iniciar sesión')
        } finally {
            setLoading(false)
        }
    }

    const handleProvider = async provider => {
        setError('')
        setProviderLoading(provider)
        try {
            await signInWithProvider(provider, { addAccount })
        } catch (err) {
            setError(err.message || `No se pudo continuar con ${provider}`)
            setProviderLoading('')
        }
    }

    return (
        <div className="auth-page auth-login-page">
            <SEO title="Iniciar sesión" description="Entra en GeekSphere para acceder a tu biblioteca y conectar con otros fans." />
            <AuthShell variant="login">
                <header className="auth-heading">
                    <h2 id="login-title">{addAccount ? 'Añade otra cuenta' : 'Hola de nuevo'}</h2>
                    <p>Entra para seguir donde lo dejaste.</p>
                </header>
                {error && <div className="auth-error" role="alert">{error}</div>}
                <form onSubmit={handleSubmit} className="auth-form" aria-labelledby="login-title">
                    <AuthInput id="login-email" label="Correo electrónico" type="email" placeholder="tu@correo.com" value={email} onChange={setEmail} autoComplete="email" required />
                    <AuthInput id="login-password" label="Contraseña" type="password" placeholder="Tu contraseña" value={password} onChange={setPassword} autoComplete="current-password" required
                        aside={<Link to="/forgot-password" className="auth-field-link">¿La has olvidado?</Link>} />
                    <button type="submit" className="auth-submit" disabled={loading}>{loading ? 'Entrando…' : 'Iniciar sesión'}</button>
                </form>
                <div className="auth-divider"><span>o continúa con</span></div>
                <AuthProviderButtons onProvider={handleProvider} loadingProvider={providerLoading} />
                <div className="auth-card-footer"><span>¿No tienes cuenta?</span><Link to={`/register${addAccount ? '?addAccount=1' : ''}`}>{addAccount ? 'Crear una cuenta nueva' : 'Créala aquí'}</Link></div>
                <AuthBottomLink addAccount={addAccount} />
            </AuthShell>
        </div>
    )
}

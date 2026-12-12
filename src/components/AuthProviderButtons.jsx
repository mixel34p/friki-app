import { FaDiscord, FaTwitch, FaXTwitter } from 'react-icons/fa6'
import { FcGoogle } from 'react-icons/fc'

const OTHERS = [
    { id: 'discord', label: 'Discord', icon: <FaDiscord aria-hidden="true" /> },
    { id: 'twitch', label: 'Twitch', icon: <FaTwitch aria-hidden="true" /> },
    { id: 'x', label: 'X', icon: <FaXTwitter aria-hidden="true" /> },
]

/** Google como botón grande blanco y el resto de redes como botones redondos en fila. */
export default function AuthProviderButtons({ onProvider, loadingProvider = '' }) {
    const busy = Boolean(loadingProvider)
    return <div className="auth-providers" aria-label="Acceso con redes sociales">
        <button type="button" className="auth-google" onClick={() => onProvider('google')} disabled={busy}>
            <FcGoogle aria-hidden="true" />
            <span>{loadingProvider === 'google' ? 'Conectando con Google…' : 'Continuar con Google'}</span>
        </button>
        <div className="auth-provider-row">
            {OTHERS.map(provider => <button key={provider.id} type="button" className={`auth-provider-circle ${provider.id}${loadingProvider === provider.id ? ' is-loading' : ''}`}
                onClick={() => onProvider(provider.id)} disabled={busy} aria-label={`Continuar con ${provider.label}`} title={`Continuar con ${provider.label}`}>
                {provider.icon}
            </button>)}
        </div>
    </div>
}

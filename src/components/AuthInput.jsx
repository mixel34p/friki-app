// Campo de las páginas de acceso: relleno, con la etiqueta dentro y, en contraseñas, el ojo para verla.
import { useState } from 'react'

export default function AuthInput({ id, label, type = 'text', value, onChange, aside = null, hint = null, ...props }) {
    const [visible, setVisible] = useState(false)
    const isPassword = type === 'password'
    return (
        <div className="auth-field">
            <label className="auth-field-box" htmlFor={id}>
                <span className="auth-field-label">{label}</span>
                <input id={id} type={isPassword && visible ? 'text' : type} className="auth-field-input" value={value}
                    onChange={event => onChange(event.target.value)} {...props} />
                {isPassword && (
                    <button type="button" className="auth-field-eye" onClick={() => setVisible(current => !current)} aria-label={visible ? 'Ocultar contraseña' : 'Mostrar contraseña'}>
                        {visible
                            ? <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 3l18 18M10.6 10.6a3 3 0 0 0 4.2 4.2M9.9 5.2A10.4 10.4 0 0 1 12 5c6.4 0 10 7 10 7a17.6 17.6 0 0 1-3.1 3.9M6.6 6.6C3.9 8.4 2 12 2 12s3.6 7 10 7a9.7 9.7 0 0 0 5.4-1.6" /></svg>
                            : <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z" /><circle cx="12" cy="12" r="3" /></svg>}
                    </button>
                )}
            </label>
            {(hint || aside) && <div className="auth-field-meta">{hint ? <span className="auth-field-hint">{hint}</span> : <span />}{aside}</div>}
        </div>
    )
}

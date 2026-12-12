import { createContext, useContext, useState, useEffect, useCallback, useRef } from 'react'
import { supabase } from '../lib/supabase'
import { invitationFromSearch, readInvitation, rememberInvitation, setInvitationFollow } from '../lib/invitations'

const AuthContext = createContext({})
const ACCOUNTS_KEY = 'geeksphere.saved-accounts'

function readSavedAccounts() {
    try { return JSON.parse(localStorage.getItem(ACCOUNTS_KEY) || '[]') } catch { return [] }
}

export const useAuth = () => useContext(AuthContext)

export function AuthProvider({ children }) {
    const [user, setUser] = useState(null)
    const [profile, setProfile] = useState(null)
    const [loading, setLoading] = useState(true)
    const [accounts, setAccounts] = useState(readSavedAccounts)
    const signOutGuard = useRef(null)

    /** Se ejecuta antes de cerrar sesión (los mensajes privados borran aquí sus claves). Si devuelve false, se cancela. */
    const registerSignOutGuard = useCallback(guard => {
        signOutGuard.current = guard
        return () => { if (signOutGuard.current === guard) signOutGuard.current = null }
    }, [])

    const saveAccount = useCallback((session, accountProfile) => {
        if (!session?.user) return
        const entry = {
            id: session.user.id,
            email: session.user.email || '',
            session,
            profile: accountProfile || null,
        }
        // Siempre sobre lo guardado (no sobre el estado de React, que puede ir atrasado y borrar cuentas).
        const next = [entry, ...readSavedAccounts().filter(account => account.id !== entry.id)]
        localStorage.setItem(ACCOUNTS_KEY, JSON.stringify(next))
        setAccounts(next)
    }, [])

    const forgetSavedAccount = useCallback(accountId => {
        if (!accountId) return
        const next = readSavedAccounts().filter(account => account.id !== accountId)
        localStorage.setItem(ACCOUNTS_KEY, JSON.stringify(next))
        setAccounts(next)
    }, [])

    const rememberCurrentAccount = useCallback(async () => {
        const { data } = await supabase.auth.getSession()
        if (!data.session) return
        const { data: accountProfile, error } = await supabase.from('profiles').select('*').eq('id', data.session.user.id).maybeSingle()
        if (error) {
            console.warn('No se pudo comprobar si la cuenta terminó el onboarding:', error)
            return
        }
        if (accountProfile) saveAccount(data.session, accountProfile)
        else forgetSavedAccount(data.session.user.id)
    }, [saveAccount, forgetSavedAccount])

    const switchAccount = useCallback(async accountId => {
        const chosen = readSavedAccounts().find(account => account.id === accountId)
        if (!chosen?.session) throw new Error('No se encontró una sesión guardada para esa cuenta')
        await rememberCurrentAccount()
        const { error } = await supabase.auth.setSession({
            access_token: chosen.session.access_token,
            refresh_token: chosen.session.refresh_token,
        })
        if (error) throw error
        return chosen.profile || null
    }, [rememberCurrentAccount])

    const removeAccount = useCallback(async accountId => {
        const { data } = await supabase.auth.getSession()
        if (data.session?.user?.id === accountId) await supabase.auth.signOut({ scope: 'local' })
        forgetSavedAccount(accountId)
    }, [forgetSavedAccount])

    useEffect(() => {
        const syncAccounts = event => {
            if (event.key === ACCOUNTS_KEY) setAccounts(readSavedAccounts())
        }
        window.addEventListener('storage', syncAccounts)
        return () => window.removeEventListener('storage', syncAccounts)
    }, [])

    useEffect(() => {
        // ONLY use onAuthStateChange - it handles INITIAL_SESSION automatically
        const { data: { subscription } } = supabase.auth.onAuthStateChange(
            async (event, session) => {
                console.log('🔔 Auth event:', event, session?.user?.id || 'no user')

                if (event === 'INITIAL_SESSION') {
                    // This is the first event - session from storage
                    if (session?.user) {
                        console.log('📦 Restored session for:', session.user.id)
                        setUser(session.user)
                        if (sessionStorage.getItem('geeksphere.add-account-pending') === '1') {
                            sessionStorage.removeItem('geeksphere.add-account-pending')
                            setTimeout(async () => {
                                const { data } = await supabase.from('profiles').select('*').eq('id', session.user.id).maybeSingle()
                                saveAccount(session, data)
                            }, 0)
                        }
                        // Use setTimeout to avoid Supabase deadlock
                        setTimeout(() => loadProfile(session.user.id), 0)
                    } else {
                        console.log('👻 No stored session')
                        setLoading(false)
                    }
                } else if (event === 'SIGNED_IN') {
                    console.log('✅ Signed in:', session.user.id)
                    setUser(session.user)
                    if (sessionStorage.getItem('geeksphere.add-account-pending') === '1') {
                        sessionStorage.removeItem('geeksphere.add-account-pending')
                        setTimeout(async () => {
                            const { data } = await supabase.from('profiles').select('*').eq('id', session.user.id).maybeSingle()
                            saveAccount(session, data)
                        }, 0)
                    }
                    setTimeout(() => loadProfile(session.user.id), 0)
                } else if (event === 'SIGNED_OUT') {
                    console.log('🚪 Signed out')
                    setUser(null)
                    setProfile(null)
                    setLoading(false)
                } else if (event === 'TOKEN_REFRESHED') {
                    console.log('🔄 Token refreshed')
                    // Just update user, don't reload profile
                    if (session?.user) {
                        setUser(session.user)
                        // Actualiza el token de esa cuenta sin cambiar el orden ni tocar las demás.
                        const saved = readSavedAccounts()
                        if (saved.some(account => account.id === session.user.id)) {
                            const next = saved.map(account => (account.id === session.user.id ? { ...account, session } : account))
                            localStorage.setItem(ACCOUNTS_KEY, JSON.stringify(next))
                            setAccounts(next)
                        }
                    }
                }
            }
        )

        return () => subscription.unsubscribe()
    }, [saveAccount])

    const loadProfile = async (userId) => {
        if (!userId) return null

        try {
            const { data, error } = await supabase
                .from('profiles')
                .select('*')
                .eq('id', userId)
                .maybeSingle()

            if (error) {
                console.error('❌ Profile error:', error)
                return null
            }

            if (data) {
                console.log('📋 Profile loaded:', data.username)
                setProfile(data)
            } else {
                console.log('👻 No profile found, user needs onboarding')
                setProfile(null)
            }
            return data
        } catch (err) {
            console.error('💥 loadProfile error:', err)
            return null
        } finally {
            setLoading(false)
        }
    }

    const signUp = async (email, password, username, invitation = readInvitation() || invitationFromSearch(window.location.search)) => {
        const normalizedEmail = email.trim()

        // Check if username is already taken
        const { data: existingUser } = await supabase
            .from('profiles')
            .select('username')
            .ilike('username', username)
            .maybeSingle()
            
        if (existingUser) {
            throw new Error('Ese nombre de usuario ya está cogido. ¡Prueba con otro!')
        }

        const { data, error } = await supabase.auth.signUp({
            email: normalizedEmail,
            password,
            options: {
                data: { username, ...(invitation ? { invitation_code: invitation.code, invitation_auto_follow: invitation.autoFollow !== false } : {}) },
                // Attribution is persisted by the signup trigger, including cross-browser confirmation.
                emailRedirectTo: `${window.location.origin}/confirm-email`
            }
        })

        if (error) {
            if (/already registered|already exists/i.test(error.message)) {
                throw new Error('Este correo ya está registrado. Inicia sesión o recupera tu contraseña.')
            }
            throw error
        }

        // Supabase hides whether an email exists when email confirmations are enabled.
        // In that case it returns a user with no identities instead of an error.
        if (data.user && Array.isArray(data.user.identities) && data.user.identities.length === 0) {
            throw new Error('Este correo ya está registrado. Inicia sesión o recupera tu contraseña.')
        }

        return data
    }

    const signIn = async (email, password) => {
        const { data, error } = await supabase.auth.signInWithPassword({
            email,
            password
        })

        if (error) throw error
        return data
    }

    const signInWithProvider = async (provider, { addAccount = false, invitation = readInvitation() || invitationFromSearch(window.location.search) } = {}) => {
        if (addAccount) sessionStorage.setItem('geeksphere.add-account-pending', '1')
        if (invitation) {
            rememberInvitation(invitation)
            setInvitationFollow(invitation.autoFollow)
            if (!readInvitation()) throw new Error('Tu navegador no permite guardar la invitación. Usa el registro con correo para conservararla o permite el almacenamiento del sitio.')
        }
        const { data, error } = await supabase.auth.signInWithOAuth({
            provider,
            options: {
                // Preserve the existing allowlisted callback URL; OAuth returns to this browser.
                redirectTo: `${window.location.origin}/onboarding`,
                scopes: provider === 'google' ? 'openid email profile' : undefined
            }
        })
        if (error) {
            throw error
        }
        return data
    }

    const resetPassword = async (email) => {
        const { error } = await supabase.auth.resetPasswordForEmail(email, {
            redirectTo: window.location.origin + '/update-password',
        })
        if (error) throw error
    }

    /**
     * Cierra sesión SOLO de la cuenta actual y en este navegador:
     * - scope 'local' para no echar a esa cuenta de sus otros dispositivos;
     * - la cuenta sale de la lista de cuentas guardadas;
     * - si hay otra cuenta guardada se entra en ella. Devuelve su perfil, o null si no quedaba ninguna.
     * - devuelve false si la persona lo cancela.
     */
    const signOut = async () => {
        if (signOutGuard.current && await signOutGuard.current().catch(() => true) === false) return false
        const { data } = await supabase.auth.getSession()
        const currentUserId = data.session?.user?.id
        const others = readSavedAccounts().filter(account => account.id !== currentUserId && account.session?.refresh_token)
        if (currentUserId) forgetSavedAccount(currentUserId)
        await supabase.auth.signOut({ scope: 'local' })
        for (const account of others) {
            const { error } = await supabase.auth.setSession({
                access_token: account.session.access_token,
                refresh_token: account.session.refresh_token,
            })
            if (!error) return account.profile || null
            // Esa sesión guardada no sirve ahora mismo: se prueba la siguiente, pero la cuenta NO se borra
            // de la lista (solo se cierra la cuenta que pidió cerrar sesión).
            console.warn('No se pudo entrar en la cuenta guardada', account.id, error)
        }
        return null
    }

    const updateProfile = async (updates) => {
        if (!user) throw new Error('No user')

        const { data, error } = await supabase
            .from('profiles')
            .update(updates)
            .eq('id', user.id)
            .select()
            .single()

        if (error) throw error
        setProfile(data)
        return data
    }

    return (
        <AuthContext.Provider value={{
            supabase,
            user,
            profile,
            loading,
            signUp,
            signIn,
            signInWithProvider,
            signOut,
            registerSignOutGuard,
            resetPassword,
            updateProfile,
            refreshProfile: () => loadProfile(user?.id),
            accounts,
            rememberCurrentAccount,
            switchAccount,
            removeAccount,
            saveAccount
        }}>
            {children}
        </AuthContext.Provider>
    )
}

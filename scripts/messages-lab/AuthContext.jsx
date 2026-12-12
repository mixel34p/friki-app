// Sustituto de src/context/AuthContext.jsx para el laboratorio: siempre hay sesión.
import { createContext, useContext, useEffect, useMemo, useRef, useState } from 'react'
import { labUser, supabase } from './supabase.js'

const Context = createContext({})
export const useAuth = () => useContext(Context)

export function AuthProvider({ children }) {
  const [profile, setProfile] = useState(null)
  const guard = useRef(null)
  useEffect(() => { supabase.from('profiles').select('*').eq('id', labUser).single().then(({ data }) => setProfile(data)) }, [])
  const value = useMemo(() => ({
    user: { id: labUser }, profile, loading: !profile, accounts: [], supabase,
    registerSignOutGuard: next => { guard.current = next; return () => { if (guard.current === next) guard.current = null } },
    signOut: async () => { if (await guard.current?.() === false) return false; location.reload(); return new Promise(() => {}) },
  }), [profile])
  return <Context.Provider value={value}>{children}</Context.Provider>
}

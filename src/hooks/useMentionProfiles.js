// Perfiles de las @menciones de unos textos (comentarios), para pintarlas como enlaces con MentionText.
// Una consulta por lote de nombres nuevos; lo ya resuelto se recuerda mientras la página está abierta.
import { useEffect, useMemo, useState } from 'react'
import { findMentions } from '../lib/mentions'
import { supabase } from '../lib/supabase'

const cache = new Map()

export default function useMentionProfiles(texts) {
  const names = useMemo(() => [...new Set(texts.flatMap(text => findMentions(text).map(match => match.username.toLowerCase())))].sort(), [texts])
  const key = names.join(',')
  const [, setVersion] = useState(0)
  useEffect(() => {
    const missing = names.filter(name => !cache.has(name))
    if (!missing.length) return undefined
    let active = true
    supabase.from('profiles').select('id, username').or(missing.map(name => `username.ilike.${name}`).join(','))
      .then(({ data }) => {
        const found = new Map((data || []).map(profile => [profile.username.toLowerCase(), profile]))
        for (const name of missing) cache.set(name, found.get(name) || null)
        if (active) setVersion(value => value + 1)
      })
    return () => { active = false }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key])
  return names.map(name => ({ username: name, profile: cache.get(name) || null }))
}

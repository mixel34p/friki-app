import { useEffect, useState } from 'react'
import { useMessages } from '../../context/messagesStore'
import { getShareContacts } from '../../lib/chatShareService'
import { supabase } from '../../lib/supabase'
import { Avatar, Dialog, Icon, Loader } from './parts'
import { personName } from './helpers'

const plain = text => String(text || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()

export default function NewChatDialog({ onClose, onPick }) {
  const { userId } = useMessages()
  const [query, setQuery] = useState('')
  const [contacts, setContacts] = useState(null)
  const [found, setFound] = useState({ term: '', people: [] })
  // Solo letras, números, espacios y guiones bajos: lo demás tiene significado en el filtro de la consulta.
  const term = query.replace(/[^\p{L}\p{N}_ ]/gu, '').trim()

  useEffect(() => {
    let active = true
    getShareContacts(userId).then(list => { if (active) setContacts(list) }).catch(() => { if (active) setContacts([]) })
    return () => { active = false }
  }, [userId])

  useEffect(() => {
    if (term.length < 2) return undefined
    let active = true
    const timer = setTimeout(async () => {
      const { data } = await supabase.from('profiles').select('id, username, display_name, avatar_url, theme_color')
        .or(`username.ilike.%${term}%,display_name.ilike.%${term}%`).neq('id', userId).limit(20)
      if (active) setFound({ term, people: data || [] })
    }, 300)
    return () => { active = false; clearTimeout(timer) }
  }, [term, userId])

  const mine = (contacts || []).filter(person => !term || plain(`${person.display_name} ${person.username}`).includes(plain(term)))
  const others = term.length >= 2 && found.term === term ? found.people.filter(person => !mine.some(item => item.id === person.id)) : []
  const searching = term.length >= 2 && found.term !== term
  const row = person => <button key={person.id} type="button" className="dm-person" onClick={() => onPick(person)}>
    <Avatar person={person} size={44} /><span><strong>{personName(person)}</strong><small>@{person.username}</small></span>
  </button>

  return <Dialog title="Nuevo mensaje" onClose={onClose} className="dm-new-chat">
    <label className="dm-search"><Icon name="search" size={17} /><input type="search" value={query} onChange={event => setQuery(event.target.value)} placeholder="Busca a una persona" aria-label="Buscar personas" autoFocus /></label>
    <div className="dm-people">
      {contacts === null ? <Loader /> : <>
        {mine.map(row)}
        {others.length > 0 && <h3>Más personas</h3>}
        {others.map(row)}
        {searching && <Loader label="Buscando" />}
        {!mine.length && !others.length && !searching && <div className="dm-empty"><p>{term ? 'No hemos encontrado a nadie con ese nombre.' : 'Aún no sigues a nadie. Busca a alguien por su nombre.'}</p></div>}
      </>}
    </div>
  </Dialog>
}

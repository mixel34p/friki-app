// Sustituto de @supabase/supabase-js para el laboratorio.
const PEOPLE = { ana: '11111111-1111-4111-8111-111111111111', luis: '22222222-2222-4222-8222-222222222222', eva: '33333333-3333-4333-8333-333333333333' }
const requested = new URLSearchParams(location.search).get('as')
if (requested) sessionStorage.setItem('lab-user', requested)
export const labUser = PEOPLE[sessionStorage.getItem('lab-user')] || PEOPLE.ana

const post = (path, body) => fetch(`/lab/${path}?user=${labUser}`, { method: 'POST', body: JSON.stringify(body || {}) }).then(response => response.json())

function query(table) {
  const filters = []
  let single = false
  const builder = new Proxy({}, {
    get(_, name) {
      if (name === 'then') {
        const run = post(`table/${table}`).then(({ data }) => {
          const rows = data.filter(row => filters.every(filter => filter(row)))
          return { data: single ? rows[0] ?? null : rows, count: rows.length, error: null }
        })
        return run.then.bind(run)
      }
      return (column, value) => {
        if (name === 'eq') filters.push(row => row[column] === value)
        if (name === 'neq') filters.push(row => row[column] !== value)
        if (name === 'in') filters.push(row => value.includes(row[column]))
        if (name === 'or') { const term = /%([^%]+)%/.exec(column)?.[1].toLowerCase(); filters.push(row => `${row.username} ${row.display_name}`.toLowerCase().includes(term)) }
        if (name === 'single' || name === 'maybeSingle') single = true
        return builder
      }
    },
  })
  return builder
}

export const supabase = {
  rpc: (name, params) => post(`rpc/${name}`, params),
  from: query,
  realtime: { setAuth: async () => {} },
  channel(topic) {
    const handlers = []
    let source
    const channel = {
      on(type, filter, handler) { if (type === 'broadcast') handlers.push([filter.event, handler]); return channel },
      subscribe(callback) {
        if (!topic.startsWith('dm:')) return channel
        source = new EventSource(topic.startsWith('dm:user:') ? `/lab/events?user=${topic.slice(8)}` : `/lab/events?user=${labUser}&topic=${topic}`)
        source.onopen = () => callback?.('SUBSCRIBED')
        source.onmessage = ({ data }) => { const message = JSON.parse(data); handlers.forEach(([event, handler]) => { if (event === message.event) handler({ payload: message.payload }) }) }
        return channel
      },
      send: ({ event, payload }) => fetch(`/lab/typing?user=${labUser}&topic=${topic}`, { method: 'POST', body: JSON.stringify({ event, payload }) }),
      close: () => source?.close(),
    }
    return channel
  },
  removeChannel: channel => channel.close(),
  auth: { getSession: async () => ({ data: { session: { user: { id: labUser } } } }), getUser: async () => ({ data: { user: { id: labUser } } }) },
}

export const createClient = () => supabase

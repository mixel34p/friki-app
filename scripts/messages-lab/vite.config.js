// Laboratorio de mensajes: la interfaz REAL de mensajes con el SQL real en un Postgres local (pglite),
// sin tocar Supabase ni necesitar cuentas. Solo para desarrollo.
//   npx vite --config scripts/messages-lab/vite.config.js
//   http://localhost:5210/messages?as=ana   ·   ?as=luis   ·   ?as=eva
// Abrirlo en 127.0.0.1 en lugar de localhost equivale a usar otro dispositivo (otro almacén de claves).
import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { PGlite } from '@electric-sql/pglite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

const here = path => fileURLToPath(new URL(path, import.meta.url))
const PEOPLE = [
  ['11111111-1111-4111-8111-111111111111', 'ana', 'Ana', '#14b8a6'],
  ['22222222-2222-4222-8222-222222222222', 'luis', 'Luis Robles', '#b3263f'],
  ['33333333-3333-4333-8333-333333333333', 'eva', 'Eva', '#facc15'],
]

function messagesLab() {
  let db, queue = Promise.resolve(), last = 0
  const streams = new Set(), images = new Map()
  const exclusive = task => { const job = queue.then(task); queue = job.catch(() => {}); return job }
  return {
    name: 'messages-lab', enforce: 'pre',
    resolveId(source, importer) {
      if (!importer || importer.includes('messages-lab')) return null
      if (source === '@supabase/supabase-js') return here('./supabase.js')
      if (/\/AuthContext(\.jsx)?$/.test(source)) return here('./AuthContext.jsx')
      return null
    },
    async configureServer(server) {
      db = new PGlite()
      await db.exec(await readFile(here('../fixtures/messages-schema.sql'), 'utf8'))
      for (const name of ['direct_messages', 'direct_messages_push_reports', 'direct_messages_retention']) await db.exec(await readFile(here(`../../supabase/${name}.sql`), 'utf8'))
      for (const person of PEOPLE) {
        await db.query('insert into auth.users values ($1)', [person[0]])
        await db.query('insert into public.profiles (id, username, display_name, theme_color) values ($1, $2, $3, $4)', person)
      }
      await db.query('insert into public.follows values ($1, $2), ($2, $1), ($3, $1)', PEOPLE.map(person => person[0]))

      server.middlewares.use('/lab', async (request, response) => {
        const url = new URL(request.url, 'http://lab'), user = url.searchParams.get('user')
        if (url.pathname === '/events') {
          response.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache' }).write(':\n\n')
          const stream = { user, response, topic: url.searchParams.get('topic') }
          streams.add(stream)
          request.on('close', () => streams.delete(stream))
          return
        }
        // ImgBB de mentira: la prueba de navegador y el emulador redirigen aquí sus peticiones.
        if (url.pathname.startsWith('/ibb')) {
          response.setHeader('Access-Control-Allow-Origin', '*')
          if (request.method === 'POST') {
            const chunks = []
            for await (const chunk of request) chunks.push(chunk)
            const form = await new Response(Buffer.concat(chunks), { headers: { 'Content-Type': request.headers['content-type'] } }).formData()
            const id = `f${images.size + 1}`
            images.set(id, Buffer.from(form.get('image'), 'base64'))
            response.setHeader('Content-Type', 'application/json')
            response.end(JSON.stringify({ success: true, data: { url: `https://i.ibb.co/${id}/i.png` } }))
          } else {
            const image = images.get(url.pathname.split('/')[2])
            response.statusCode = image ? 200 : 404
            response.setHeader('Content-Type', 'image/png')
            response.end(image)
          }
          return
        }
        if (url.pathname === '/typing') {
          let body = ''
          for await (const chunk of request) body += chunk
          const topic = url.searchParams.get('topic')
          for (const stream of streams) if (stream.topic === topic && stream.user !== user) stream.response.write(`data: ${body}\n\n`)
          response.end('ok')
          return
        }
        let text = ''
        for await (const chunk of request) text += chunk
        const [, kind, name] = url.pathname.split('/')
        const result = await exclusive(async () => {
          if (!/^\w+$/.test(name) || !/^[\w-]+$/.test(user)) return { data: null, error: { message: 'petición no válida' } }
          if (kind === 'table') return { data: ['profiles', 'follows'].includes(name) ? (await db.query(`select * from public.${name}`)).rows : [], error: null }
          const params = JSON.parse(text || '{}'), names = Object.keys(params)
          const values = names.map(key => (params[key] && typeof params[key] === 'object' && !Array.isArray(params[key]) ? JSON.stringify(params[key]) : params[key]))
          await db.exec(`select set_config('request.jwt.claim.sub', '${user}', false); set role authenticated`)
          try {
            const { rows } = await db.query(`select public.${name}(${names.map((key, i) => `${key} => $${i + 1}`).join(', ')}) as data`, values)
            return { data: rows[0]?.data ?? null, error: null }
          } catch (error) { return { data: null, error: { message: error.message } } } finally { await db.exec('reset role') }
        })
        response.setHeader('Content-Type', 'application/json')
        response.end(JSON.stringify(result))
        const { rows } = await exclusive(() => db.query('select * from realtime.messages where id > $1 order by id', [last]))
        for (const row of rows) {
          last = Math.max(last, Number(row.id))
          for (const stream of streams) if (!stream.topic && row.topic === `dm:user:${stream.user}`) stream.response.write(`data: ${JSON.stringify({ event: row.event, payload: row.payload })}\n\n`)
        }
      })
    },
  }
}

export default defineConfig({
  root: here('../..'), plugins: [messagesLab(), react()], cacheDir: 'node_modules/.vite-messages-lab', optimizeDeps: { exclude: ['@supabase/supabase-js'] },
  server: { port: 5210, strictPort: true, host: '127.0.0.1' },
})

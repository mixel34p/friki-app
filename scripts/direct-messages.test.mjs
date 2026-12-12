// El SQL real (en un Postgres local) + el servicio real + el cifrado real, con varias cuentas.
import assert from 'node:assert/strict'
import { randomBytes as nodeRandom, randomUUID } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { after, test } from 'node:test'
import { crc32, inflateSync } from 'node:zlib'
import { PGlite } from '@electric-sql/pglite'
import { normalizeCard } from '../src/lib/chatCards.js'
import { buildTimeline } from '../src/lib/chatPresentation.js'
import { isHostedImage, packPng, unpackPng } from '../src/lib/encryptedImageHost.js'
import { cleanBody, createDirectMessagesService } from '../src/lib/directMessagesService.js'


const db = new PGlite()
after(() => db.close())
// Lo mínimo de Supabase que usa el SQL.
await db.exec(await readFile(new URL('./fixtures/messages-schema.sql', import.meta.url), 'utf8'))
const sql = await readFile(new URL('../supabase/direct_messages.sql', import.meta.url), 'utf8')
const extra = await readFile(new URL('../supabase/direct_messages_push_reports.sql', import.meta.url), 'utf8')
const retention = await readFile(new URL('../supabase/direct_messages_retention.sql', import.meta.url), 'utf8')
for (const script of [sql, sql, extra, extra, retention, retention]) await db.exec(script) // Se pueden repetir.

let turn = Promise.resolve()
/** Ejecuta como un usuario concreto, con sus permisos reales. Una petición cada vez, como una transacción. */
function as(user, run, role = 'authenticated') {
  const job = turn.then(async () => {
    await db.exec(`select set_config('request.jwt.claim.sub', '${user || ''}', false); set role ${role}`)
    try { return await run() } finally { await db.exec('reset role') }
  })
  turn = job.catch(() => {})
  return job
}
const admin = (text, params) => { const job = turn.then(() => db.query(text, params)); turn = job.catch(() => {}); return job }

// ImgBB de mentira: guarda el PNG tal cual, como el de verdad.
const hosted = new Map()
const upload = async bytes => { const url = `https://i.ibb.co/${randomUUID().slice(0, 8)}/i.png`; hosted.set(url, packPng(bytes)); return url }
const download = async url => { if (!hosted.has(url)) throw new Error('404'); return unpackPng(hosted.get(url)) }

function clientFor(user) {
  return {
    calls: [],
    async rpc(name, params = {}) {
      this.calls.push(name)
      const names = Object.keys(params)
      const values = names.map(key => (params[key] && typeof params[key] === 'object' && !Array.isArray(params[key]) ? JSON.stringify(params[key]) : params[key]))
      try {
        const { rows } = await as(user, () => db.query(`select public.${name}(${names.map((key, i) => `${key} => $${i + 1}`).join(', ')}) as data`, values))
        return { data: rows[0]?.data ?? null, error: null }
      } catch (error) { return { data: null, error: { message: error.message } } }
    },
  }
}

const memoryStore = () => {
  const records = new Map(), pins = new Map()
  const copy = value => (value ? structuredClone(value) : null)
  return {
    load: async id => copy(records.get(id)), save: async (id, value) => { records.set(id, copy(value)) }, remove: async id => { records.delete(id) },
    loadPins: async id => copy(pins.get(id)), savePins: async (id, value) => { pins.set(id, copy(value)) },
  }
}

async function createUser(name) {
  const id = randomUUID()
  await admin('insert into auth.users values ($1)', [id])
  await admin('insert into public.profiles (id, username, display_name) values ($1, $2, $2)', [id, name])
  return id
}
function newDevice(userId, name = 'Navegador') {
  const client = clientFor(userId), keyStore = memoryStore()
  const create = () => createDirectMessagesService({ client, keyStore, userId, device: { name, platform: 'web' }, upload, download })
  return Object.assign(create(), { userId, client, keyStore, restart: create })
}
async function ready(name) {
  const device = newDevice(await createUser(name))
  assert.equal((await device.start()).status, 'ready')
  return device
}
async function befriend(a, b) {
  await admin('insert into public.follows values ($1, $2), ($2, $1) on conflict do nothing', [a.userId, b.userId])
}
async function friends() {
  const [ana, luis] = [await ready('ana'), await ready('luis')]
  await befriend(ana, luis)
  const chat = await ana.openChatWith(luis.userId)
  const say = (from, text, extra) => from.sendMessage({ conversationId: chat.id, peerId: (from.userId === ana.userId ? luis : ana).userId, body: { type: 'text', text, ...extra } })
  return { ana, luis, chat, say }
}
const fails = expected => error => { assert.equal(error.code, expected, error.message); return true }
const texts = async (device, chatId) => (await device.loadMessages(chatId)).messages.map(message => message.body?.text ?? message.error)
const raw = (device, name, params) => device.client.rpc(name, params).then(({ data, error }) => { if (error) throw Object.assign(new Error(error.message), { code: /dm:(\w+)/.exec(error.message)?.[1] }); return data })

test('amigos: enviar, leer, responder, editar, reaccionar y borrar', async () => {
  const { ana, luis, chat, say } = await friends()
  assert.equal(chat.state, 'active'); assert.equal(chat.awaiting, false)
  const hello = await say(ana, 'Hola')
  const reply = await say(luis, '¿Qué tal?', { replyTo: hello.id })
  assert.deepEqual(await texts(ana, chat.id), ['¿Qué tal?', 'Hola'])
  assert.equal((await ana.loadMessages(chat.id)).messages[0].body.replyTo, hello.id)
  assert.equal((await luis.openChatWith(ana.userId)).id, chat.id, 'un solo chat por pareja')

  await luis.reactToMessage((await luis.loadMessages(chat.id)).messages[1], '🔥')
  const edited = await ana.editMessage({ message: hello, peerId: luis.userId, body: { type: 'text', text: 'Hola Luis' } })
  assert.ok(edited.editedAt)
  const seen = (await luis.loadMessages(chat.id)).messages[1]
  assert.equal(seen.body.text, 'Hola Luis')
  assert.deepEqual(seen.reactions, [{ userId: luis.userId, emoji: '🔥' }], 'la reacción sobrevive a la edición')
  assert.deepEqual((await luis.reactToMessage(seen, null)).reactions, [])

  await assert.rejects(luis.deleteMessage(hello.id), fails('not_found'))
  assert.equal((await ana.deleteMessage(hello.id)).deleted, true)
  const { rows } = await admin('select ciphertext, nonce, key_wraps from messages where id = $1', [hello.id])
  assert.deepEqual(rows[0], { ciphertext: null, nonce: null, key_wraps: null })
  assert.equal((await luis.loadMessagesById(chat.id, [hello.id]))[0].deleted, true)
  assert.equal(reply.mine, true)
})

test('en la base de datos no hay nada legible', async () => {
  const { ana, luis, chat, say } = await friends()
  const message = await say(ana, 'SECRETO-XYZ')
  await luis.reactToMessage((await luis.loadMessages(chat.id)).messages[0], '🤫')
  await ana.createRecovery()
  const tables = ['messages', 'message_reactions', 'user_devices', 'user_identities', 'key_backups', 'conversations', 'conversation_members']
  let dump = ''
  for (const table of [...tables.map(name => `public.${name}`), 'realtime.messages']) dump += JSON.stringify((await admin(`select * from ${table}`)).rows)
  for (const device of [ana, luis]) {
    const record = await device.keyStore.load(device.userId)
    for (const secret of [record.deviceSecret, record.identitySecret, record.historySecret]) assert.equal(dump.includes(secret), false)
  }
  assert.equal(dump.includes('SECRETO'), false)
  assert.equal(dump.includes('🤫'), false)
  assert.ok(dump.includes(message.id))
})

test('nadie lee ni escribe las tablas directamente, ni entra en chats ajenos', async () => {
  const { ana, luis, chat, say } = await friends()
  const eva = await ready('eva')
  const message = await say(ana, 'Privado')
  for (const table of ['messages', 'conversations', 'conversation_members', 'message_reactions', 'user_devices', 'user_identities', 'key_backups', 'dm_settings']) {
    for (const [user, role] of [[ana.userId, 'authenticated'], [eva.userId, 'authenticated'], [null, 'anon']]) {
      await assert.rejects(as(user, () => db.query(`select * from public.${table}`), role), /permission denied/, table)
    }
  }
  await assert.rejects(as(eva.userId, () => db.query('select * from private.dm_message_json(null)')), /permission denied/)
  await assert.rejects(as(null, () => db.query('select public.dm_list()'), 'anon'), /permission denied/)
  for (const run of [() => eva.loadMessages(chat.id), () => eva.syncMessages(chat.id, '2000-01-01'), () => eva.loadMessagesById(chat.id, [message.id]), () => eva.setPrefs(chat.id, {})]) {
    await assert.rejects(run(), fails('not_found'))
  }
  assert.equal(await eva.getChat(chat.id), null)
  assert.deepEqual(await raw(eva, 'dm_directory', { p_users: [ana.userId] }), [], 'las claves solo se ven si hay chat')

  // Con un sobre válido copiado, pero desde otra cuenta o con un dispositivo ajeno.
  const { rows: [row] } = await admin('select * from messages where id = $1', [message.id])
  const envelope = { p_version: 1, p_nonce: row.nonce, p_ciphertext: row.ciphertext, p_key_wraps: row.key_wraps }
  await assert.rejects(raw(eva, 'dm_send', { p_id: randomUUID(), p_conversation: chat.id, p_device: row.sender_device_id, ...envelope }), fails('not_found'))
  await assert.rejects(raw(luis, 'dm_send', { p_id: randomUUID(), p_conversation: chat.id, p_device: row.sender_device_id, ...envelope }), fails('device_not_approved'))
  await assert.rejects(raw(luis, 'dm_edit', { p_id: message.id, p_device: row.sender_device_id, p_revision: 2, ...envelope }), fails('not_found'))
  await assert.rejects(raw(luis, 'dm_send', { p_id: message.id, p_conversation: chat.id, p_device: row.sender_device_id, ...envelope }), fails('invalid_message'))
  await assert.rejects(eva.reactToMessage(message, '👀'), fails('not_found'))
  await assert.rejects(raw(eva, 'dm_react', { p_message: message.id, p_nonce: 'a'.repeat(32), p_ciphertext: 'x' }), fails('not_found'))
})

test('el servidor no puede falsificar: cambiar el autor, mover o repetir una versión antigua', async () => {
  const { ana, luis, chat, say } = await friends()
  const message = await say(ana, 'Original')
  const { rows: [before] } = await admin('select * from messages where id = $1', [message.id])
  await ana.editMessage({ message, peerId: luis.userId, body: { type: 'text', text: 'Editado' } })
  assert.deepEqual(await texts(luis, chat.id), ['Editado'])
  // Vuelve a poner la versión vieja diciendo que es la vieja: quien ya vio la nueva no la acepta.
  await admin('update messages set revision = 1, nonce = $2, ciphertext = $3, key_wraps = $4 where id = $1', [message.id, before.nonce, before.ciphertext, JSON.stringify(before.key_wraps)])
  assert.deepEqual(await texts(luis, chat.id), ['Editado'])
  // Y si dice que es la nueva, no se descifra.
  await admin('update messages set revision = 3 where id = $1', [message.id])
  assert.deepEqual(await texts(luis, chat.id), ['decrypt_failed'])
  await admin('update messages set revision = 1, sender_id = $2 where id = $1', [message.id, luis.userId])
  const fresh = luis.restart()
  await fresh.start()
  assert.deepEqual(await texts(fresh, chat.id), ['unknown_device'])
})

test('solicitudes: un mensaje, sin «visto», rechazo silencioso y aceptar', async () => {
  const [ana, luis] = [await ready('ana'), await ready('luis')]
  const chat = await ana.openChatWith(luis.userId)
  const send = (from, to, text, extra) => from.sendMessage({ conversationId: chat.id, peerId: to.userId, body: { type: 'text', text }, ...extra })
  assert.equal(chat.awaiting, true)
  assert.deepEqual(await luis.listChats(), [], 'sin mensajes no aparece nada')
  await send(ana, luis, 'Hola, ¿hablamos?')
  await assert.rejects(send(ana, luis, 'otra'), fails('request_pending'))
  const [request] = await luis.listChats()
  assert.equal(request.state, 'pending'); assert.equal(request.lastMessage.body.text, 'Hola, ¿hablamos?')
  assert.deepEqual(await luis.getUnread(), { messages: 0, requests: 1 })
  await assert.rejects(send(luis, ana, 'sin aceptar'), fails('accept_first'))

  await luis.markRead(chat.id)
  const events = async user => (await admin('select event, payload from realtime.messages where topic = $1 order by id', [`dm:user:${user}`])).rows
  assert.equal((await ana.getChat(chat.id)).peer_last_read_at, null)
  assert.equal((await events(ana.userId)).some(item => item.event === 'read'), false)

  const beforeReject = await ana.getChat(chat.id), eventCount = (await events(ana.userId)).length
  await luis.respondRequest(chat.id, 'reject')
  assert.deepEqual(await ana.getChat(chat.id), beforeReject, 'quien escribió no nota el rechazo')
  assert.equal((await events(ana.userId)).length, eventCount)
  await assert.rejects(send(ana, luis, 'insisto'), fails('request_pending'))
  assert.deepEqual(await luis.listChats(), [])

  await luis.respondRequest(chat.id, 'accept')
  await send(ana, luis, 'Gracias'); await send(luis, ana, 'De nada')
  await luis.markRead(chat.id)
  assert.equal((await ana.getChat(chat.id)).awaiting, false)
})

test('seguirse mutuamente abre una solicitud pendiente', async () => {
  const [ana, luis] = [await ready('ana'), await ready('luis')]
  const chat = await ana.openChatWith(luis.userId)
  const send = text => ana.sendMessage({ conversationId: chat.id, peerId: luis.userId, body: { type: 'text', text } })
  await send('uno')
  await befriend(ana, luis)
  await send('dos')
  assert.equal((await luis.listChats())[0].state, 'active')
})

test('bloquear corta los envíos en los dos sentidos y no se puede espiar', async () => {
  const { ana, luis, chat, say } = await friends()
  const message = await say(ana, 'antes')
  await as(luis.userId, () => db.query('insert into public.user_blocks (blocker_id, blocked_id) values ($1, $2)', [luis.userId, ana.userId]))
  await assert.rejects(say(ana, 'después'), fails('cannot_send'))
  await assert.rejects(say(luis, 'yo tampoco'), fails('cannot_send'))
  await assert.rejects(ana.reactToMessage(message, '😡'), fails('cannot_send'))
  assert.equal((await as(ana.userId, () => db.query('select * from public.user_blocks'))).rows.length, 0)
  assert.equal((await ana.getChat(chat.id)).blocked_by_me, false)
  assert.equal((await luis.getChat(chat.id)).blocked_by_me, true)
  await assert.rejects(as(ana.userId, () => db.query('insert into public.user_blocks (blocker_id, blocked_id) values ($1, $2)', [luis.userId, ana.userId])), /row-level security/)
  await as(ana.userId, () => db.query('delete from public.user_blocks'))
  await assert.rejects(say(ana, 'sigo bloqueada'), fails('cannot_send'))
  assert.equal((await ana.deleteMessage(message.id)).deleted, true, 'borrar lo propio siempre se puede')
  await as(luis.userId, () => db.query('delete from public.user_blocks'))
  await say(ana, 'de vuelta')
})

test('varios dispositivos: frase, historial completo y lista desactualizada', async () => {
  const { ana, luis, chat, say } = await friends()
  await say(luis, 'antes de la copia')
  const phrase = await ana.createRecovery()
  await say(luis, 'después de la copia')

  const phone = newDevice(ana.userId, 'Móvil')
  assert.deepEqual(await phone.start(), { status: 'locked', reason: 'new_device', hasBackup: true })
  await assert.rejects(phone.listChats(), fails('locked'))
  await assert.rejects(phone.restoreFromPhrase('hola que tal'), fails('bad_phrase'))
  assert.equal((await phone.restoreFromPhrase(phrase.toUpperCase())).status, 'ready')
  assert.deepEqual(await texts(phone, chat.id), ['después de la copia', 'antes de la copia'])

  // Luis aún tiene en memoria la lista antigua: el servidor lo rechaza y el servicio lo repite solo.
  luis.client.calls.length = 0
  await say(luis, 'para los dos')
  assert.deepEqual(luis.client.calls, ['dm_send', 'dm_directory', 'dm_send'])
  const { rows } = await admin('select key_wraps from messages where conversation_id = $1 order by created_at desc limit 1', [chat.id])
  assert.equal(Object.keys(rows[0].key_wraps).length, 5)
  assert.equal((await texts(phone, chat.id))[0], 'para los dos')
  assert.equal((await texts(ana, chat.id))[0], 'para los dos')
  // Y lo que manda el móvil lo entiende Luis (dispositivo nuevo, desconocido para él).
  await phone.sendMessage({ conversationId: chat.id, peerId: luis.userId, body: { type: 'text', text: 'desde el móvil' } })
  assert.equal((await texts(luis, chat.id))[0], 'desde el móvil')
  assert.deepEqual((await ana.listDevices()).map(item => [item.name, item.current]), [['Navegador', true], ['Móvil', false]])

  await ana.revokeDevice((await phone.start()).deviceId)
  assert.equal((await phone.restart().start()).reason, 'revoked')
  await assert.rejects(phone.sendMessage({ conversationId: chat.id, peerId: luis.userId, body: { type: 'text', text: 'ya no' } }), fails('device_not_approved'))
})

test('varios dispositivos: aprobar con código', async () => {
  const { ana, luis, chat, say } = await friends()
  await say(luis, 'historial')
  const phone = newDevice(ana.userId, 'Móvil')
  await phone.start()
  const link = await phone.requestLink()
  assert.equal((await link.complete()).status, 'waiting')
  await say(luis, 'mientras espera') // Pendiente: no recibe ni bloquea los envíos.
  await assert.rejects(ana.approveLink('00000-00000-00000-00000-00000-0'), fails('link_not_found'))
  assert.equal((await ana.approveLink(link.code)).name, 'Móvil')
  assert.equal((await link.complete()).status, 'ready')
  assert.deepEqual(await texts(phone, chat.id), ['mientras espera', 'historial'])
  assert.equal((await phone.restart().start()).status, 'ready', 'se conserva al reiniciar')
  assert.equal((await admin('select count(*)::int as n from user_devices where link_payload is not null')).rows[0].n, 0)
})

test('dos dispositivos que estrenan la cuenta a la vez: solo uno crea la identidad', async () => {
  const userId = await createUser('ana')
  const [a, b] = [newDevice(userId), newDevice(userId)]
  const results = await Promise.all([a.start(), b.start()])
  assert.deepEqual(results.map(item => item.status).sort(), ['locked', 'ready'])
  assert.equal(results.find(item => item.status === 'locked').reason, 'new_device')
})

test('restablecer la identidad avisa al otro y no rompe su historial', async () => {
  const { ana, luis, chat, say } = await friends()
  await say(ana, 'con la clave vieja')
  assert.deepEqual(await texts(luis, chat.id), ['con la clave vieja'])
  const number = await luis.getSafetyNumber(ana.userId)
  assert.deepEqual(number, await ana.getSafetyNumber(luis.userId))

  const again = newDevice(ana.userId)
  await again.start()
  assert.equal((await again.resetIdentity()).status, 'ready')
  assert.deepEqual(await texts(again, chat.id), ['no_key'])
  assert.notDeepEqual(await luis.getSafetyNumber(ana.userId), number)
  await assert.rejects(say(luis, 'hola?'), fails('identity_changed'))
  assert.equal((await luis.getChat(chat.id)).identityChanged, true)
  const { messages: [old] } = await luis.loadMessages(chat.id)
  assert.equal(old.body.text, 'con la clave vieja'); assert.equal(old.trusted, true)

  await again.sendMessage({ conversationId: chat.id, peerId: luis.userId, body: { type: 'text', text: 'soy yo' } })
  assert.equal((await luis.loadMessages(chat.id)).messages[0].trusted, false)
  await luis.acceptIdentity(ana.userId)
  assert.equal((await luis.loadMessages(chat.id)).messages[0].trusted, true)
  await say(luis, 'vale')
  assert.equal((await texts(again, chat.id))[0], 'vale')
})

test('reintentar un envío no lo duplica y la paginación no repite ni salta', async () => {
  const { ana, luis, chat, say } = await friends()
  const id = randomUUID()
  for (let i = 0; i < 2; i++) await ana.sendMessage({ id, conversationId: chat.id, peerId: luis.userId, body: { type: 'text', text: '0' } })
  for (let i = 1; i < 12; i++) await say(i % 2 ? luis : ana, String(i))
  const seen = []
  let before = null, page
  do {
    page = await luis.loadMessages(chat.id, { before, limit: 5 })
    seen.push(...page.messages.map(message => message.body.text))
    before = page.messages.at(-1)
  } while (page.hasMore)
  assert.deepEqual(seen, Array.from({ length: 12 }, (_, i) => String(11 - i)))
  const all = (await luis.loadMessages(chat.id)).messages
  const reacted = await luis.reactToMessage(all[8], '👍')
  const changed = await ana.syncMessages(chat.id, all[0].updatedAt)
  assert.deepEqual(changed.map(message => message.id), [reacted.id])
})

test('no leídos, «visto», preferencias y lista en pocas consultas', async () => {
  const { ana, luis, chat, say } = await friends()
  await say(ana, 'uno'); await say(ana, 'dos')
  assert.deepEqual(await luis.getUnread(), { messages: 2, requests: 0 })
  assert.equal((await ana.getChat(chat.id)).peer_last_read_at, null)
  await luis.markRead(chat.id)
  assert.ok((await ana.getChat(chat.id)).peer_last_read_at)
  await ana.saveSettings({ readReceipts: false, typingIndicator: true })
  assert.equal((await ana.getChat(chat.id)).peer_last_read_at, null, 'quien lo desactiva tampoco lo ve')
  assert.equal((await luis.getChat(chat.id)).peer_last_read_at, null)

  await luis.setPrefs(chat.id, { muted_until: '2999-01-01', archived: true })
  let mine = await luis.setPrefs(chat.id, { pinned: true })
  assert.ok(mine.pinned_at && mine.archived_at && mine.muted_until)
  await say(ana, 'tres')
  mine = await luis.getChat(chat.id)
  assert.equal(mine.archived_at, null, 'un mensaje nuevo lo desarchiva')
  assert.deepEqual(await luis.getUnread(), { messages: 0, requests: 0 }, 'silenciado no cuenta')

  for (const name of ['p1', 'p2', 'p3']) {
    const other = await ready(name)
    await befriend(luis, other)
    const opened = await other.openChatWith(luis.userId)
    await other.sendMessage({ conversationId: opened.id, peerId: luis.userId, body: { type: 'text', text: name } })
  }
  const fresh = luis.restart()
  await fresh.start()
  luis.client.calls.length = 0
  const list = await fresh.listChats()
  assert.deepEqual(luis.client.calls, ['dm_list', 'dm_directory'])
  assert.deepEqual(list.map(item => item.lastMessage.body.text), ['tres', 'p3', 'p2', 'p1'])
})

test('tiempo real: cada uno solo su canal, y «escribiendo» solo entre aceptados', async () => {
  const { ana, luis, chat, say } = await friends()
  const eva = await ready('eva')
  await say(ana, 'hola')
  const can = (user, topic) => as(user, async () => {
    await db.exec(`select set_config('realtime.topic', '${topic}', false)`)
    const read = (await db.query('select * from realtime.messages where topic = $1', [topic])).rows.length > 0
    const write = await db.query("insert into realtime.messages (topic, extension, event) values ($1, 'broadcast', 'typing')", [topic]).then(() => true, () => false)
    return { read, write }
  })
  assert.deepEqual(await can(luis.userId, `dm:user:${luis.userId}`), { read: true, write: false })
  assert.deepEqual(await can(eva.userId, `dm:user:${luis.userId}`), { read: false, write: false })
  assert.equal((await can(luis.userId, `dm:chat:${chat.id}`)).write, true)
  assert.deepEqual(await can(eva.userId, `dm:chat:${chat.id}`), { read: false, write: false })
  const request = await eva.openChatWith(luis.userId)
  assert.equal((await can(eva.userId, `dm:chat:${request.id}`)).write, false, 'solicitud sin aceptar')
  await as(luis.userId, () => db.query('insert into public.user_blocks (blocker_id, blocked_id) values ($1, $2)', [luis.userId, ana.userId]))
  assert.equal((await can(ana.userId, `dm:chat:${chat.id}`)).write, false, 'bloqueada')
})

const randomBytes = size => new Uint8Array(nodeRandom(size))
const picture = () => ({ full: { bytes: randomBytes(90000), width: 1600, height: 1200 }, thumb: { bytes: randomBytes(9000), width: 480, height: 360 }, preview: 'data:image/jpeg;base64,AAAA' })
test('imágenes: en ImgBB solo hay ruido, y al servidor no le llega ni que es una foto', async () => {
  const { ana, luis, chat } = await friends()
  const source = picture()
  const image = await ana.uploadImage(source)
  const message = await ana.sendMessage({ conversationId: chat.id, peerId: luis.userId, body: { type: 'image', image } })
  const stored = Buffer.from(hosted.get(image.url))
  assert.equal(stored.includes(Buffer.from(source.full.bytes.slice(0, 32))), false, 'lo alojado no es la foto')
  const { rows } = await admin('select * from messages where id = $1', [message.id])
  assert.equal(JSON.stringify(rows).includes('ibb'), false, 'el enlace solo está dentro de lo cifrado')
  assert.deepEqual(rows[0].attachments, [])

  const [received] = (await luis.loadMessages(chat.id)).messages
  assert.equal(received.body.image.width, 1600)
  assert.deepEqual(await luis.loadFile(received.body.image), source.full.bytes)
  assert.deepEqual(await luis.loadFile(received.body.image.thumb), source.thumb.bytes)

  // Clave de otra imagen, identificador cambiado o archivo sustituido.
  const other = await ana.uploadImage(picture())
  const fresh = luis.restart(); await fresh.start()
  await assert.rejects(fresh.loadFile({ ...received.body.image, key: other.key }), fails('decrypt_failed'))
  await assert.rejects(fresh.loadFile({ ...received.body.image, id: other.id }), fails('decrypt_failed'))
  hosted.set(other.url, hosted.get(image.url))
  await assert.rejects(fresh.loadFile(other), fails('decrypt_failed'))
  assert.equal((await ana.deleteMessage(message.id)).body, null)
})

test('el PNG que se sube es válido y devuelve los mismos bytes', () => {
  for (const size of [0, 1, 2, 700, 65530, 65540, 300000]) {
    const bytes = randomBytes(size), png = Buffer.from(packPng(bytes))
    assert.deepEqual(unpackPng(png), bytes, String(size))
    const length = png.readUInt32BE(33), raw = inflateSync(png.subarray(41, 41 + length))
    assert.equal(raw.length, (png.readUInt32BE(16) * 3 + 1) * png.readUInt32BE(20))
    assert.equal(crc32(png.subarray(37, 41 + length)), png.readUInt32BE(41 + length))
  }
  const png = packPng(randomBytes(900))
  for (const broken of [png.subarray(0, 300), new Uint8Array(10), Buffer.from('<html>no</html>'.repeat(10))]) assert.throws(() => unpackPng(broken))
  for (const url of ['https://i.ibb.co/ab12/i.png']) assert.ok(isHostedImage(url))
  for (const url of ['https://mal.com/i.ibb.co/a/i.png', 'http://i.ibb.co/a/i.png', 'https://i.ibb.co.mal.com/a/i.png', 'https://i.ibb.co/a/i.png?x=1', null]) assert.equal(isHostedImage(url), false)
})

test('tarjetas: se envían, y las manipuladas no abren ni cargan nada de fuera', async () => {
  const { ana, luis, chat } = await friends()
  const card = { kind: 'list', id: '7', path: '/lists/7', title: 'Mis  juegos', meta: 'de @ana', image: 'https://images.igdb.com/a/b.jpg' }
  await ana.sendMessage({ conversationId: chat.id, peerId: luis.userId, body: { type: 'card', card, text: 'mira' } })
  const [received] = (await luis.loadMessages(chat.id)).messages
  assert.equal(received.body.text, 'mira'); assert.equal(received.body.card.title, 'Mis juegos'); assert.equal(received.body.card.image, card.image)
  for (const path of ['https://mal.com', '//mal.com', 'javascript:alert(1)', '/lists/7/../../settings', '/settings', '/lists/7?x=1']) assert.equal(normalizeCard({ ...card, path }), null, path)
  for (const image of ['https://mal.com/rastreo.png', 'http://images.igdb.com/a.jpg', 'https://images.igdb.com.mal.com/a.jpg', 'https://mal.com/?https://images.igdb.com/', 'https://x@mal.com/a', 'data:image/png;base64,AA']) assert.equal(normalizeCard({ ...card, image }).image, null, image)
  assert.equal(normalizeCard({ ...card, kind: 'constructor' }), null)
  assert.ok(normalizeCard({ kind: 'work', path: '/manga/mal:manga:2', title: 'Berserk' }))
  assert.ok(normalizeCard({ kind: 'template', path: '/lists/new?template=abc-1', title: 'x' }))
  assert.equal(normalizeCard({ kind: 'character', id: 'a1', title: 'Frieren' }).path, null)
  const file = url => ({ url, id: 'x', key: 'k' })
  assert.equal(cleanBody({ type: 'image', image: { ...file('https://mal.com/a.png'), thumb: file('https://i.ibb.co/a/i.png') } }).type, 'unknown')
  assert.equal(cleanBody({ type: 'image', image: { ...file('https://i.ibb.co/a/i.png'), thumb: file('https://i.ibb.co/b/i.png') } }).type, 'image')
  assert.equal(cleanBody(null).type, 'unknown')
})

test('push: uno por mensaje, sin contenido, y respeta silenciar, rechazar y borrar', async () => {
  const { ana, luis, chat, say } = await friends()
  const calls = async () => (await admin('select body from net.calls order by id')).rows.map(row => row.body)
  const consume = ({ job_id: job, token }) => as(null, () => db.query('select public.consume_push_delivery_job($1, $2) as data', [job, token]), 'anon').then(({ rows }) => rows[0].data)
  const start = (await calls()).length
  await say(ana, 'sin dispositivos no hay push')
  assert.equal((await calls()).length, start)
  await admin("insert into public.expo_push_tokens values ('ExponentPushToken[x]', $1, 'android')", [luis.userId])
  const sent = await say(ana, 'TEXTO-PRIVADO')
  const [job] = (await calls()).slice(start)
  assert.equal(await consume({ ...job, token: 'f'.repeat(64) }), null, 'sin el token no se puede reclamar')
  const payload = await consume(job)
  assert.equal(payload.notification.type, 'direct_message')
  assert.equal(payload.notification.resource_id, chat.id); assert.equal(payload.notification.id, sent.id)
  assert.equal(payload.notification.actor_name, 'ana'); assert.equal(payload.expo_devices.length, 1)
  assert.equal(JSON.stringify(payload).includes('TEXTO-PRIVADO'), false)
  assert.equal(await consume(job), null, 'solo sirve una vez')

  await luis.setPrefs(chat.id, { muted_until: '2999-01-01' })
  await say(ana, 'silenciado'); assert.equal((await calls()).length, start + 1)
  await luis.setPrefs(chat.id, { muted_until: null })
  const gone = await say(ana, 'lo borro'); await ana.deleteMessage(gone.id)
  assert.equal(await consume((await calls()).at(-1)), null, 'borrado antes de entregar')

  const eva = await ready('eva')
  const request = await eva.openChatWith(luis.userId)
  await eva.sendMessage({ conversationId: request.id, peerId: luis.userId, body: { type: 'text', text: 'hola' } })
  assert.equal((await consume((await calls()).at(-1))).notification.type, 'direct_message_request')

  // Las notificaciones de siempre siguen igual.
  const { rows: [notice] } = await admin("insert into public.notifications (user_id, actor_id, type, resource_type) values ($1, $2, 'like_post', 'post') returning id", [luis.userId, ana.userId])
  await admin("insert into private.push_delivery_jobs (id, notification_id, token_hash) values ($1, $2, extensions.digest('t', 'sha256'))", [notice.id, notice.id])
  const old = await consume({ job_id: notice.id, token: 't' })
  assert.equal(old.notification.resource_title, 'título'); assert.equal(old.vapid_private_key, 'clave-de-prueba')
})

test('un fallo del push no impide enviar', async () => {
  const { ana, luis, chat, say } = await friends()
  await admin("insert into public.expo_push_tokens values ('ExponentPushToken[y]', $1, 'android')", [luis.userId])
  await admin('alter table net.calls rename to calls_roto')
  try { await say(ana, 'llega igual') } finally { await admin('alter table net.calls_roto rename to calls') }
  assert.equal((await texts(luis, chat.id))[0], 'llega igual')
})

test('denunciar, bloquear y desbloquear desde el chat', async () => {
  const { ana, luis, chat, say } = await friends()
  await say(ana, 'mensaje feo')
  const { messages } = await luis.loadMessages(chat.id)
  await luis.reportChat(chat.id, { reason: 'harassment', details: 'me insulta', messages })
  const { rows: [report] } = await admin('select * from public.user_reports where reporter_id = $1', [luis.userId])
  assert.equal(report.reported_id, ana.userId); assert.equal(report.evidence[0].text, 'mensaje feo'); assert.equal(report.evidence[0].from, 'reported')
  await assert.rejects(luis.reportChat(chat.id, { reason: 'inventado' }))
  const eva = await ready('eva')
  await assert.rejects(eva.reportChat(chat.id, { reason: 'spam' }), fails('not_found'))
  await assert.rejects(as(luis.userId, () => db.query('select * from public.user_reports')), /permission denied/)
  await admin('delete from auth.users where id = $1', [ana.userId])
  assert.equal((await admin('select * from public.user_reports where id = $1', [report.id])).rows[0].reported_id, null, 'la denuncia se conserva')

  const second = await friends()
  assert.equal((await second.luis.respondRequest(second.chat.id, 'block')).blocked_by_me, true)
  await assert.rejects(second.say(second.ana, 'no llega'), fails('cannot_send'))
  assert.equal((await second.luis.unblock(second.chat.id)).blocked_by_me, false)
  await second.say(second.ana, 'ya llega')
})

test('borrar la cuenta elimina sus mensajes y no rompe el chat del otro', async () => {
  const { ana, luis, chat, say } = await friends()
  await say(ana, 'de ana'); await say(luis, 'de luis')
  await admin('delete from auth.users where id = $1', [ana.userId])
  assert.deepEqual(await texts(luis, chat.id), ['de luis'])
  assert.equal((await luis.getChat(chat.id)).peer, null)
  await assert.rejects(say(luis, '¿sigues?'), fails('cannot_send'))
})

test('código de seguridad: comparar, verificar y perder la marca si cambia', async () => {
  const { ana, luis, chat, say } = await friends()
  await say(ana, 'hola')
  const [mine, theirs] = [await luis.getSecurityCode(ana.userId), await ana.getSecurityCode(luis.userId)]
  assert.equal(mine.qr, theirs.qr); assert.equal(mine.digits.length, 12); assert.equal(mine.verified, false)
  assert.equal(await luis.checkSecurityCode(ana.userId, theirs.qr.replace(/\d$/, digit => (Number(digit) + 1) % 10)), false)
  assert.equal((await luis.getSecurityCode(ana.userId)).verified, false)
  assert.equal(await luis.checkSecurityCode(ana.userId, theirs.qr), true)
  assert.equal((await luis.getChat(chat.id)).verified, true)
  assert.equal((await ana.getChat(chat.id)).verified, false, 'cada uno verifica lo suyo')
  const fresh = luis.restart(); await fresh.start()
  assert.equal((await fresh.getChat(chat.id)).verified, true, 'se conserva al reiniciar')

  const again = newDevice(ana.userId)
  await again.start(); await again.resetIdentity()
  await assert.rejects(fresh.setVerified(ana.userId, ['0']), fails('identity_changed'))
  const changed = await fresh.getSecurityCode(ana.userId)
  assert.equal(changed.verified, false)
  assert.notEqual(changed.qr, mine.qr)
  // Comprobarlo en persona vale como aceptar el cambio.
  assert.equal(await fresh.checkSecurityCode(ana.userId, (await again.getSecurityCode(luis.userId)).qr), true)
  const after = await fresh.getChat(chat.id)
  assert.equal(after.identityChanged, false); assert.equal(after.verified, true)
  await fresh.setVerified(ana.userId, null)
  assert.equal((await fresh.getChat(chat.id)).verified, false)
})

test('aviso de dispositivo nuevo: al contacto y a uno mismo', async () => {
  const { ana, luis, chat, say } = await friends()
  await say(ana, 'uno')
  await luis.loadMessages(chat.id)
  assert.deepEqual(luis.getKeyEvents(ana.userId), [], 'el primer dispositivo no es noticia')
  assert.deepEqual((await ana.start()).newDevices, [])

  const phrase = await ana.createRecovery()
  const phone = newDevice(ana.userId)
  await phone.start(); await phone.restoreFromPhrase(phrase)
  assert.deepEqual((await phone.start()).newDevices, [], 'para el nuevo, los demás no son novedad')
  const [seen] = (await ana.start()).newDevices
  assert.equal(seen.id, (await phone.start()).deviceId)
  await ana.acknowledgeDevices([seen.id])
  assert.deepEqual((await ana.restart().start()).newDevices, [])

  await phone.sendMessage({ conversationId: chat.id, peerId: luis.userId, body: { type: 'text', text: 'desde el móvil' } })
  await luis.loadMessages(chat.id)
  assert.deepEqual(luis.getKeyEvents(ana.userId).map(event => event.kind), ['device'])

  // Aprobado desde aquí: no hay que avisar a quien lo aprueba.
  const web = newDevice(ana.userId)
  await web.start()
  const link = await web.requestLink()
  await ana.approveLink(link.code)
  await link.complete()
  assert.deepEqual((await ana.start()).newDevices, [])
  assert.equal((await phone.start()).newDevices.length, 1)

  await web.resetIdentity()
  await luis.getSecurityCode(ana.userId)
  assert.equal(luis.getKeyEvents(ana.userId).at(-1).kind, 'identity')
})

test('la línea de tiempo enseña una sola línea por hueco y parte el grupo', () => {
  const at = minute => new Date(Date.UTC(2026, 0, 1, 10, minute)).toISOString()
  const message = (id, minute) => ({ id, senderId: 'x', createdAt: at(minute) })
  const event = (id, kind, minute) => ({ id, kind, at: Date.parse(at(minute)) })
  const items = buildTimeline([message('a', 10), message('b', 12), message('c', 13)], [event('0', 'device', 1), event('1', 'identity', 11), event('2', 'device', 11), event('3', 'device', 20)])
  assert.deepEqual(items.map(item => item.kind || item.message?.id || item.type), ['separator', 'a', 'identity', 'b', 'c', 'device'])
  assert.deepEqual(items.filter(item => item.message).map(item => [item.first, item.last]), [[true, true], [true, false], [false, true]])
})

test('las denuncias caducan a las tres semanas', async () => {
  const { ana, chat } = await friends()
  await ana.reportChat(chat.id, { reason: 'spam', details: 'vieja', messages: [] })
  await admin("update public.user_reports set created_at = now() - interval '22 days' where details = 'vieja'")
  await ana.reportChat(chat.id, { reason: 'spam', details: 'reciente', messages: [] })
  const { rows } = await admin("select details from public.user_reports where details in ('vieja', 'reciente')")
  assert.deepEqual(rows, [{ details: 'reciente' }])
})

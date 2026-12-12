// Servicio de mensajes privados: une el cifrado (e2ee.js) con Supabase.
// ARCHIVO COMPARTIDO: idéntico en src/lib/ y native/src/lib/.
//
// Cada app lo crea con su cliente y su almacén de claves:
//   createDirectMessagesService({ client, keyStore, userId, device: { name, platform } })
//
// keyStore guarda datos SOLO en este dispositivo, separados por cuenta:
//   load(userId) → objeto | null · save(userId, objeto) · remove(userId)
//   loadPins(userId) → objeto | null · savePins(userId, objeto)
//   lock(userId, tarea) → opcional: evita que dos pestañas preparen las claves a la vez
//
// Todo lo que sale hacia el servidor va cifrado o es clave pública.
import { normalizeCard } from './chatCards.js'
import { downloadEncrypted, isHostedImage, uploadEncrypted } from './encryptedImageHost.js'
import {
  E2EEError, accountFromSecrets, boxKeyPair, createAccountKeys, createBackup, createLinkCode, createLinkProof,
  createRecoveryPhrase, decryptFile, decryptMessage, decryptReaction, encryptFile, encryptMessage, encryptReaction, fromBase64, historyRecipientId,
  openAccountForDevice, openBackup, randomBytes, safetyNumber, sealAccountForDevice, signDevice, signHistoryKey, toBase64,
  verifyDirectory, verifyLinkProof,
} from './e2ee.js'

/** Empieza así el QR del código de seguridad. */
export const SAFETY_PREFIX = 'geeksphere-safety:'
const DIRECTORY_TTL = 10 * 60 * 1000
const MAX_CACHED_MESSAGES = 2000
const MAX_CACHED_FILES = 60

export class DirectMessageError extends Error {
  constructor(code, message) {
    super(message || code)
    this.name = 'DirectMessageError'
    this.code = code
  }
}

/**
 * Lo que llega lo escribe otra persona con su propio programa: se comprueba la forma antes de usarlo.
 * Un tipo desconocido se deja pasar: la interfaz pide actualizar la app.
 */
export function cleanBody(body) {
  if (!body || typeof body !== 'object') return { type: 'unknown' }
  const base = { type: body.type, ...(typeof body.replyTo === 'string' ? { replyTo: body.replyTo } : {}) }
  const text = typeof body.text === 'string' ? body.text.slice(0, 8000) : ''
  if (body.type === 'text') return { ...base, text }
  if (body.type === 'card') {
    const card = normalizeCard(body.card)
    return card ? { ...base, card, text } : { ...base, type: 'unknown' }
  }
  if (body.type === 'image') {
    const size = value => Math.min(10000, Math.max(1, Math.round(Number(value) || 1)))
    const file = item => (item && isHostedImage(item.url) && typeof item.id === 'string' && typeof item.key === 'string'
      ? { url: item.url, id: item.id, key: item.key, width: size(item.width), height: size(item.height) } : null)
    const [full, thumb] = [file(body.image), file(body.image?.thumb)]
    if (!full || !thumb) return { ...base, type: 'unknown' }
    const { mime, preview } = body.image
    return { ...base, image: {
      ...full, thumb, mime: ['image/jpeg', 'image/png', 'image/webp'].includes(mime) ? mime : 'image/jpeg',
      preview: typeof preview === 'string' && /^data:image\/(?:jpeg|webp|png);base64,[A-Za-z0-9+/=]{1,6000}$/.test(preview) ? preview : null,
    } }
  }
  return { ...base, type: 'unknown' }
}

export function createMessageId() {
  const bytes = randomBytes(16)
  bytes[6] = (bytes[6] & 0x0f) | 0x40
  bytes[8] = (bytes[8] & 0x3f) | 0x80
  const hex = [...bytes].map(byte => byte.toString(16).padStart(2, '0')).join('')
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`
}

export function createDirectMessagesService({ client, keyStore, userId, device: deviceInfo, upload = uploadEncrypted, download = downloadEncrypted }) {
  let keys = null            // { deviceId, device, account } cuando está listo
  // Lo que este dispositivo recuerda de cada persona: { accepted: [identidades], current, verified: identidad }.
  // Bajo mi propio id: { devices: [mis dispositivos ya vistos] }.
  let pins = null
  let savingPins = Promise.resolve()
  let starting = null
  const directories = new Map()
  const plaintexts = new Map()   // id → { revision, body, reactionKey, trusted }
  const files = new Map()        // enlace → promesa con los bytes descifrados (solo en memoria)

  async function rpc(name, params) {
    const { data, error } = await client.rpc(name, params)
    if (!error) return data
    const code = /dm:([a-z_]+)/.exec(error.message || '')?.[1]
    if (code) throw new DirectMessageError(code)
    throw error
  }

  function requireKeys() {
    if (!keys) throw new DirectMessageError('locked', 'Este dispositivo aún no tiene las claves')
    return keys
  }

  /** Cambia los datos recordados, de uno en uno y sobre lo último guardado: otra pestaña puede haberlos tocado. */
  function updatePins(change) {
    const job = savingPins.then(async () => {
      pins = await keyStore.loadPins(userId) || {}
      if (change(pins) !== false) await keyStore.savePins(userId, pins)
    })
    savingPins = job.catch(() => {})
    return job
  }

  // ── Claves de este dispositivo ───────────────────────────────────────────
  const devicePayload = (deviceId, device, extra) => ({ id: deviceId, name: deviceInfo.name, platform: deviceInfo.platform, box_key: toBase64(device.publicKey), ...extra })
  const recordOf = (deviceId, device, account) => ({
    deviceId, deviceSecret: toBase64(device.secretKey),
    ...(account ? { identitySecret: toBase64(account.identity.secretKey), historySecret: toBase64(account.history.secretKey) } : {}),
  })
  const deviceOf = record => boxKeyPair(fromBase64(record.deviceSecret, 32))
  const accountOf = record => (record?.identitySecret ? accountFromSecrets(record.identitySecret, record.historySecret) : null)
  const matches = (account, identity) => toBase64(account.identity.publicKey) === identity.identity_key && toBase64(account.history.publicKey) === identity.history_key

  async function publishIdentity(account, reset) {
    const deviceId = createMessageId(), device = boxKeyPair()
    // Se guarda antes de publicar: si la app se cierra a medias, las claves no se pierden.
    if (!reset) await keyStore.save(userId, recordOf(deviceId, device, account))
    await rpc('dm_setup_identity', {
      p_identity_key: toBase64(account.identity.publicKey), p_history_key: toBase64(account.history.publicKey),
      p_history_signature: toBase64(signHistoryKey(userId, account)),
      p_device: devicePayload(deviceId, device, { signature: toBase64(signDevice(userId, deviceId, device.publicKey, account)) }),
      p_reset: reset,
    })
    if (reset) await keyStore.save(userId, recordOf(deviceId, device, account))
    return activate(deviceId, device, account)
  }

  async function registerApproved(deviceId, device, account) {
    await keyStore.save(userId, recordOf(deviceId, device, account))
    await rpc('dm_add_device', { p_device: devicePayload(deviceId, device, { signature: toBase64(signDevice(userId, deviceId, device.publicKey, account)) }) })
    return activate(deviceId, device, account)
  }

  function activate(deviceId, device, account) {
    if (keys?.deviceId === deviceId) return { status: 'ready', deviceId }
    keys = { deviceId, device, account }
    directories.clear()
    plaintexts.clear()
    return { status: 'ready', deviceId }
  }

  const locked = (server, reason) => ({ status: 'locked', reason, hasBackup: Boolean(server.has_backup) })

  /**
   * Prepara este dispositivo. Devuelve { status: 'ready', hasBackup, newDevices } o { status: 'locked', reason, hasBackup }.
   * newDevices: dispositivos míos que han aparecido sin aprobarlos desde aquí. Se confirman con acknowledgeDevices().
   * reason: 'new_device' | 'revoked' | 'identity_changed'. Bloqueado = usar la frase, aprobar desde otro
   * dispositivo o, si no queda ninguno, resetIdentity().
   */
  function start() {
    if (!starting) starting = (keyStore.lock ? keyStore.lock(userId, initialize) : initialize()).finally(() => { starting = null })
    return starting
  }

  async function initialize() {
    await updatePins(() => false)   // solo lee
    let record = await keyStore.load(userId)
    let server = await rpc('dm_my_keys')
    if (!server.identity) {
      try { return await publishIdentity(accountOf(record) || createAccountKeys(), false) } catch (error) {
        if (error.code !== 'identity_exists') throw error
        // Otra pestaña o dispositivo se ha adelantado: manda lo que haya en el servidor.
        server = await rpc('dm_my_keys')
        record = await keyStore.load(userId)
      }
    }
    const account = accountOf(record)
    if (!account) return locked(server, 'new_device')
    const mine = server.devices.find(item => item.id === record.deviceId)
    // Claves creadas aquí que nunca llegaron a publicarse porque otro dispositivo se adelantó: es un dispositivo nuevo más.
    if (!matches(account, server.identity)) return locked(server, mine ? 'identity_changed' : 'new_device')
    if (mine?.revoked) return locked(server, 'revoked')
    const ready = mine?.signature
      ? activate(record.deviceId, deviceOf(record), account)
      // Tenía las claves pero no llegó a publicarse: se completa el registro.
      : await registerApproved(record.deviceId, deviceOf(record), account)
    return { ...ready, hasBackup: Boolean(server.has_backup), newDevices: await findNewDevices(server, record.deviceId) }
  }

  async function findNewDevices(server, currentId) {
    const active = server.devices.filter(item => item.signature && !item.revoked)
    const known = pins[userId]?.devices
    // La primera vez no hay con qué comparar: los que ya están se dan por conocidos.
    if (!known) { await updatePins(saved => { saved[userId] = { devices: active.map(item => item.id) } }); return [] }
    return active.filter(item => item.id !== currentId && !known.includes(item.id)).map(item => ({ id: item.id, name: item.name, created_at: item.created_at }))
  }

  const acknowledgeDevices = ids => updatePins(saved => { saved[userId] = { devices: [...new Set([...(saved[userId]?.devices || []), ...ids])].slice(-60) } })

  /** Último recurso: cuenta de mensajes nueva. El historial anterior deja de poder leerse. */
  const resetIdentity = () => publishIdentity(createAccountKeys(), true)

  // ── Frase de recuperación ────────────────────────────────────────────────
  /** Crea (o sustituye) la copia y devuelve la frase. No se guarda en ningún sitio: hay que enseñarla. */
  async function createRecovery() {
    const { account } = requireKeys()
    const phrase = createRecoveryPhrase()
    await rpc('dm_save_backup', { p_backup: await createBackup({ userId, account, phrase }) })
    return phrase
  }

  async function restoreFromPhrase(phrase) {
    const [backup, server] = await Promise.all([rpc('dm_get_backup'), rpc('dm_my_keys')])
    if (!backup || !server.identity) throw new DirectMessageError('no_backup')
    const account = await openBackup({ userId, backup, phrase })
    if (!matches(account, server.identity)) throw new DirectMessageError('identity_changed')
    return registerApproved(createMessageId(), boxKeyPair(), account)
  }

  // ── Aprobar desde otro dispositivo ───────────────────────────────────────
  /** En el dispositivo nuevo: devuelve el código que hay que enseñar (QR o texto). */
  async function requestLink() {
    const code = createLinkCode(), deviceId = createMessageId(), device = boxKeyPair()
    await rpc('dm_add_device', { p_device: devicePayload(deviceId, device, { link_proof: createLinkProof({ code, userId, deviceId, boxPublicKey: device.publicKey }) }) })
    const complete = async () => {
      const server = await rpc('dm_my_keys')
      const mine = server.devices.find(item => item.id === deviceId)
      if (!mine?.link_payload) return { status: 'waiting' }
      const account = openAccountForDevice({ payload: mine.link_payload, code, userId, deviceId, device })
      if (!matches(account, server.identity)) throw new DirectMessageError('identity_changed')
      await keyStore.save(userId, recordOf(deviceId, device, account))
      await rpc('dm_finish_link', { p_device: deviceId })
      return activate(deviceId, device, account)
    }
    /** complete(): llamar al recibir el aviso `devices`. */
    return { code, deviceId, complete, cancel: () => rpc('dm_revoke_device', { p_device: deviceId }) }
  }

  /** En un dispositivo ya aprobado. Devuelve el nombre del que se acaba de aprobar. */
  async function approveLink(code) {
    const { account } = requireKeys()
    const { devices } = await rpc('dm_my_keys')
    for (const item of devices) {
      if (item.signature || item.revoked || !item.link_proof) continue
      const meta = { code, userId, deviceId: item.id, boxPublicKey: fromBase64(item.box_key, 32) }
      if (!verifyLinkProof({ proof: item.link_proof, ...meta })) continue
      await rpc('dm_approve_device', {
        p_device: item.id, p_signature: toBase64(signDevice(userId, item.id, meta.boxPublicKey, account)), p_payload: sealAccountForDevice({ ...meta, account }),
      })
      directories.delete(userId)
      await acknowledgeDevices([item.id])
      return { id: item.id, name: item.name }
    }
    throw new DirectMessageError('link_not_found', 'No hay ningún dispositivo esperando con ese código')
  }

  async function listDevices() {
    const { devices } = await rpc('dm_my_keys')
    return devices.filter(item => item.signature && !item.revoked)
      .map(item => ({ id: item.id, name: item.name, platform: item.platform, created_at: item.created_at, last_seen_at: item.last_seen_at, current: item.id === keys?.deviceId }))
  }

  const revokeDevice = async id => { await rpc('dm_revoke_device', { p_device: id }); directories.delete(userId) }

  /** Al cerrar sesión: borra las claves de aquí y retira el dispositivo. */
  async function signOutDevice() {
    const deviceId = keys?.deviceId || (await keyStore.load(userId))?.deviceId
    if (deviceId) await rpc('dm_revoke_device', { p_device: deviceId }).catch(() => {})
    await keyStore.remove(userId)
    keys = null
    directories.clear()
    plaintexts.clear()
  }

  // ── Claves de otras personas ─────────────────────────────────────────────
  async function loadDirectories(userIds, fresh = false) {
    const now = Date.now()
    const missing = [...new Set(userIds)].filter(id => fresh || !(directories.get(id)?.loadedAt > now - DIRECTORY_TTL))
    if (!missing.length) return
    const loaded = []
    for (const entry of await rpc('dm_directory', { p_users: missing })) {
      let directory
      // Claves mal firmadas: se trata como si no tuviera. No se le escribe ni se le cree nada.
      try { directory = verifyDirectory(entry) } catch (error) { if (error instanceof E2EEError) continue; throw error }
      if (entry.user_id === userId) {
        // La identidad propia no se aprende del servidor: es la de este dispositivo.
        if (directory.identityKey !== toBase64(requireKeys().account.identity.publicKey)) throw new DirectMessageError('identity_changed')
      }
      loaded.push({ ...directory, events: keyEvents(entry, directory), loadedAt: now })
    }
    const changed = loaded.filter(item => item.userId !== userId && pins[item.userId]?.current !== item.identityKey)
    if (changed.length) await updatePins(saved => {
      for (const { userId: id, identityKey } of changed) saved[id] = saved[id] ? { ...saved[id], current: identityKey } : { accepted: [identityKey], current: identityKey }
    })
    for (const directory of loaded) directories.set(directory.userId, directory)
  }

  /** Cuándo estrenó otro dispositivo ('device') o restableció sus claves ('identity'). Solo con firmas válidas. */
  function keyEvents(entry, directory) {
    const seen = new Set()
    return entry.devices.filter(item => directory.senders.has(item.id))
      .sort((a, b) => Date.parse(a.created_at) - Date.parse(b.created_at))
      .flatMap(item => {
        const kind = seen.has(item.identity_key) ? 'device' : seen.size ? 'identity' : null
        seen.add(item.identity_key)
        return kind ? [{ id: item.id, kind, at: Date.parse(item.created_at) }] : []
      })
  }
  /** Para pintarlos entre los mensajes. Usa lo ya descargado: no consulta nada. */
  const getKeyEvents = peerId => directories.get(peerId)?.events || []

  const identityAccepted = id => id === userId || !pins[id] || pins[id].accepted.includes(pins[id].current)

  async function acceptIdentity(peerId) {
    if (!pins[peerId] || identityAccepted(peerId)) return
    const { current } = pins[peerId]
    await updatePins(saved => { if (!saved[peerId].accepted.includes(current)) saved[peerId].accepted.push(current) })
    plaintexts.clear()
  }

  async function getSafetyNumber(peerId) {
    await loadDirectories([userId, peerId], true)
    const [mine, theirs] = [directories.get(userId), directories.get(peerId)]
    if (!mine || !theirs) throw new DirectMessageError('peer_without_keys')
    return safetyNumber(mine, theirs)
  }

  // ── Código de seguridad ──────────────────────────────────────────────────
  const isVerified = id => Boolean(pins[id]?.verified && pins[id].verified === pins[id].current)

  /** { digits: 12 grupos de 5 cifras, qr: texto del QR, verified } */
  async function getSecurityCode(peerId) {
    const digits = await getSafetyNumber(peerId)
    return { digits, qr: `${SAFETY_PREFIX}${digits.join('')}`, verified: isVerified(peerId) }
  }

  /** Compara el QR leído del otro móvil. true = coincide, y queda verificado. */
  async function checkSecurityCode(peerId, scanned) {
    const digits = await getSafetyNumber(peerId)
    if (scanned !== `${SAFETY_PREFIX}${digits.join('')}`) return false
    await setVerified(peerId, digits)
    return true
  }

  /** `digits`: el código que se ha comparado; null para quitar la marca. Solo se guarda en este dispositivo. */
  async function setVerified(peerId, digits) {
    const theirs = directories.get(peerId), mine = directories.get(userId)
    // Entre enseñarlo y confirmarlo podría haber cambiado.
    if (digits && (!mine || !theirs || safetyNumber(mine, theirs).join() !== digits.join())) throw new DirectMessageError('identity_changed')
    if (digits) await acceptIdentity(peerId)
    await updatePins(saved => { saved[peerId] = { ...saved[peerId], verified: digits ? theirs.identityKey : null } })
  }

  async function recipientsFor(peerId, fresh) {
    await loadDirectories([userId, peerId], fresh)
    const [mine, theirs] = [directories.get(userId), directories.get(peerId)]
    if (!theirs) throw new DirectMessageError('peer_without_keys', 'Esta persona aún no ha activado los mensajes')
    if (!mine) throw new DirectMessageError('locked')
    if (!identityAccepted(peerId)) throw new DirectMessageError('identity_changed', 'El código de seguridad de esta persona ha cambiado')
    return [...mine.recipients, ...theirs.recipients]
  }

  // ── Descifrar ────────────────────────────────────────────────────────────
  function remember(id, value) {
    plaintexts.delete(id)
    plaintexts.set(id, value)
    if (plaintexts.size > MAX_CACHED_MESSAGES) plaintexts.delete(plaintexts.keys().next().value)
    return value
  }

  function openRow(row) {
    const known = plaintexts.get(row.id)
    if (known?.revision === row.revision) return known
    // El servidor no puede devolver una versión anterior a la que ya hemos visto.
    if (known && known.revision > row.revision) return known
    const { deviceId, device, account } = requireKeys()
    const sender = directories.get(row.sender_id)?.senders.get(row.sender_device_id)
    if (!sender) throw new E2EEError('unknown_device', 'No se reconoce el dispositivo que lo envió')
    const recipient = Object.hasOwn(row.key_wraps, deviceId)
      ? { id: deviceId, secretKey: device.secretKey }
      : { id: historyRecipientId(userId), secretKey: account.history.secretKey }
    const { body, reactionKey } = decryptMessage({ message: row, conversationId: row.conversation_id, senderPublicKey: sender.publicKey, recipient })
    // Identidades antiguas de la otra persona que nunca aceptamos: se lee, pero la interfaz lo marca.
    const trusted = row.sender_id === userId
      ? sender.identityKey === toBase64(account.identity.publicKey)
      : Boolean(pins[row.sender_id]?.accepted.includes(sender.identityKey))
    return remember(row.id, { revision: row.revision, body: cleanBody(body), reactionKey, trusted })
  }

  function toMessage(row) {
    const message = {
      id: row.id, conversationId: row.conversation_id, senderId: row.sender_id, mine: row.sender_id === userId,
      createdAt: row.created_at, updatedAt: row.updated_at, editedAt: row.edited_at, deleted: Boolean(row.deleted_at),
      revision: row.revision, body: null, reactions: [], trusted: true, error: null,
    }
    if (message.deleted) { plaintexts.delete(row.id); return message }
    try {
      const { body, reactionKey, trusted, revision } = openRow(row)
      Object.assign(message, { body, trusted, revision })
      for (const reaction of row.reactions || []) {
        try {
          message.reactions.push({ userId: reaction.user_id, emoji: decryptReaction({ reaction, reactionKey, conversationId: row.conversation_id, messageId: row.id, userId: reaction.user_id }) })
        } catch { /* reacción ilegible: no se muestra */ }
      }
    } catch (error) {
      if (!(error instanceof E2EEError)) throw error
      message.error = error.code
    }
    return message
  }

  async function openRows(rows) {
    const readable = rows.filter(row => !row.deleted_at)
    await loadDirectories(readable.map(row => row.sender_id))
    // Dispositivo recién añadido: se actualiza la lista UNA vez para todos.
    const unknown = readable.filter(row => !directories.get(row.sender_id)?.senders.has(row.sender_device_id)).map(row => row.sender_id)
    if (unknown.length) await loadDirectories(unknown, true)
    return rows.map(toMessage)
  }

  const openChats = async chats => {
    const rows = chats.map(chat => chat.last_message).filter(Boolean)
    const opened = new Map((await openRows(rows)).map(message => [message.id, message]))
    return chats.map(({ last_message: last, ...chat }) => ({ ...chat, lastMessage: last ? opened.get(last.id) : null, identityChanged: chat.peer ? !identityAccepted(chat.peer.id) : false, verified: chat.peer ? isVerified(chat.peer.id) : false }))
  }

  // ── Conversaciones ───────────────────────────────────────────────────────
  const listChats = async ({ before = null, limit = 30 } = {}) => { requireKeys(); return openChats(await rpc('dm_list', { p_before: before, p_limit: limit })) }
  const openChatWith = async peerId => { requireKeys(); return (await openChats([await rpc('dm_open', { p_user: peerId })]))[0] }
  async function getChat(conversationId) {
    requireKeys()
    const chat = await rpc('dm_chat', { p_conversation: conversationId })
    return chat ? (await openChats([chat]))[0] : null
  }
  const respondRequest = async (conversationId, action) => (await openChats([await rpc('dm_respond', { p_conversation: conversationId, p_action: action })]))[0]
  const setPrefs = async (conversationId, prefs) => (await openChats([await rpc('dm_set_prefs', { p_conversation: conversationId, p_prefs: prefs })]))[0]

  /** Página de mensajes, del más reciente al más antiguo. `before`: último mensaje de la página anterior. */
  async function loadMessages(conversationId, { before = null, limit = 40 } = {}) {
    requireKeys()
    const rows = await rpc('dm_messages', { p_conversation: conversationId, p_before: before?.createdAt ?? null, p_before_id: before?.id ?? null, p_limit: limit })
    return { messages: await openRows(rows), hasMore: rows.length === limit }
  }
  const loadMessagesById = async (conversationId, ids) => { requireKeys(); return ids.length ? openRows(await rpc('dm_messages_by_id', { p_conversation: conversationId, p_ids: ids })) : [] }
  /** Lo que cambió desde `since` (el mayor updatedAt que se tenga). Para reconexiones. */
  const syncMessages = async (conversationId, since) => { requireKeys(); return openRows(await rpc('dm_sync', { p_conversation: conversationId, p_since: since })) }

  // Si alguien acaba de añadir un dispositivo, el servidor lo dice: se actualiza y se cifra otra vez.
  async function withRecipients(peerId, run) {
    try { return await run(await recipientsFor(peerId, false)) } catch (error) {
      if (error.code !== 'stale_devices') throw error
      return run(await recipientsFor(peerId, true))
    }
  }

  /**
   * `body`, siempre cifrado: { type: 'text', text } · { type: 'image', image } (de uploadImage) · { type: 'card', card, text }.
   * Todos admiten replyTo.
   * Para reintentar un envío fallido hay que pasar el mismo `id`: así nunca se duplica.
   */
  async function sendMessage({ conversationId, peerId, body, id = createMessageId() }) {
    const { deviceId, device } = requireKeys()
    const row = await withRecipients(peerId, recipients => {
      const sealed = encryptMessage({ body, conversationId, messageId: id, senderId: userId, senderDeviceId: deviceId, senderSecretKey: device.secretKey, recipients })
      return rpc('dm_send', {
        p_id: id, p_conversation: conversationId, p_device: deviceId, p_version: sealed.version,
        p_nonce: sealed.nonce, p_ciphertext: sealed.ciphertext, p_key_wraps: sealed.key_wraps,
      })
    })
    return (await openRows([row]))[0]
  }

  async function editMessage({ message, peerId, body }) {
    const { deviceId, device } = requireKeys()
    const known = plaintexts.get(message.id)
    if (!known || !message.mine) throw new DirectMessageError('not_found')
    const revision = known.revision + 1
    const row = await withRecipients(peerId, recipients => {
      const sealed = encryptMessage({
        body, conversationId: message.conversationId, messageId: message.id, senderId: userId, senderDeviceId: deviceId,
        senderSecretKey: device.secretKey, recipients, revision, reactionKey: known.reactionKey,
      })
      return rpc('dm_edit', { p_id: message.id, p_device: deviceId, p_version: sealed.version, p_revision: revision, p_nonce: sealed.nonce, p_ciphertext: sealed.ciphertext, p_key_wraps: sealed.key_wraps })
    })
    return (await openRows([row]))[0]
  }

  async function deleteMessage(id) {
    const image = plaintexts.get(id)?.body?.image
    const [message] = await openRows([await rpc('dm_delete', { p_id: id })])
    // ImgBB no deja borrar desde fuera: allí queda ruido sin clave, porque la clave se borra con el mensaje.
    if (image) [image.url, image.thumb.url].forEach(url => files.delete(url))
    return message
  }

  // ── Archivos cifrados ────────────────────────────────────────────────────
  // Se suben a ImgBB, que es público: por eso van cifrados, cada uno con su clave. El servidor de la app
  // ni siquiera sabe que el mensaje lleva una foto.
  async function uploadFile(bytes) {
    // El identificador va autenticado: no se puede hacer pasar un archivo por otro.
    const id = createMessageId()
    const { data, key } = encryptFile(bytes, id)
    const url = await upload(data)
    files.set(url, Promise.resolve(bytes))
    return { url, id, key }
  }

  /**
   * Cifra y sube una imagen. `full` y `thumb`: { bytes, width, height }, ya reducidas y SIN metadatos.
   * `preview`: miniatura diminuta (data:) que va dentro del mensaje y se ve mientras carga.
   * Devuelve lo que hay que poner en body.image.
   */
  async function uploadImage({ full, thumb, preview = null, mime = 'image/jpeg' }) {
    requireKeys()
    const [small, big] = [await uploadFile(thumb.bytes), await uploadFile(full.bytes)]
    return { ...big, width: full.width, height: full.height, mime, preview, thumb: { ...small, width: thumb.width, height: thumb.height } }
  }

  /** Bytes descifrados de un archivo { url, id, key }. Cada uno se descarga una sola vez mientras siga en memoria. */
  function loadFile({ url, id, key }) {
    let pending = files.get(url)
    if (pending) { files.delete(url) } else {
      pending = download(url).then(data => decryptFile(data, id, key))
      pending.catch(() => files.delete(url))
    }
    files.set(url, pending)
    if (files.size > MAX_CACHED_FILES) files.delete(files.keys().next().value)
    return pending
  }

  /** `emoji` null = quitar mi reacción. */
  async function reactToMessage(message, emoji) {
    const known = plaintexts.get(message.id)
    if (!known) throw new DirectMessageError('not_found')
    const sealed = emoji ? encryptReaction({ emoji, reactionKey: known.reactionKey, conversationId: message.conversationId, messageId: message.id, userId }) : null
    return (await openRows([await rpc('dm_react', { p_message: message.id, p_nonce: sealed?.nonce ?? null, p_ciphertext: sealed?.ciphertext ?? null })]))[0]
  }

  const markRead = conversationId => rpc('dm_mark_read', { p_conversation: conversationId })
  const getUnread = () => rpc('dm_unread')
  const getSettings = () => rpc('dm_get_settings')
  const saveSettings = ({ readReceipts, typingIndicator }) => rpc('dm_set_settings', { p_read_receipts: readReceipts, p_typing_indicator: typingIndicator })

  const unblock = async conversationId => (await openChats([await rpc('dm_unblock', { p_conversation: conversationId })]))[0]

  /**
   * Denuncia a la otra persona. `messages`: los que se adjuntan como prueba. Salen DESCIFRADOS de este dispositivo:
   * la interfaz tiene que haberlo avisado.
   */
  const reportChat = (conversationId, { reason, details = '', messages = [] }) => rpc('dm_report', {
    p_conversation: conversationId, p_reason: reason, p_details: details,
    p_evidence: messages.filter(message => message.body && !message.local).slice(-30).map(({ mine, createdAt, body }) => ({
      from: mine ? 'reporter' : 'reported', at: createdAt, type: body.type,
      ...(body.text ? { text: body.text.slice(0, 1500) } : {}), ...(body.image ? { image: body.image } : {}), ...(body.card ? { card: body.card } : {}),
    })),
  })

  // ── Tiempo real ──────────────────────────────────────────────────────────
  /**
   * «Escribiendo…» de un chat abierto. No pasa por la base de datos y el servidor solo deja entrar a los dos
   * miembros, con el chat aceptado y sin bloqueos. Devuelve { notify, close }.
   */
  function openTyping(conversationId, onTyping) {
    let lastSent = 0
    let hide = null
    let joined = false
    const show = active => {
      clearTimeout(hide)
      onTyping(active)
      // Si deja de escribir o se corta la conexión, desaparece solo.
      if (active) hide = setTimeout(() => onTyping(false), 6000)
    }
    const channel = client.channel(`dm:chat:${conversationId}`, { config: { private: true, broadcast: { self: false } } })
      .on('broadcast', { event: 'typing' }, ({ payload }) => { if (payload?.user_id && payload.user_id !== userId) show(Boolean(payload.active)) })
      .subscribe(status => { joined = status === 'SUBSCRIBED' })
    const send = active => { if (joined) channel.send({ type: 'broadcast', event: 'typing', payload: { user_id: userId, active } }) }
    return {
      /** Llamar en cada pulsación: como mucho sale un aviso cada 3 segundos. */
      notify(active = true) {
        if (!active) { if (lastSent) { lastSent = 0; send(false) } return }
        if (Date.now() - lastSent < 3000) return
        lastSent = Date.now()
        send(true)
      },
      /** Ha llegado un mensaje suyo: ya no está escribiendo. */
      clear: () => show(false),
      close() { clearTimeout(hide); client.removeChannel(channel) },
    }
  }

  /**
   * UNA suscripción por sesión: lista, no leídos y chat abierto. Funciona también con el dispositivo bloqueado
   * (para saber cuándo lo aprueban). `onReconnect` avisa de que hay que llamar a syncMessages().
   */
  function subscribe({ onMessage, onRead, onChat, onDevices, onReconnect } = {}) {
    let connected = false
    let queue = Promise.resolve()   // los mensajes se entregan en el orden en que llegan
    const channel = client.channel(`dm:user:${userId}`, { config: { private: true } })
      .on('broadcast', { event: 'message' }, ({ payload }) => {
        queue = queue.then(async () => { if (keys) onMessage?.((await openRows([payload]))[0]) }).catch(error => console.warn('[mensajes]', error?.code || error?.message))
      })
      .on('broadcast', { event: 'read' }, ({ payload }) => onRead?.({ conversationId: payload.conversation_id, userId: payload.user_id, at: payload.at }))
      .on('broadcast', { event: 'chat' }, ({ payload }) => onChat?.({ conversationId: payload.conversation_id }))
      .on('broadcast', { event: 'devices' }, () => { directories.delete(userId); onDevices?.() })
      .subscribe(status => {
        if (status !== 'SUBSCRIBED') return
        if (connected) onReconnect?.()
        connected = true
      })
    return () => { client.removeChannel(channel) }
  }

  return {
    createMessageId, start, resetIdentity, createRecovery, restoreFromPhrase, requestLink, approveLink, listDevices, revokeDevice, signOutDevice,
    acknowledgeDevices, acceptIdentity, getSecurityCode, checkSecurityCode, setVerified, getKeyEvents, getSafetyNumber, listChats, openChatWith, getChat, respondRequest, setPrefs, loadMessages, loadMessagesById,
    syncMessages, sendMessage, uploadImage, loadFile, editMessage, deleteMessage, reactToMessage, markRead, getUnread, getSettings, saveSettings, unblock, reportChat, openTyping, subscribe,
  }
}

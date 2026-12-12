// Cifrado de extremo a extremo de los mensajes privados.
// ARCHIVO COMPARTIDO: idéntico en src/lib/ y native/src/lib/. No sabe nada de red ni de almacenamiento.
//
// Solo compone piezas estándar (librerías noble, compatibles con libsodium):
//   · Contenido:  XChaCha20-Poly1305 (IETF) con una clave aleatoria por mensaje.
//   · Envoltorio: crypto_box (X25519 + XSalsa20-Poly1305) de dispositivo a dispositivo.
//   · Firmas:     Ed25519. La identidad de la cuenta firma sus dispositivos y su clave de historial.
//   · Copia:      Argon2id + XChaCha20-Poly1305 con una frase de 8 palabras (88 bits).
// Diseño completo: docs/direct-messages-proposal.md
import { ed25519, x25519 } from '@noble/curves/ed25519.js'
import { xchacha20poly1305 } from '@noble/ciphers/chacha.js'
import { hsalsa, secretbox } from '@noble/ciphers/salsa.js'
import { blake2b } from '@noble/hashes/blake2.js'
import { argon2idAsync } from '@noble/hashes/argon2.js'
import { wordlist } from '@scure/bip39/wordlists/spanish.js'

export const E2EE_VERSION = 1
export const RECOVERY_WORDS = 8
// Ligero a propósito: la frase la genera la app y tiene 88 bits, así que probarlas todas es inviable con cualquier
// coste. Con 19 MiB un móvil tardaba más de 10 s. Si algún día se admiten frases elegidas a mano, hay que subirlo.
// Cada copia guarda sus parámetros: las anteriores se siguen abriendo.
export const DEFAULT_KDF = Object.freeze({ alg: 'argon2id', t: 1, m: 8192, p: 1 })

const NONCE_BYTES = 24
const KEY_BYTES = 32
const LINK_BYTES = 16
const PREFIX = 'geeksphere/dm/v1/'

/** `code` permite a la interfaz distinguir los fallos sin leer el texto. */
export class E2EEError extends Error {
  constructor(code, message) {
    super(message || code)
    this.name = 'E2EEError'
    this.code = code
  }
}

// ── Aleatoriedad ───────────────────────────────────────────────────────────
// La nativa inyecta la de expo-crypto; en la web (y en Node) se usa WebCrypto. Nunca Math.random.
let fillRandom = null
export function configureRandom(getRandomValues) { fillRandom = getRandomValues }

export function randomBytes(length) {
  const out = new Uint8Array(length)
  if (fillRandom) fillRandom(out)
  else if (globalThis.crypto?.getRandomValues) globalThis.crypto.getRandomValues(out)
  else throw new E2EEError('no_random', 'No hay un generador aleatorio seguro')
  return out
}

// ── Codificación ───────────────────────────────────────────────────────────
const encoder = new TextEncoder()
const utf8 = text => encoder.encode(text)
const fromUtf8 = bytes => new TextDecoder('utf-8', { fatal: true }).decode(bytes)

const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'
const B64_VALUES = new Map([...B64].map((char, index) => [char, index]))

export function toBase64(bytes) {
  let out = ''
  for (let i = 0; i < bytes.length; i += 3) {
    const chunk = (bytes[i] << 16) | ((bytes[i + 1] ?? 0) << 8) | (bytes[i + 2] ?? 0)
    out += B64[chunk >> 18] + B64[(chunk >> 12) & 63]
      + (i + 1 < bytes.length ? B64[(chunk >> 6) & 63] : '=')
      + (i + 2 < bytes.length ? B64[chunk & 63] : '=')
  }
  return out
}

export function fromBase64(text, expectedLength) {
  if (typeof text !== 'string' || text.length % 4 !== 0) throw new E2EEError('bad_encoding')
  const body = text.replace(/={1,2}$/, '')
  const out = new Uint8Array(Math.floor(body.length * 3 / 4))
  let buffer = 0, bits = 0, at = 0
  for (const char of body) {
    const value = B64_VALUES.get(char)
    if (value === undefined) throw new E2EEError('bad_encoding')
    buffer = ((buffer << 6) | value) & 0xffffff
    bits += 6
    if (bits >= 8) { bits -= 8; out[at++] = (buffer >> bits) & 255 }
  }
  if (expectedLength !== undefined && out.length !== expectedLength) throw new E2EEError('bad_length')
  return out
}

function concat(...parts) {
  const out = new Uint8Array(parts.reduce((total, part) => total + part.length, 0))
  let at = 0
  for (const part of parts) { out.set(part, at); at += part.length }
  return out
}

/** Une campos con su longitud delante: dos listas distintas nunca producen los mismos bytes. */
function fields(label, ...values) {
  const parts = []
  for (const value of [PREFIX + label, ...values]) {
    const bytes = value instanceof Uint8Array ? value : utf8(String(value))
    const size = new Uint8Array(4)
    new DataView(size.buffer).setUint32(0, bytes.length)
    parts.push(size, bytes)
  }
  return concat(...parts)
}

function equalBytes(a, b) {
  if (a.length !== b.length) return false
  let diff = 0
  for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i]
  return diff === 0
}

// Relleno ISO/IEC 7816-4 (el de sodium_pad): el servidor solo ve el tamaño redondeado.
function pad(bytes, block = bytes.length < 4096 ? 256 : 1024) {
  const out = new Uint8Array((Math.floor(bytes.length / block) + 1) * block)
  out.set(bytes)
  out[bytes.length] = 0x80
  return out
}

function unpad(bytes) {
  let end = bytes.length - 1
  while (end >= 0 && bytes[end] === 0) end--
  if (end < 0 || bytes[end] !== 0x80) throw new E2EEError('bad_padding')
  return bytes.subarray(0, end)
}

// ── Cifrado autenticado ────────────────────────────────────────────────────
function seal(key, aad, plaintext) {
  const nonce = randomBytes(NONCE_BYTES)
  return { nonce, ciphertext: xchacha20poly1305(key, nonce, aad).encrypt(plaintext) }
}

function open(key, aad, nonce, ciphertext) {
  try { return xchacha20poly1305(key, nonce, aad).decrypt(ciphertext) } catch { throw new E2EEError('decrypt_failed', 'No se pudo descifrar') }
}

const deriveKey = (secret, label) => blake2b(fields(label), { key: secret, dkLen: KEY_BYTES })

// crypto_box: la parte cara (X25519) se calcula una vez por pareja de claves y se reutiliza.
const SIGMA = new Uint32Array([0x61707865, 0x3320646e, 0x79622d32, 0x6b206574])
const sharedKeys = new WeakMap()

function boxKey(secretKey, publicKey) {
  let cache = sharedKeys.get(secretKey)
  if (!cache) { cache = new Map(); sharedKeys.set(secretKey, cache) }
  const id = toBase64(publicKey)
  let key = cache.get(id)
  if (!key) {
    let point
    try { point = x25519.getSharedSecret(secretKey, publicKey) } catch { throw new E2EEError('bad_key') }
    // Copia alineada: hsalsa trabaja con palabras de 32 bits.
    const words = new Uint32Array(point.slice().buffer)
    const out = new Uint32Array(8)
    hsalsa(SIGMA, words, new Uint32Array(4), out)
    key = new Uint8Array(out.buffer)
    cache.set(id, key)
  }
  return key
}

/** crypto_box_easy con el nonce delante. */
export function boxSeal(plaintext, publicKey, secretKey) {
  const nonce = randomBytes(NONCE_BYTES)
  return concat(nonce, secretbox(boxKey(secretKey, publicKey), nonce).seal(plaintext))
}

export function boxOpen(sealed, publicKey, secretKey) {
  if (sealed.length < NONCE_BYTES + 16) throw new E2EEError('decrypt_failed')
  const key = boxKey(secretKey, publicKey)
  try { return secretbox(key, sealed.subarray(0, NONCE_BYTES)).open(sealed.subarray(NONCE_BYTES)) } catch { throw new E2EEError('decrypt_failed', 'No se pudo descifrar') }
}

// ── Claves ─────────────────────────────────────────────────────────────────
export function boxKeyPair(secretKey = randomBytes(KEY_BYTES)) {
  return { secretKey, publicKey: x25519.getPublicKey(secretKey) }
}

export function signKeyPair(secretKey = randomBytes(KEY_BYTES)) {
  return { secretKey, publicKey: ed25519.getPublicKey(secretKey) }
}

/** Claves de la cuenta: identidad (firma) e historial (recibe copia de cada clave de mensaje). */
export function createAccountKeys() {
  return { identity: signKeyPair(), history: boxKeyPair() }
}

const historyStatement = (userId, historyKey) => fields('history-key', userId, historyKey)
const deviceStatement = (userId, deviceId, boxPublicKey) => fields('device-key', userId, deviceId, boxPublicKey)

function verifySignature(signature, statement, identityKey) {
  // zip215: false = verificación estricta (RFC 8032).
  try { return ed25519.verify(signature, statement, identityKey, { zip215: false }) } catch { return false }
}

export const signHistoryKey = (userId, account) =>
  ed25519.sign(historyStatement(userId, account.history.publicKey), account.identity.secretKey)

export const signDevice = (userId, deviceId, boxPublicKey, account) =>
  ed25519.sign(deviceStatement(userId, deviceId, boxPublicKey), account.identity.secretKey)

export const historyRecipientId = userId => `history:${userId}`

/**
 * Comprueba lo que publica el servidor sobre una persona. Lo que no esté firmado se descarta.
 * `entry`: { user_id, identity_key, history_key, history_signature, devices: [{ id, box_key, signature, identity_key, revoked }] } en base64.
 * Devuelve:
 *   · recipients: a quién hay que envolver la clave de un mensaje nuevo.
 *   · senders: Map(id de dispositivo → { publicKey, identityKey }), también los retirados, para leer lo antiguo.
 */
export function verifyDirectory(entry) {
  const userId = entry.user_id
  const identityKey = fromBase64(entry.identity_key, KEY_BYTES)
  const historyKey = fromBase64(entry.history_key, KEY_BYTES)
  if (!verifySignature(fromBase64(entry.history_signature, 64), historyStatement(userId, historyKey), identityKey)) {
    throw new E2EEError('bad_identity', 'Las claves de esta persona no son válidas')
  }
  const recipients = [{ id: historyRecipientId(userId), publicKey: historyKey }]
  const senders = new Map()
  for (const device of entry.devices || []) {
    try {
      const publicKey = fromBase64(device.box_key, KEY_BYTES)
      const signer = fromBase64(device.identity_key, KEY_BYTES)
      if (!verifySignature(fromBase64(device.signature, 64), deviceStatement(userId, device.id, publicKey), signer)) continue
      senders.set(device.id, { publicKey, identityKey: device.identity_key })
      if (!device.revoked && equalBytes(signer, identityKey)) recipients.push({ id: device.id, publicKey })
    } catch { /* clave mal formada: se ignora ese dispositivo */ }
  }
  return { userId, identityKey: entry.identity_key, recipients, senders }
}

// ── Mensajes ───────────────────────────────────────────────────────────────
// Lo que el servidor guarda en claro va autenticado: no puede mover un mensaje a otro chat,
// cambiarle el autor ni hacer pasar una edición antigua por nueva.
const messageAad = meta => fields('message', meta.version, meta.conversationId, meta.messageId, meta.senderId, meta.senderDeviceId, meta.revision)

// El envoltorio lleva también un resumen del mensaje cifrado: quien conozca la clave
// no puede fabricar otro contenido para el resto de destinatarios.
const messageDigest = (aad, nonce, ciphertext) => blake2b(fields('commit', aad, nonce, ciphertext), { dkLen: 32 })

/**
 * `body`: objeto JSON con el contenido. `recipients`: los de verifyDirectory() de los dos participantes.
 * `reactionKey`: al editar hay que pasar la del mensaje original, para que sus reacciones se sigan leyendo.
 */
export function encryptMessage({ body, conversationId, messageId, senderId, senderDeviceId, senderSecretKey, recipients, revision = 1, reactionKey = randomBytes(KEY_BYTES) }) {
  if (!recipients?.length) throw new E2EEError('no_recipients')
  const key = randomBytes(KEY_BYTES)
  const aad = messageAad({ version: E2EE_VERSION, conversationId, messageId, senderId, senderDeviceId, revision })
  const { nonce, ciphertext } = seal(key, aad, pad(utf8(JSON.stringify({ body, rk: toBase64(reactionKey) }))))
  const wrapped = concat(key, messageDigest(aad, nonce, ciphertext))
  const keyWraps = {}
  for (const recipient of recipients) keyWraps[recipient.id] = toBase64(boxSeal(wrapped, recipient.publicKey, senderSecretKey))
  return { version: E2EE_VERSION, revision, nonce: toBase64(nonce), ciphertext: toBase64(ciphertext), key_wraps: keyWraps, reactionKey }
}

/**
 * `message`: fila del servidor. `senderPublicKey`: la del dispositivo emisor, ya verificada.
 * `recipient`: { id, secretKey } propio (este dispositivo o la clave de historial).
 */
export function decryptMessage({ message, conversationId, senderPublicKey, recipient }) {
  if (message.version !== E2EE_VERSION) throw new E2EEError('unsupported_version', 'Actualiza la app para leer este mensaje')
  const wrap = Object.hasOwn(message.key_wraps || {}, recipient.id) ? message.key_wraps[recipient.id] : null
  if (!wrap) throw new E2EEError('no_key', 'Este mensaje no se cifró para este dispositivo')
  // Si el envoltorio no se abre, se cifró para otra clave (por ejemplo, la de antes de restablecer la identidad).
  // «decrypt_failed» queda para lo que sí era para nosotros pero se ha alterado.
  let wrapped
  try { wrapped = boxOpen(fromBase64(wrap), senderPublicKey, recipient.secretKey) } catch { throw new E2EEError('no_key', 'Este mensaje no se cifró para este dispositivo') }
  if (wrapped.length !== 64) throw new E2EEError('decrypt_failed')
  const aad = messageAad({
    version: message.version, conversationId, messageId: message.id,
    senderId: message.sender_id, senderDeviceId: message.sender_device_id, revision: message.revision,
  })
  const nonce = fromBase64(message.nonce, NONCE_BYTES)
  const ciphertext = fromBase64(message.ciphertext)
  if (!equalBytes(wrapped.subarray(32), messageDigest(aad, nonce, ciphertext))) throw new E2EEError('decrypt_failed', 'El mensaje ha sido alterado')
  const { body, rk } = JSON.parse(fromUtf8(unpad(open(wrapped.slice(0, 32), aad, nonce, ciphertext))))
  return { body, reactionKey: fromBase64(rk, KEY_BYTES) }
}

// ── Reacciones ─────────────────────────────────────────────────────────────
const reactionAad = ({ conversationId, messageId, userId }) => fields('reaction', conversationId, messageId, userId)

export function encryptReaction({ emoji, reactionKey, ...meta }) {
  const { nonce, ciphertext } = seal(deriveKey(reactionKey, 'reaction-key'), reactionAad(meta), pad(utf8(emoji), 64))
  return { nonce: toBase64(nonce), ciphertext: toBase64(ciphertext) }
}

export function decryptReaction({ reaction, reactionKey, ...meta }) {
  return fromUtf8(unpad(open(deriveKey(reactionKey, 'reaction-key'), reactionAad(meta), fromBase64(reaction.nonce, NONCE_BYTES), fromBase64(reaction.ciphertext))))
}

// ── Archivos (imágenes y miniaturas) ───────────────────────────────────────
/** `path`: identificador del archivo. Va autenticado: no se puede cambiar una imagen por otra. */
export function encryptFile(bytes, path) {
  const key = randomBytes(KEY_BYTES)
  const { nonce, ciphertext } = seal(key, fields('file', path), bytes)
  return { data: concat(nonce, ciphertext), key: toBase64(key) }
}

export function decryptFile(data, path, key) {
  return open(fromBase64(key, KEY_BYTES), fields('file', path), data.subarray(0, NONCE_BYTES), data.subarray(NONCE_BYTES))
}

// ── Claves de la cuenta: serializar y comprobar ────────────────────────────
const packAccount = account => utf8(JSON.stringify({ identity: toBase64(account.identity.secretKey), history: toBase64(account.history.secretKey) }))

function unpackAccount(bytes) {
  const data = JSON.parse(fromUtf8(bytes))
  return accountFromSecrets(data.identity, data.history)
}

export function accountFromSecrets(identity, history) {
  return { identity: signKeyPair(fromBase64(identity, KEY_BYTES)), history: boxKeyPair(fromBase64(history, KEY_BYTES)) }
}

// ── Copia de seguridad con frase ───────────────────────────────────────────
const plain = text => text.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
const WORDS = wordlist.map(word => word.normalize('NFC'))
const WORD_SET = new Set(WORDS.map(plain))

/** 8 palabras de una lista de 2048: 88 bits. 2048 divide a 65536, así que no hay sesgo. */
export function createRecoveryPhrase() {
  const bytes = randomBytes(RECOVERY_WORDS * 2)
  return Array.from({ length: RECOVERY_WORDS }, (_, i) => WORDS[((bytes[i * 2] << 8) | bytes[i * 2 + 1]) % 2048]).join(' ')
}

/** Da igual cómo se escriba: mayúsculas, acentos, comas o espacios de más. */
export function normalizePhrase(phrase) {
  const words = plain(String(phrase || '')).split(/[^a-z]+/).filter(Boolean)
  const unknown = words.filter(word => !WORD_SET.has(word))
  return { text: words.join(' '), unknown, valid: words.length === RECOVERY_WORDS && !unknown.length }
}

async function phraseKey(phrase, salt, kdf) {
  const normalized = normalizePhrase(phrase)
  if (!normalized.valid) throw new E2EEError('bad_phrase', 'La frase no es correcta')
  // Los parámetros llegan del servidor: con límites, para que no pueda bloquear el dispositivo.
  const ok = kdf?.alg === 'argon2id' && [kdf.t, kdf.m, kdf.p].every(Number.isInteger)
    && kdf.t >= 1 && kdf.t <= 10 && kdf.m >= 8192 && kdf.m <= 262144 && kdf.p === 1
  if (!ok) throw new E2EEError('bad_kdf')
  return argon2idAsync(utf8(normalized.text), salt, { t: kdf.t, m: kdf.m, p: kdf.p, dkLen: KEY_BYTES, asyncTick: 16 })
}

const backupAad = (userId, kdf, salt) => fields('backup', userId, kdf.alg, kdf.t, kdf.m, kdf.p, salt)

export async function createBackup({ userId, account, phrase, kdf = DEFAULT_KDF }) {
  const salt = randomBytes(16)
  const { nonce, ciphertext } = seal(await phraseKey(phrase, salt, kdf), backupAad(userId, kdf, salt), packAccount(account))
  return { kdf: { ...kdf }, salt: toBase64(salt), nonce: toBase64(nonce), ciphertext: toBase64(ciphertext) }
}

export async function openBackup({ userId, backup, phrase }) {
  const salt = fromBase64(backup.salt, 16)
  const key = await phraseKey(phrase, salt, backup.kdf)
  try {
    return unpackAccount(open(key, backupAad(userId, backup.kdf, salt), fromBase64(backup.nonce, NONCE_BYTES), fromBase64(backup.ciphertext)))
  } catch { throw new E2EEError('bad_phrase', 'La frase no es correcta') }
}

// ── Aprobar un dispositivo desde otro ──────────────────────────────────────
// El dispositivo nuevo muestra un secreto de 128 bits (QR o código) que NUNCA pasa por el servidor.
// Con él, quien aprueba comprueba que la clave publicada es la auténtica, y el nuevo comprueba
// que las claves de la cuenta vienen de quien leyó el código, no del servidor.
const B32 = '0123456789ABCDEFGHJKMNPQRSTVWXYZ'

/** 26 caracteres sin I, L, O ni U, en grupos: se puede dictar o escribir. */
export function createLinkCode() {
  const bytes = randomBytes(LINK_BYTES)
  let out = '', buffer = 0, bits = 0
  for (const byte of bytes) {
    buffer = ((buffer << 8) | byte) & 0xffff
    bits += 8
    while (bits >= 5) { bits -= 5; out += B32[(buffer >> bits) & 31] }
  }
  out += B32[(buffer << (5 - bits)) & 31]
  return out.match(/.{1,5}/g).join('-')
}

function linkSecret(code) {
  const text = String(code || '').toUpperCase().replace(/[^0-9A-Z]/g, '').replace(/O/g, '0').replace(/[IL]/g, '1')
  if (text.length !== 26) throw new E2EEError('bad_link_code', 'El código no es correcto')
  const out = new Uint8Array(LINK_BYTES)
  let buffer = 0, bits = 0, at = 0
  for (const char of text) {
    const value = B32.indexOf(char)
    if (value < 0) throw new E2EEError('bad_link_code', 'El código no es correcto')
    buffer = ((buffer << 5) | value) & 0xffff
    bits += 5
    if (bits >= 8 && at < LINK_BYTES) { bits -= 8; out[at++] = (buffer >> bits) & 255 }
  }
  return out
}

export function createLinkProof({ code, userId, deviceId, boxPublicKey }) {
  return toBase64(blake2b(deviceStatement(userId, deviceId, boxPublicKey), { key: deriveKey(linkSecret(code), 'link-proof'), dkLen: 32 }))
}

export function verifyLinkProof({ proof, ...meta }) {
  const expected = fromBase64(createLinkProof(meta), 32)
  try { return equalBytes(fromBase64(proof, 32), expected) } catch { return false }
}

const linkAad = (userId, deviceId, boxPublicKey) => fields('link', userId, deviceId, boxPublicKey)

/** Doble capa: hace falta el código Y la clave privada del dispositivo nuevo. */
export function sealAccountForDevice({ code, userId, deviceId, boxPublicKey, account }) {
  const { nonce, ciphertext } = seal(deriveKey(linkSecret(code), 'link-seal'), linkAad(userId, deviceId, boxPublicKey), packAccount(account))
  const ephemeral = boxKeyPair()
  return toBase64(concat(ephemeral.publicKey, boxSeal(concat(nonce, ciphertext), boxPublicKey, ephemeral.secretKey)))
}

export function openAccountForDevice({ payload, code, userId, deviceId, device }) {
  const bytes = fromBase64(payload)
  const inner = boxOpen(bytes.subarray(KEY_BYTES), bytes.slice(0, KEY_BYTES), device.secretKey)
  return unpackAccount(open(deriveKey(linkSecret(code), 'link-seal'), linkAad(userId, deviceId, device.publicKey), inner.subarray(0, NONCE_BYTES), inner.subarray(NONCE_BYTES)))
}

// ── Código de seguridad ────────────────────────────────────────────────────
function fingerprint(userId, identityKey) {
  const hash = blake2b(fields('safety-number', userId, fromBase64(identityKey, KEY_BYTES)), { dkLen: 30 })
  return Array.from({ length: 6 }, (_, i) => {
    let value = 0
    for (let j = 0; j < 5; j++) value = value * 256 + hash[i * 5 + j]
    return String(value % 100000).padStart(5, '0')
  })
}

/** 12 grupos de 5 cifras, iguales en los dos lados del chat. */
export function safetyNumber(a, b) {
  return [a, b].map(person => fingerprint(person.userId, person.identityKey).join(' ')).sort().join(' ').split(' ')
}

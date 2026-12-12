import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { test } from 'node:test'
import sodiumModule from 'libsodium-wrappers-sumo'
import * as e2ee from '../src/lib/e2ee.js'

await sodiumModule.ready
const sodium = sodiumModule
const b64 = e2ee.toBase64
const code = expected => error => { assert.equal(error.code, expected); return true }

// Una persona con sus dispositivos, y lo que el servidor publicaría de ella.
function person(devices = 1) {
  const userId = randomUUID()
  const account = e2ee.createAccountKeys()
  const list = Array.from({ length: devices }, () => ({ id: randomUUID(), ...e2ee.boxKeyPair() }))
  const identity = b64(account.identity.publicKey)
  const entry = {
    user_id: userId, identity_key: identity, history_key: b64(account.history.publicKey),
    history_signature: b64(e2ee.signHistoryKey(userId, account)),
    devices: list.map(device => ({
      id: device.id, box_key: b64(device.publicKey), identity_key: identity, revoked: false,
      signature: b64(e2ee.signDevice(userId, device.id, device.publicKey, account)),
    })),
  }
  return { userId, account, devices: list, entry }
}

function exchange({ ana = person(2), luis = person(2), body = { text: 'Hola 👋 ñandú' }, ...extra } = {}) {
  const conversationId = randomUUID(), messageId = randomUUID()
  const [anaKeys, luisKeys] = [e2ee.verifyDirectory(ana.entry), e2ee.verifyDirectory(luis.entry)]
  const sealed = e2ee.encryptMessage({
    body, conversationId, messageId, senderId: ana.userId, senderDeviceId: ana.devices[0].id,
    senderSecretKey: ana.devices[0].secretKey, recipients: [...anaKeys.recipients, ...luisKeys.recipients], ...extra,
  })
  const message = { id: messageId, sender_id: ana.userId, sender_device_id: ana.devices[0].id, ...sealed }
  const read = (recipient, changes = {}, chat = conversationId, senderPublicKey = ana.devices[0].publicKey) =>
    e2ee.decryptMessage({ message: { ...message, ...changes }, conversationId: chat, senderPublicKey, recipient })
  return { ana, luis, conversationId, message, read, sealed }
}

const flip = text => { const bytes = e2ee.fromBase64(text); bytes[bytes.length >> 1] ^= 1; return b64(bytes) }

test('base64 ida y vuelta', () => {
  for (let size = 0; size < 70; size++) {
    const bytes = e2ee.randomBytes(size)
    assert.equal(b64(bytes), Buffer.from(bytes).toString('base64'))
    assert.deepEqual(e2ee.fromBase64(b64(bytes)), bytes)
  }
  assert.throws(() => e2ee.fromBase64('a*aa'), code('bad_encoding'))
})

test('compatibilidad con libsodium', async t => {
  await t.test('claves X25519 y Ed25519', () => {
    const seed = e2ee.randomBytes(32)
    assert.deepEqual(e2ee.boxKeyPair(seed).publicKey, sodium.crypto_scalarmult_base(seed))
    assert.deepEqual(e2ee.signKeyPair(seed).publicKey, sodium.crypto_sign_seed_keypair(seed).publicKey)
  })
  await t.test('crypto_box en los dos sentidos', () => {
    const a = e2ee.boxKeyPair(), b = e2ee.boxKeyPair(), text = e2ee.randomBytes(64)
    const sealed = e2ee.boxSeal(text, b.publicKey, a.secretKey)
    assert.deepEqual(sodium.crypto_box_open_easy(sealed.slice(24), sealed.slice(0, 24), a.publicKey, b.secretKey), text)
    const nonce = e2ee.randomBytes(24)
    const theirs = sodium.crypto_box_easy(text, nonce, a.publicKey, b.secretKey)
    assert.deepEqual(e2ee.boxOpen(new Uint8Array([...nonce, ...theirs]), b.publicKey, a.secretKey), text)
  })
  await t.test('XChaCha20-Poly1305 de los archivos', () => {
    const bytes = e2ee.randomBytes(5000), path = 'chat/foto'
    const { data, key } = e2ee.encryptFile(bytes, path)
    const label = Buffer.from('geeksphere/dm/v1/file'), name = Buffer.from(path)
    const size = n => { const out = Buffer.alloc(4); out.writeUInt32BE(n); return out }
    const aad = new Uint8Array(Buffer.concat([size(label.length), label, size(name.length), name]))
    assert.deepEqual(sodium.crypto_aead_xchacha20poly1305_ietf_decrypt(null, data.slice(24), aad, data.slice(0, 24), e2ee.fromBase64(key)), bytes)
  })
  await t.test('firma Ed25519', () => {
    const ana = person()
    const size = n => { const out = Buffer.alloc(4); out.writeUInt32BE(n); return out }
    const parts = ['geeksphere/dm/v1/history-key', ana.userId, ana.account.history.publicKey].map(value => Buffer.from(value))
    const statement = new Uint8Array(Buffer.concat(parts.flatMap(part => [size(part.length), part])))
    assert.ok(sodium.crypto_sign_verify_detached(e2ee.fromBase64(ana.entry.history_signature), statement, ana.account.identity.publicKey))
  })
  await t.test('Argon2id abre una copia con la clave calculada por libsodium', async () => {
    const ana = person(), phrase = e2ee.createRecoveryPhrase()
    const backup = await e2ee.createBackup({ userId: ana.userId, account: ana.account, phrase })
    const salt = e2ee.fromBase64(backup.salt)
    const key = sodium.crypto_pwhash(32, e2ee.normalizePhrase(phrase).text, salt, 1, 8192 * 1024, sodium.crypto_pwhash_ALG_ARGON2ID13)
    const size = n => { const out = Buffer.alloc(4); out.writeUInt32BE(n); return out }
    const parts = ['geeksphere/dm/v1/backup', ana.userId, 'argon2id', '1', '8192', '1', salt].map(value => Buffer.from(value))
    const aad = new Uint8Array(Buffer.concat(parts.flatMap(part => [size(part.length), part])))
    const opened = JSON.parse(Buffer.from(sodium.crypto_aead_xchacha20poly1305_ietf_decrypt(null, e2ee.fromBase64(backup.ciphertext), aad, e2ee.fromBase64(backup.nonce), key)).toString())
    assert.equal(opened.identity, b64(ana.account.identity.secretKey))
  })
})

test('todos los dispositivos de los dos leen el mensaje, y también las claves de historial', () => {
  const { ana, luis, read, message } = exchange()
  assert.equal(Object.keys(message.key_wraps).length, 6)
  for (const who of [ana, luis]) {
    for (const device of who.devices) assert.equal(read(device).body.text, 'Hola 👋 ñandú')
    assert.equal(read({ id: e2ee.historyRecipientId(who.userId), secretKey: who.account.history.secretKey }).body.text, 'Hola 👋 ñandú')
  }
})

test('clave equivocada o dispositivo ajeno', () => {
  const { luis, read } = exchange()
  const stranger = e2ee.boxKeyPair()
  assert.throws(() => read({ id: luis.devices[0].id, secretKey: stranger.secretKey }), code('no_key'))
  assert.throws(() => read({ id: randomUUID(), secretKey: stranger.secretKey }), code('no_key'))
  assert.throws(() => read(luis.devices[0], {}, undefined, stranger.publicKey), code('no_key'))
})

test('cualquier manipulación se detecta', () => {
  const { luis, read, message } = exchange()
  const device = luis.devices[0]
  const changes = {
    contenido: { ciphertext: flip(message.ciphertext) },
    nonce: { nonce: flip(message.nonce) },
    autor: { sender_id: randomUUID() },
    dispositivo: { sender_device_id: randomUUID() },
    id: { id: randomUUID() },
    revisión: { revision: 2 },
  }
  for (const [name, change] of Object.entries(changes)) assert.throws(() => read(device, change), code('decrypt_failed'), name)
  assert.throws(() => read(device, { key_wraps: { [device.id]: flip(message.key_wraps[device.id]) } }), code('no_key'), 'envoltorio')
  assert.throws(() => read(device, {}, randomUUID()), code('decrypt_failed'), 'movido a otro chat')
  assert.throws(() => read(device, { version: 9 }), code('unsupported_version'))
})

test('el servidor no puede colar un dispositivo ni una identidad', () => {
  const ana = person(), attacker = person()
  const fake = { ...attacker.entry.devices[0] }
  const directory = e2ee.verifyDirectory({ ...ana.entry, devices: [...ana.entry.devices, fake, { ...fake, identity_key: ana.entry.identity_key }] })
  assert.deepEqual(directory.recipients.map(item => item.id), [e2ee.historyRecipientId(ana.userId), ana.devices[0].id])
  assert.equal(directory.senders.has(fake.id), false)
  // Firmado de verdad, pero por otra identidad: no recibe mensajes nuevos.
  const id = randomUUID(), keys = e2ee.boxKeyPair()
  const foreign = { id, box_key: b64(keys.publicKey), identity_key: attacker.entry.identity_key, signature: b64(e2ee.signDevice(ana.userId, id, keys.publicKey, attacker.account)) }
  const second = e2ee.verifyDirectory({ ...ana.entry, devices: [foreign] })
  assert.equal(second.recipients.length, 1)
  assert.equal(second.senders.get(id).identityKey, attacker.entry.identity_key)
  assert.throws(() => e2ee.verifyDirectory({ ...ana.entry, history_key: attacker.entry.history_key }), code('bad_identity'))
  assert.throws(() => e2ee.verifyDirectory({ ...ana.entry, user_id: randomUUID() }), code('bad_identity'))
})

test('un dispositivo retirado no recibe mensajes nuevos, pero se leen los suyos', () => {
  const ana = person(2)
  ana.entry.devices[1].revoked = true
  const directory = e2ee.verifyDirectory(ana.entry)
  assert.equal(directory.recipients.some(item => item.id === ana.devices[1].id), false)
  assert.ok(directory.senders.has(ana.devices[1].id))
})

test('el tamaño cifrado no revela la longitud exacta', () => {
  assert.equal(exchange({ body: { text: 'a' } }).message.ciphertext.length, exchange({ body: { text: 'a'.repeat(120) } }).message.ciphertext.length)
  for (const size of [0, 180, 255, 256, 257, 4095, 4096, 9000]) {
    const { luis, read } = exchange({ body: { text: 'x'.repeat(size) } })
    assert.equal(read(luis.devices[0]).body.text.length, size)
  }
})

test('reacciones: se leen tras editar, y no se pueden mover ni atribuir a otro', () => {
  const first = exchange()
  const meta = { conversationId: first.conversationId, messageId: first.message.id, userId: first.luis.userId }
  const reaction = e2ee.encryptReaction({ emoji: '❤️‍🔥', reactionKey: first.read(first.luis.devices[0]).reactionKey, ...meta })
  const edited = exchange({ ana: first.ana, luis: first.luis, revision: 2, reactionKey: first.sealed.reactionKey })
  const { reactionKey } = edited.read(first.ana.devices[1])
  assert.equal(e2ee.decryptReaction({ reaction, reactionKey, ...meta }), '❤️‍🔥')
  assert.throws(() => e2ee.decryptReaction({ reaction, reactionKey, ...meta, userId: first.ana.userId }), code('decrypt_failed'))
  assert.throws(() => e2ee.decryptReaction({ reaction, reactionKey, ...meta, messageId: randomUUID() }), code('decrypt_failed'))
})

test('archivos: clave, ruta o bytes equivocados fallan', () => {
  const bytes = e2ee.randomBytes(2048)
  const { data, key } = e2ee.encryptFile(bytes, 'a/1')
  assert.deepEqual(e2ee.decryptFile(data, 'a/1', key), bytes)
  assert.throws(() => e2ee.decryptFile(data, 'a/2', key), code('decrypt_failed'))
  assert.throws(() => e2ee.decryptFile(data, 'a/1', b64(e2ee.randomBytes(32))), code('decrypt_failed'))
  data[100] ^= 1
  assert.throws(() => e2ee.decryptFile(data, 'a/1', key), code('decrypt_failed'))
})

test('copia de seguridad con frase', async () => {
  const ana = person(), phrase = e2ee.createRecoveryPhrase()
  assert.equal(phrase.split(' ').length, 8)
  const backup = await e2ee.createBackup({ userId: ana.userId, account: ana.account, phrase })
  const sloppy = `  ${phrase.normalize('NFD').toUpperCase().split(' ').join(',  ')} `
  const restored = await e2ee.openBackup({ userId: ana.userId, backup, phrase: sloppy })
  assert.deepEqual(restored.identity.publicKey, ana.account.identity.publicKey)
  assert.deepEqual(restored.history.secretKey, ana.account.history.secretKey)
  const open = changes => e2ee.openBackup({ userId: ana.userId, backup, phrase, ...changes })
  await assert.rejects(open({ phrase: e2ee.createRecoveryPhrase() }), code('bad_phrase'))
  await assert.rejects(open({ phrase: 'hola' }), code('bad_phrase'))
  await assert.rejects(open({ userId: randomUUID() }), code('bad_phrase'))
  await assert.rejects(open({ backup: { ...backup, kdf: { ...backup.kdf, m: 2 ** 30 } } }), code('bad_kdf'))
  assert.deepEqual(e2ee.normalizePhrase('zzzz').unknown, ['zzzz'])
})

test('las copias creadas con parámetros anteriores se siguen abriendo', async () => {
  const ana = person(), phrase = e2ee.createRecoveryPhrase()
  const backup = await e2ee.createBackup({ userId: ana.userId, account: ana.account, phrase, kdf: { alg: 'argon2id', t: 2, m: 19456, p: 1 } })
  assert.deepEqual((await e2ee.openBackup({ userId: ana.userId, backup, phrase })).history.secretKey, ana.account.history.secretKey)
})

test('aprobar un dispositivo: sin el código, ni el servidor ni nadie lo consigue', () => {
  const ana = person(), device = { id: randomUUID(), ...e2ee.boxKeyPair() }
  const linkCode = e2ee.createLinkCode()
  assert.match(linkCode, /^([0-9A-Z]{5}-){5}[0-9A-Z]$/)
  const meta = { userId: ana.userId, deviceId: device.id, boxPublicKey: device.publicKey }
  const proof = e2ee.createLinkProof({ code: linkCode, ...meta })
  assert.ok(e2ee.verifyLinkProof({ proof, code: linkCode.toLowerCase().replaceAll('-', ' '), ...meta }))
  assert.equal(e2ee.verifyLinkProof({ proof, code: linkCode, ...meta, boxPublicKey: e2ee.boxKeyPair().publicKey }), false)
  assert.equal(e2ee.verifyLinkProof({ proof, code: e2ee.createLinkCode(), ...meta }), false)
  assert.throws(() => e2ee.verifyLinkProof({ proof, code: '123', ...meta }), code('bad_link_code'))
  const payload = e2ee.sealAccountForDevice({ code: linkCode, ...meta, account: ana.account })
  const open = changes => e2ee.openAccountForDevice({ payload, code: linkCode, userId: ana.userId, deviceId: device.id, device, ...changes })
  assert.deepEqual(open().history.secretKey, ana.account.history.secretKey)
  assert.throws(() => open({ code: e2ee.createLinkCode() }), code('decrypt_failed'))
  assert.throws(() => open({ device: e2ee.boxKeyPair() }), code('decrypt_failed'))
})

test('código de seguridad: igual en los dos lados y distinto si cambia una identidad', () => {
  const [ana, luis, other] = [person(), person(), person()].map(({ entry }) => ({ userId: entry.user_id, identityKey: entry.identity_key }))
  const number = e2ee.safetyNumber(ana, luis)
  assert.equal(number.length, 12)
  assert.ok(number.every(group => /^\d{5}$/.test(group)))
  assert.deepEqual(number, e2ee.safetyNumber(luis, ana))
  assert.notDeepEqual(number, e2ee.safetyNumber(ana, { ...luis, identityKey: other.identityKey }))
})

test('sin aleatoriedad segura no se cifra', () => {
  e2ee.configureRandom(() => { throw new Error('sin entropía') })
  try { assert.throws(() => e2ee.createAccountKeys(), /entropía/) } finally { e2ee.configureRandom(null) }
})

// Claves de los mensajes privados en el navegador (solo web; la nativa usa expo-secure-store).
// Se guardan en IndexedDB cifradas con una clave AES-GCM de WebCrypto NO extraíble: copiar los
// datos del navegador no basta para leerlas.
const DB_NAME = 'geeksphere-messages'
const STORE = 'keys'
const WRAP_KEY = 'wrap-key'

let database = null

function openDatabase() {
  if (!database) {
    database = new Promise((resolve, reject) => {
      const request = indexedDB.open(DB_NAME, 1)
      request.onupgradeneeded = () => request.result.createObjectStore(STORE)
      request.onsuccess = () => {
        // Si otra pestaña borra o actualiza la base de datos, se vuelve a abrir en el próximo uso.
        request.result.onversionchange = () => { request.result.close(); database = null }
        request.result.onclose = () => { database = null }
        resolve(request.result)
      }
      request.onerror = () => { database = null; reject(request.error) }
    })
  }
  return database
}

async function run(mode, operation) {
  const db = await openDatabase()
  return new Promise((resolve, reject) => {
    const transaction = db.transaction(STORE, mode)
    const request = operation(transaction.objectStore(STORE))
    transaction.oncomplete = () => resolve(request.result)
    transaction.onerror = transaction.onabort = () => reject(transaction.error)
  })
}

const read = key => run('readonly', store => store.get(key))
const write = (key, value) => run('readwrite', store => store.put(value, key))

async function wrapKey() {
  const existing = await read(WRAP_KEY)
  if (existing) return existing
  const created = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt'])
  // add() falla si otra pestaña se adelantó: entonces vale la suya.
  await run('readwrite', store => store.add(created, WRAP_KEY)).catch(() => {})
  return read(WRAP_KEY)
}

async function loadSealed(key) {
  const stored = await read(key)
  if (!stored) return null
  const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: stored.iv, additionalData: new TextEncoder().encode(key) }, await wrapKey(), stored.data)
  return JSON.parse(new TextDecoder().decode(plain))
}

async function saveSealed(key, value) {
  const iv = crypto.getRandomValues(new Uint8Array(12))
  const data = await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: new TextEncoder().encode(key) }, await wrapKey(), new TextEncoder().encode(JSON.stringify(value)))
  await write(key, { iv, data })
}

export const webKeyStore = {
  load: userId => loadSealed(`account:${userId}`),
  async save(userId, record) {
    await saveSealed(`account:${userId}`, record)
    // Pide al navegador que no borre estos datos si le falta espacio.
    navigator.storage?.persist?.().catch(() => {})
  },
  remove: userId => run('readwrite', store => store.delete(`account:${userId}`)),
  loadPins: userId => loadSealed(`pins:${userId}`),
  savePins: (userId, pins) => saveSealed(`pins:${userId}`, pins),
  lock: (userId, task) => (navigator.locks ? navigator.locks.request(`geeksphere-messages-${userId}`, task) : task()),
}

/** Nombre que verán tus otros dispositivos: «Chrome en Windows». */
export function browserName() {
  const agent = navigator.userAgent
  const browser = /Edg\//.test(agent) ? 'Edge' : /OPR\//.test(agent) ? 'Opera' : /Firefox\//.test(agent) ? 'Firefox' : /Chrome\//.test(agent) ? 'Chrome' : /Safari\//.test(agent) ? 'Safari' : 'Navegador'
  const system = /Android/.test(agent) ? 'Android' : /iPhone|iPad/.test(agent) ? 'iOS' : /Windows/.test(agent) ? 'Windows' : /Mac OS/.test(agent) ? 'Mac' : /Linux/.test(agent) ? 'Linux' : ''
  return system ? `${browser} en ${system}` : browser
}

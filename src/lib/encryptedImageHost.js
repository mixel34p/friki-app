// Aloja en ImgBB los archivos cifrados de los mensajes privados.
// ARCHIVO COMPARTIDO: idéntico en src/lib/ y native/src/lib/.
//
// ImgBB es público y solo admite imágenes. Aquí llegan bytes YA cifrados, que se guardan como los píxeles
// de un PNG: quien abra el enlace solo ve ruido. La clave y el enlace viajan dentro del mensaje cifrado.
const API = 'https://api.imgbb.com/1/upload'
// La misma clave que ya usan Compartir y Espacios. Va en la app, así que no es secreta.
const API_KEY = 'a7c9631cb58a81b0d9ab44fc840ff646'

export const isHostedImage = url => typeof url === 'string' && /^https:\/\/i\.ibb\.co\/[\w-]+\/[\w.-]+\.png$/.test(url)

const SIGNATURE = [137, 80, 78, 71, 13, 10, 26, 10]
const CRC = Uint32Array.from({ length: 256 }, (_, n) => {
  for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1
  return n >>> 0
})
function crc32(bytes, start, end) {
  let value = 0xffffffff
  for (let i = start; i < end; i++) value = CRC[(value ^ bytes[i]) & 255] ^ (value >>> 8)
  return (value ^ 0xffffffff) >>> 0
}

/** Bytes → PNG RGB sin comprimir (lo cifrado no se puede comprimir). Los 4 primeros dicen cuántos son. */
export function packPng(data) {
  const pixels = Math.ceil((data.length + 4) / 3)
  const width = Math.max(16, Math.ceil(Math.sqrt(pixels))), height = Math.max(16, Math.ceil(pixels / width))
  const row = width * 3, raw = new Uint8Array((row + 1) * height)   // cada fila empieza por el filtro 0 (ninguno)
  const size = [data.length >>> 24, (data.length >>> 16) & 255, (data.length >>> 8) & 255, data.length & 255]
  const at = index => Math.floor(index / row) * (row + 1) + 1 + (index % row)
  size.forEach((value, index) => { raw[at(index)] = value })
  for (let from = 0; from < data.length;) {
    const index = from + 4, room = row - (index % row)
    raw.set(data.subarray(from, from + room), at(index))
    from += room
  }

  const blocks = Math.ceil(raw.length / 65535)
  const out = new Uint8Array(8 + 25 + 12 + 2 + blocks * 5 + raw.length + 4 + 12)
  const view = new DataView(out.buffer)
  out.set(SIGNATURE)
  const chunk = (offset, name, length) => {
    view.setUint32(offset, length)
    for (let i = 0; i < 4; i++) out[offset + 4 + i] = name.charCodeAt(i)
    return offset + 8
  }
  const close = (offset, length) => view.setUint32(offset + length, crc32(out, offset - 4, offset + length))

  let body = chunk(8, 'IHDR', 13)
  view.setUint32(body, width)
  view.setUint32(body + 4, height)
  out.set([8, 2, 0, 0, 0], body + 8)
  close(body, 13)

  const length = 2 + blocks * 5 + raw.length + 4
  body = chunk(33, 'IDAT', length)
  let cursor = body
  out.set([0x78, 0x01], cursor)
  cursor += 2
  let a = 1, b = 0
  for (let block = 0; block < blocks; block++) {
    const part = raw.subarray(block * 65535, (block + 1) * 65535)
    out[cursor] = block === blocks - 1 ? 1 : 0
    view.setUint16(cursor + 1, part.length, true)
    view.setUint16(cursor + 3, ~part.length & 0xffff, true)
    out.set(part, cursor + 5)
    cursor += 5 + part.length
  }
  for (let i = 0; i < raw.length;) {
    const end = Math.min(raw.length, i + 3800)
    for (; i < end; i++) { a += raw[i]; b += a }
    a %= 65521
    b %= 65521
  }
  view.setUint32(cursor, b * 65536 + a)
  close(body, length)
  close(chunk(body + length + 4, 'IEND', 0), 0)
  return out
}

/** PNG de packPng() → bytes. Lanza un error si no tiene exactamente esa forma. */
export function unpackPng(png) {
  const fail = () => { throw new Error('La imagen cifrada no tiene el formato esperado') }
  if (png.length < 60 || SIGNATURE.some((value, index) => png[index] !== value)) fail()
  const view = new DataView(png.buffer, png.byteOffset, png.byteLength)
  const width = view.getUint32(16), height = view.getUint32(20), row = width * 3
  if (png[24] !== 8 || png[25] !== 2 || width > 20000 || height > 20000) fail()

  // Junta los trozos IDAT y, dentro, los bloques sin comprimir.
  const parts = []
  for (let offset = 33; offset + 12 <= png.length;) {
    const length = view.getUint32(offset), name = String.fromCharCode(...png.subarray(offset + 4, offset + 8))
    if (offset + 12 + length > png.length) fail()
    if (name === 'IDAT') parts.push(png.subarray(offset + 8, offset + 8 + length))
    offset += 12 + length
  }
  let stream = parts[0] || fail()
  if (parts.length > 1) {
    stream = new Uint8Array(parts.reduce((total, part) => total + part.length, 0))
    let at = 0
    for (const part of parts) { stream.set(part, at); at += part.length }
  }
  const raw = new Uint8Array((row + 1) * height)
  let cursor = 2, filled = 0, last = false
  while (!last) {
    if (cursor + 5 > stream.length || stream[cursor] > 1) fail()
    last = stream[cursor] === 1
    const length = stream[cursor + 1] | (stream[cursor + 2] << 8)
    if (cursor + 5 + length > stream.length || filled + length > raw.length) fail()
    raw.set(stream.subarray(cursor + 5, cursor + 5 + length), filled)
    filled += length
    cursor += 5 + length
  }
  if (filled !== raw.length) fail()

  const size = ((raw[1] << 24) | (raw[2] << 16) | (raw[3] << 8) | raw[4]) >>> 0
  if (size + 4 > row * height) fail()
  const data = new Uint8Array(size)
  for (let from = 0; from < size;) {
    const index = from + 4, line = Math.floor(index / row), column = index % row
    if (raw[line * (row + 1)] !== 0) fail()
    const start = line * (row + 1) + 1 + column, take = Math.min(row - column, size - from)
    data.set(raw.subarray(start, start + take), from)
    from += take
  }
  return data
}

function toBase64(bytes) {
  let binary = ''
  for (let index = 0; index < bytes.length; index += 8192) binary += String.fromCharCode(...bytes.subarray(index, index + 8192))
  return btoa(binary)
}

/** Sube bytes ya cifrados. Devuelve el enlace directo. `expiration` (segundos) solo se usa en pruebas. */
export async function uploadEncrypted(bytes, { expiration } = {}) {
  const form = new FormData()
  form.append('image', toBase64(packPng(bytes)))
  // Sin nombre propio: ImgBB no debe saber de quién es ni de qué chat.
  form.append('name', 'i')
  const response = await fetch(`${API}?key=${API_KEY}${expiration ? `&expiration=${expiration}` : ''}`, { method: 'POST', body: form })
  const result = await response.json().catch(() => null)
  const url = result?.data?.url
  if (!result?.success || !isHostedImage(url)) throw new Error(result?.error?.message || 'ImgBB no ha aceptado la imagen')
  return url
}

async function fetchBytes(url) {
  const response = await fetch(url, { credentials: 'omit', referrerPolicy: 'no-referrer' })
  if (!response.ok) throw new Error(`Descarga fallida (${response.status})`)
  return new Uint8Array(await response.arrayBuffer())
}

/** `fetcher`: la nativa pasa el suyo. */
export async function downloadEncrypted(url, fetcher = fetchBytes) {
  if (!isHostedImage(url)) throw new Error('Enlace no válido')
  return unpackPng(await fetcher(url))
}

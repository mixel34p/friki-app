// Prepara las imágenes antes de cifrarlas: se reducen y se vuelven a codificar en un canvas,
// con lo que se pierden los metadatos (ubicación, cámara, fecha).
export const MAX_IMAGES = 6
const MAX_FILE = 40 * 1024 * 1024

async function open(file) {
  try { return await createImageBitmap(file, { imageOrientation: 'from-image' }) } catch { /* SVG y formatos que createImageBitmap no abre */ }
  const url = URL.createObjectURL(file)
  try {
    const image = new Image()
    image.src = url
    await image.decode()
    return image
  } finally { URL.revokeObjectURL(url) }
}

function draw(source, maxSide) {
  const [sourceWidth, sourceHeight] = [source.width || source.naturalWidth, source.height || source.naturalHeight]
  const scale = Math.min(1, maxSide / Math.max(sourceWidth, sourceHeight))
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(sourceWidth * scale))
  canvas.height = Math.max(1, Math.round(sourceHeight * scale))
  const context = canvas.getContext('2d')
  // JPEG no tiene transparencia: sin esto, los huecos saldrían negros sobre negro.
  context.fillStyle = '#ffffff'
  context.fillRect(0, 0, canvas.width, canvas.height)
  context.imageSmoothingQuality = 'high'
  context.drawImage(source, 0, 0, canvas.width, canvas.height)
  return canvas
}

async function encode(canvas, quality) {
  const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/jpeg', quality))
  if (!blob) throw new Error('No se pudo preparar la imagen')
  return { blob, bytes: new Uint8Array(await blob.arrayBuffer()), width: canvas.width, height: canvas.height }
}

/** Devuelve { id, url, full, thumb, preview } o lanza un error con un texto que se puede enseñar. */
export async function prepareImage(file) {
  if (!file.type.startsWith('image/')) throw new Error('Solo se pueden enviar imágenes')
  if (file.size > MAX_FILE) throw new Error('Esa imagen pesa demasiado')
  let source
  try { source = await open(file) } catch { throw new Error('No se puede abrir esa imagen') }
  try {
    const [full, thumb] = [await encode(draw(source, 1800), 0.84), await encode(draw(source, 520), 0.74)]
    return { id: crypto.randomUUID(), url: URL.createObjectURL(thumb.blob), full, thumb, preview: draw(source, 22).toDataURL('image/jpeg', 0.5) }
  } finally { source.close?.() }
}

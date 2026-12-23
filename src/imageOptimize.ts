// Comprime y reescala las imágenes en el navegador antes de subirlas.
// Así se gasta menos cuota de almacenamiento/tráfico y las páginas cargan más rápido.
const FULL_MAX_SIDE = 1600
const THUMB_MAX_SIDE = 560
const WEBP_QUALITY = 0.82
const JPEG_QUALITY = 0.82

function loadImage(file: File): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file)
    const image = new Image()
    image.onload = () => {
      URL.revokeObjectURL(url)
      resolve(image)
    }
    image.onerror = () => {
      URL.revokeObjectURL(url)
      reject(new Error('No se pudo leer la imagen'))
    }
    image.src = url
  })
}

function targetSize(width: number, height: number, maxSide: number) {
  const longest = Math.max(width, height)
  if (longest <= maxSide) return { width, height }
  const scale = maxSide / longest
  return { width: Math.round(width * scale), height: Math.round(height * scale) }
}

function canvasToBlob(canvas: HTMLCanvasElement, type: string, quality: number) {
  return new Promise<Blob | null>(resolve => canvas.toBlob(blob => resolve(blob), type, quality))
}

/** Reescala y recodifica a WebP (con respaldo a JPEG). Devuelve null si no es posible. */
async function renderResized(file: File, maxSide: number): Promise<File | null> {
  try {
    const image = await loadImage(file)
    const { width, height } = targetSize(image.naturalWidth, image.naturalHeight, maxSide)
    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    const context = canvas.getContext('2d')
    if (!context) return null
    context.drawImage(image, 0, 0, width, height)

    // WebP da la mejor relación peso/calidad; si el navegador no lo codifica, se usa JPEG.
    let blob = await canvasToBlob(canvas, 'image/webp', WEBP_QUALITY)
    if (!blob || blob.type !== 'image/webp') {
      blob = await canvasToBlob(canvas, 'image/jpeg', JPEG_QUALITY)
    }
    if (!blob) return null

    const extension = blob.type === 'image/webp' ? '.webp' : '.jpg'
    const baseName = file.name.replace(/\.[^.]+$/, '') || 'imagen'
    return new File([blob], `${baseName}${extension}`, { type: blob.type })
  } catch {
    return null
  }
}

/**
 * Versión ligera de la imagen para usar como foto a tamaño completo.
 * Si el navegador no soporta WebP, el archivo es un GIF animado o el resultado
 * no ahorra peso, devuelve el original.
 */
export async function optimizeImageFile(file: File): Promise<File> {
  // Un GIF animado se aplanaría al pasar por el canvas, así que se deja tal cual.
  if (file.type === 'image/gif') return file
  const result = await renderResized(file, FULL_MAX_SIDE)
  return result && result.size < file.size ? result : file
}

/** Miniatura cuadrada-libre para la cuadrícula (se descarga antes de abrir la foto). */
export async function createThumbnailFile(file: File): Promise<File> {
  const result = await renderResized(file, THUMB_MAX_SIDE)
  return result ?? file
}

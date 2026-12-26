// Validación de los archivos que se suben o importan en la aplicación.
// Siguiendo las recomendaciones de OWASP, se combinan varias comprobaciones en
// lugar de fiarse solo de la extensión o del tipo MIME declarado:
//   1) lista blanca de extensión y tipo MIME,
//   2) tamaño máximo,
//   3) firma binaria real del contenido (magic bytes),
//   4) capacidad efectiva de decodificación del archivo.

export type FileKind = 'image' | 'audio' | 'json'

export type ValidationResult = { ok: true } | { ok: false; message: string }

type KindSpec = {
  mimeTypes: string[]
  extensions: string[]
  maxBytes: number
}

// Cadenas para el atributo `accept` de los <input type="file">.
export const ACCEPT: Record<FileKind, string> = {
  image: '.jpg,.jpeg,.png,.webp,image/jpeg,image/png,image/webp',
  audio: '.mp3,.ogg,.m4a,.wav,audio/mpeg,audio/mp3,audio/ogg,audio/mp4,audio/x-m4a,audio/wav,audio/x-wav',
  json: 'application/json,.json',
}

const SPECS: Record<FileKind, KindSpec> = {
  image: {
    mimeTypes: ['image/jpeg', 'image/png', 'image/webp'],
    extensions: ['jpg', 'jpeg', 'png', 'webp'],
    maxBytes: 25 * 1024 * 1024,
  },
  audio: {
    mimeTypes: ['audio/mpeg', 'audio/mp3', 'audio/ogg', 'audio/mp4', 'audio/x-m4a', 'audio/m4a', 'audio/wav', 'audio/x-wav', 'audio/wave', 'audio/vnd.wave'],
    extensions: ['mp3', 'ogg', 'm4a', 'wav'],
    maxBytes: 25 * 1024 * 1024,
  },
  json: {
    mimeTypes: ['application/json', 'text/json', 'text/plain', ''],
    extensions: ['json'],
    maxBytes: 25 * 1024 * 1024,
  },
}

function extensionOf(name: string) {
  const index = name.lastIndexOf('.')
  return index >= 0 ? name.slice(index + 1).toLowerCase() : ''
}

function normalizeMime(type: string) {
  return (type || '').toLowerCase().split(';')[0].trim()
}

async function readHead(file: Blob, length = 64) {
  const buffer = await file.slice(0, length).arrayBuffer()
  return new Uint8Array(buffer)
}

function startsWith(bytes: Uint8Array, signature: number[]) {
  if (bytes.length < signature.length) return false
  return signature.every((value, index) => bytes[index] === value)
}

function matchesAscii(bytes: Uint8Array, offset: number, text: string) {
  if (bytes.length < offset + text.length) return false
  for (let index = 0; index < text.length; index += 1) {
    if (bytes[offset + index] !== text.charCodeAt(index)) return false
  }
  return true
}

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]

// Firma de imagen: JPEG (FF D8 FF), PNG (89 50 4E 47) o WebP (RIFF … WEBP).
function isImageSignature(bytes: Uint8Array) {
  if (startsWith(bytes, [0xff, 0xd8, 0xff])) return true
  if (startsWith(bytes, PNG_SIGNATURE)) return true
  if (matchesAscii(bytes, 0, 'RIFF') && matchesAscii(bytes, 8, 'WEBP')) return true
  return false
}

// Firma de audio: OGG (OggS), WAV (RIFF … WAVE), M4A (contenedor ISO BMFF con
// "ftyp") o MP3 (etiqueta ID3 o sincronía de trama 0xFFEx/0xFFFx).
function isAudioSignature(bytes: Uint8Array) {
  if (matchesAscii(bytes, 0, 'OggS')) return true
  if (matchesAscii(bytes, 0, 'RIFF') && matchesAscii(bytes, 8, 'WAVE')) return true
  if (matchesAscii(bytes, 4, 'ftyp')) return true
  if (matchesAscii(bytes, 0, 'ID3')) return true
  if (bytes.length >= 2 && bytes[0] === 0xff && (bytes[1] & 0xe0) === 0xe0) return true
  return false
}

// El JSON es texto: se acepta el primer carácter significativo `{` o `[`,
// ignorando un BOM UTF-8 y los espacios en blanco iniciales.
function isJsonSignature(bytes: Uint8Array) {
  for (const byte of bytes) {
    if (byte === 0xef || byte === 0xbb || byte === 0xbf) continue
    if (byte === 0x20 || byte === 0x09 || byte === 0x0a || byte === 0x0d) continue
    return byte === 0x7b || byte === 0x5b
  }
  return false
}

// Confirma que el navegador puede decodificar la imagen (no solo leer el tipo).
function canDecodeImage(file: File) {
  return new Promise<boolean>(resolve => {
    const url = URL.createObjectURL(file)
    const image = new Image()
    const finish = (ok: boolean) => {
      URL.revokeObjectURL(url)
      resolve(ok)
    }
    image.onload = () => finish(image.naturalWidth > 0 && image.naturalHeight > 0)
    image.onerror = () => finish(false)
    image.src = url
  })
}

// MIME de referencia por extensión, para cuando el sistema no informa el tipo.
const AUDIO_PROBE_MIME: Record<string, string> = {
  mp3: 'audio/mpeg',
  ogg: 'audio/ogg',
  m4a: 'audio/mp4',
  wav: 'audio/wav',
}

// Confirma que el navegador puede reconocer y reproducir el audio. Si el
// navegador no declara soporte para el formato (p. ej. OGG en Safari), no se
// rechaza: el álbum puede reproducirse en otros equipos. Solo se rechaza
// cuando el formato es compatible pero la decodificación falla de verdad.
function canDecodeAudio(file: File) {
  const probeMime = normalizeMime(file.type) || AUDIO_PROBE_MIME[extensionOf(file.name)] || ''
  const probe = document.createElement('audio')
  if (probeMime && probe.canPlayType(probeMime) === '') return Promise.resolve(true)

  return new Promise<boolean>(resolve => {
    const url = URL.createObjectURL(file)
    const audio = document.createElement('audio')
    audio.preload = 'metadata'
    let settled = false
    const finish = (ok: boolean) => {
      if (settled) return
      settled = true
      window.clearTimeout(timer)
      audio.removeAttribute('src')
      audio.load()
      URL.revokeObjectURL(url)
      resolve(ok)
    }
    // Si no hay respuesta a tiempo no se puede culpar al archivo: se acepta.
    const timer = window.setTimeout(() => finish(true), 8000)
    audio.onloadedmetadata = () => finish(true)
    audio.onerror = () => finish(false)
    audio.src = url
  })
}

// Tipo MIME con el que se debe subir el archivo, derivado de su extensión ya
// validada. Se prefiere esto a `file.type` porque el navegador a veces no
// informa el tipo (queda vacío) o usa variantes que no están en la lista blanca
// del bucket (p. ej. `video/mp4` para .m4a). Como el servidor compara el
// Content-Type contra esa lista, un tipo vacío o desviado haría fallar la
// subida; los valores de aquí están presentes en ambos buckets.
const IMAGE_UPLOAD_MIME: Record<string, string> = {
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
}

export function uploadContentType(file: File): string | undefined {
  const extension = extensionOf(file.name)
  const resolved = IMAGE_UPLOAD_MIME[extension] ?? AUDIO_PROBE_MIME[extension] ?? normalizeMime(file.type)
  return resolved || undefined
}

// Aplica todas las comprobaciones al archivo y devuelve el primer problema.
export async function validateFile(file: File, kind: FileKind): Promise<ValidationResult> {
  const spec = SPECS[kind]
  const extension = extensionOf(file.name)

  // 1) Lista blanca de extensión.
  if (!extension || !spec.extensions.includes(extension)) {
    return { ok: false, message: `Formato no permitido. Usa: ${spec.extensions.map(item => item.toUpperCase()).join(', ')}.` }
  }

  // 2) Tipo MIME declarado (si el sistema informa uno, debe estar permitido).
  const mime = normalizeMime(file.type)
  if (mime && !spec.mimeTypes.includes(mime)) {
    return { ok: false, message: `El tipo de archivo (${mime}) no está permitido.` }
  }

  // 3) Tamaño.
  if (file.size === 0) return { ok: false, message: 'El archivo está vacío.' }
  if (file.size > spec.maxBytes) {
    return { ok: false, message: `El archivo supera el tamaño máximo (${Math.round(spec.maxBytes / (1024 * 1024))} MB).` }
  }

  // 4) Firma binaria del contenido.
  const head = await readHead(file)
  if (kind === 'image' && !isImageSignature(head)) {
    return { ok: false, message: 'El contenido no corresponde a una imagen JPG, PNG o WEBP válida.' }
  }
  if (kind === 'audio' && !isAudioSignature(head)) {
    return { ok: false, message: 'El contenido no corresponde a un audio MP3, OGG, M4A o WAV válido.' }
  }
  if (kind === 'json' && !isJsonSignature(head)) {
    return { ok: false, message: 'El archivo no contiene un JSON válido.' }
  }

  // 5) Decodificación real.
  if (kind === 'image' && !(await canDecodeImage(file))) {
    return { ok: false, message: 'La imagen está dañada o no se puede decodificar.' }
  }
  if (kind === 'audio' && !(await canDecodeAudio(file))) {
    return { ok: false, message: 'El audio está dañado o el formato no se puede reproducir.' }
  }

  return { ok: true }
}

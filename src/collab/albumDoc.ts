import * as Y from 'yjs'
import type { AlbumData, AlbumPage, AlbumTextColors, MusicRange, Photo } from '../types'

// Documento CRDT del álbum (Yjs). Traduce entre el objeto plano `AlbumData` que
// consume la interfaz y la estructura Yjs que permite la edición concurrente.
//
// Estructura del documento:
//   root: Y.Map('album')
//     ├─ title, subtitle, coverImage, coverTitleSize, …   (valores escalares)
//     ├─ textColors : Y.Map<string>                        (colores de texto)
//     ├─ pages : Y.Array<Y.Map>                            (una entrada por página)
//     │    └─ photos : Y.Array<Y.Map>                      (una entrada por foto)
//     └─ music : Y.Array<Y.Map>                            (una entrada por pista)
//
// Notas:
//   • Yjs no admite `undefined`, así que los campos opcionales se omiten cuando
//     no tienen valor y se leen como `undefined` al reconstruir el álbum.
//   • La granularidad (una entrada por página/foto/pista) es lo que permite
//     fusionar sin conflictos cuando dos personas editan a la vez.

const ALBUM_MAP = 'album'
const PAGES_KEY = 'pages'
const PHOTOS_KEY = 'photos'
const MUSIC_KEY = 'music'
const TEXT_COLORS_KEY = 'textColors'

/** Campos numéricos opcionales (tamaños de portada y de páginas). */
type NumberKey =
  | 'coverTitleSize' | 'coverSubtitleSize'
  | 'coverTitleSizeMobile' | 'coverSubtitleSizeMobile'
  | 'pageTitleSize' | 'pageSubtitleSize' | 'pageCaptionSize'
  | 'pageTitleSizeMobile' | 'pageSubtitleSizeMobile' | 'pageCaptionSizeMobile'

const NUMBER_KEYS: NumberKey[] = [
  'coverTitleSize', 'coverSubtitleSize',
  'coverTitleSizeMobile', 'coverSubtitleSizeMobile',
  'pageTitleSize', 'pageSubtitleSize', 'pageCaptionSize',
  'pageTitleSizeMobile', 'pageSubtitleSizeMobile', 'pageCaptionSizeMobile'
]

const TEXT_COLOR_KEYS: (keyof AlbumTextColors)[] = [
  'coverTitle', 'coverSubtitle', 'pageTitle', 'pageSubtitle', 'caption', 'description'
]

function asString(value: unknown): string {
  return typeof value === 'string' ? value : ''
}

function asOptionalString(value: unknown): string | undefined {
  return typeof value === 'string' ? value : undefined
}

function asOptionalNumber(value: unknown): number | undefined {
  return typeof value === 'number' ? value : undefined
}

function asOptionalBoolean(value: unknown): boolean | undefined {
  return typeof value === 'boolean' ? value : undefined
}

// --- Objeto plano → Yjs -----------------------------------------------------

function photoToYMap(photo: Photo): Y.Map<unknown> {
  const map = new Y.Map<unknown>()
  map.set('id', photo.id)
  map.set('src', asString(photo.src))
  map.set('caption', asString(photo.caption))
  map.set('description', asString(photo.description))
  if (photo.thumb !== undefined) map.set('thumb', photo.thumb)
  return map
}

function pageToYMap(page: AlbumPage): Y.Map<unknown> {
  const map = new Y.Map<unknown>()
  map.set('id', page.id)
  map.set('type', page.type)
  map.set('title', asString(page.title))
  map.set('subtitle', asString(page.subtitle))
  if (page.midSubtitle !== undefined) map.set('midSubtitle', page.midSubtitle)
  if (page.text !== undefined) map.set('text', page.text)

  const photos = new Y.Array<Y.Map<unknown>>()
  for (const photo of page.photos ?? []) photos.push([photoToYMap(photo)])
  map.set(PHOTOS_KEY, photos)
  return map
}

function musicToYMap(track: MusicRange): Y.Map<unknown> {
  const map = new Y.Map<unknown>()
  map.set('id', track.id)
  map.set('title', asString(track.title))
  map.set('src', asString(track.src))
  map.set('startPage', track.startPage)
  map.set('endPage', track.endPage)
  return map
}

/** Vuelca un álbum plano en un `Y.Doc` (por defecto, uno nuevo y vacío). */
export function seedYDoc(album: AlbumData, doc: Y.Doc = new Y.Doc()): Y.Doc {
  doc.transact(() => {
    const root = doc.getMap<unknown>(ALBUM_MAP)
    root.set('title', asString(album.title))
    root.set('subtitle', asString(album.subtitle))
    root.set('coverImage', asString(album.coverImage))
    if (album.coverColor !== undefined) root.set('coverColor', album.coverColor)
    if (album.coverImageFull !== undefined) root.set('coverImageFull', album.coverImageFull)

    for (const key of NUMBER_KEYS) {
      const value = album[key]
      if (typeof value === 'number') root.set(key, value)
    }

    if (album.textColors) {
      const colors = new Y.Map<string>()
      for (const key of TEXT_COLOR_KEYS) colors.set(key, album.textColors[key])
      root.set(TEXT_COLORS_KEY, colors)
    }

    const pages = new Y.Array<Y.Map<unknown>>()
    for (const page of album.pages ?? []) pages.push([pageToYMap(page)])
    root.set(PAGES_KEY, pages)

    const music = new Y.Array<Y.Map<unknown>>()
    for (const track of album.music ?? []) music.push([musicToYMap(track)])
    root.set(MUSIC_KEY, music)
  })
  return doc
}

// --- Yjs → objeto plano -----------------------------------------------------

function yMapToPhoto(map: Y.Map<unknown>): Photo {
  const photo: Photo = {
    id: asString(map.get('id')),
    src: asString(map.get('src')),
    caption: asString(map.get('caption')),
    description: asString(map.get('description'))
  }
  const thumb = asOptionalString(map.get('thumb'))
  if (thumb !== undefined) photo.thumb = thumb
  return photo
}

function yMapToPage(map: Y.Map<unknown>): AlbumPage {
  const photos = map.get(PHOTOS_KEY) as Y.Array<Y.Map<unknown>> | undefined
  const page: AlbumPage = {
    id: asString(map.get('id')),
    type: map.get('type') === 'dedication' ? 'dedication' : 'photos',
    title: asString(map.get('title')),
    subtitle: asString(map.get('subtitle')),
    photos: photos ? photos.toArray().map(yMapToPhoto) : []
  }
  const midSubtitle = asOptionalString(map.get('midSubtitle'))
  if (midSubtitle !== undefined) page.midSubtitle = midSubtitle
  const text = asOptionalString(map.get('text'))
  if (text !== undefined) page.text = text
  return page
}

function yMapToMusic(map: Y.Map<unknown>): MusicRange {
  return {
    id: asString(map.get('id')),
    title: asString(map.get('title')),
    src: asString(map.get('src')),
    startPage: asOptionalNumber(map.get('startPage')) ?? 0,
    endPage: asOptionalNumber(map.get('endPage')) ?? 0
  }
}

/** Reconstruye el álbum plano a partir del documento Yjs. */
export function toAlbumData(doc: Y.Doc): AlbumData {
  const root = doc.getMap<unknown>(ALBUM_MAP)
  const pages = root.get(PAGES_KEY) as Y.Array<Y.Map<unknown>> | undefined
  const music = root.get(MUSIC_KEY) as Y.Array<Y.Map<unknown>> | undefined
  const colors = root.get(TEXT_COLORS_KEY) as Y.Map<string> | undefined

  const album: AlbumData = {
    title: asString(root.get('title')),
    subtitle: asString(root.get('subtitle')),
    coverImage: asString(root.get('coverImage')),
    pages: pages ? pages.toArray().map(yMapToPage) : [],
    music: music ? music.toArray().map(yMapToMusic) : []
  }

  const coverColor = asOptionalString(root.get('coverColor'))
  if (coverColor !== undefined) album.coverColor = coverColor
  const coverImageFull = asOptionalBoolean(root.get('coverImageFull'))
  if (coverImageFull !== undefined) album.coverImageFull = coverImageFull

  for (const key of NUMBER_KEYS) {
    const value = asOptionalNumber(root.get(key))
    if (value !== undefined) album[key] = value
  }

  if (colors) {
    album.textColors = {
      coverTitle: asString(colors.get('coverTitle')),
      coverSubtitle: asString(colors.get('coverSubtitle')),
      pageTitle: asString(colors.get('pageTitle')),
      pageSubtitle: asString(colors.get('pageSubtitle')),
      caption: asString(colors.get('caption')),
      description: asString(colors.get('description'))
    }
  }

  return album
}

// --- Reconciliación: aplicar un álbum plano sobre un documento --------------
// A diferencia de seedYDoc (pensado para un documento vacío), applyAlbumToDoc
// hace que el documento *coincida* con el álbum dado: actualiza solo lo que
// cambió, añade lo nuevo y elimina lo que ya no está. Así cada edición de la
// interfaz produce operaciones pequeñas que Yjs puede fusionar sin conflictos,
// mientras el resto del editor sigue trabajando con objetos planos.

function setField(map: Y.Map<unknown>, key: string, value: string): void {
  if (map.get(key) !== value) map.set(key, value)
}

function setOptionalField(map: Y.Map<unknown>, key: string, value: string | undefined): void {
  if (value === undefined) {
    if (map.has(key)) map.delete(key)
  } else if (map.get(key) !== value) {
    map.set(key, value)
  }
}

function setOptionalNumberField(map: Y.Map<unknown>, key: string, value: number | undefined): void {
  if (value === undefined) {
    if (map.has(key)) map.delete(key)
  } else if (map.get(key) !== value) {
    map.set(key, value)
  }
}

function setOptionalBooleanField(map: Y.Map<unknown>, key: string, value: boolean | undefined): void {
  if (value === undefined) {
    if (map.has(key)) map.delete(key)
  } else if (map.get(key) !== value) {
    map.set(key, value)
  }
}

// Hace que una lista del documento (páginas, fotos, pistas) coincida con la
// lista plana. Yjs no permite mover un elemento ya integrado dentro de un
// Y.Array, así que hay dos caminos:
//   • Cambios normales (editar, añadir o quitar): se reconcilia en el sitio
//     conservando la identidad de cada `Y.Map` (y con ella sus ediciones).
//   • Reordenar: se reconstruye la lista. Es poco frecuente (arrastrar páginas)
//     y produce operaciones nuevas, pero solo al reordenar.
function reconcileList<T>(
  array: Y.Array<Y.Map<unknown>>,
  items: T[],
  getId: (item: T) => string,
  write: (map: Y.Map<unknown>, item: T) => void
): void {
  const desiredIds = items.map(getId)
  const currentIds = array.toArray().map(map => asString(map.get('id')))
  const currentSet = new Set(currentIds)
  const desiredSet = new Set(desiredIds)

  // ¿Cambió el orden relativo de los elementos que ya existían? (Compara la
  // secuencia existente en el documento con la esperada, ignorando las altas y
  // bajas, que sí se pueden resolver en el sitio.)
  const keptCurrent = currentIds.filter(id => desiredSet.has(id))
  const keptDesired = desiredIds.filter(id => currentSet.has(id))
  const reordered = keptCurrent.length !== keptDesired.length
    || keptCurrent.some((id, index) => id !== keptDesired[index])

  if (reordered) {
    array.delete(0, array.length)
    for (const item of items) {
      const map = new Y.Map<unknown>()
      array.insert(array.length, [map])
      write(map, item)
    }
    return
  }

  // Quita los ausentes de atrás hacia delante para no desplazar los índices.
  for (let i = array.length - 1; i >= 0; i -= 1) {
    if (!desiredSet.has(asString(array.get(i).get('id')))) array.delete(i, 1)
  }

  // Inserta los nuevos en su posición; los que ya estaban solo se actualizan.
  for (let i = 0; i < items.length; i += 1) {
    if (asString(array.get(i)?.get('id')) === getId(items[i])) {
      write(array.get(i), items[i])
      continue
    }
    const map = new Y.Map<unknown>()
    array.insert(i, [map])
    write(map, items[i])
  }
}

function writePhoto(map: Y.Map<unknown>, photo: Photo): void {
  setField(map, 'id', photo.id)
  setField(map, 'src', asString(photo.src))
  setField(map, 'caption', asString(photo.caption))
  setField(map, 'description', asString(photo.description))
  setOptionalField(map, 'thumb', photo.thumb)
}

function writePage(map: Y.Map<unknown>, page: AlbumPage): void {
  setField(map, 'id', page.id)
  if (map.get('type') !== page.type) map.set('type', page.type)
  setField(map, 'title', asString(page.title))
  setField(map, 'subtitle', asString(page.subtitle))
  setOptionalField(map, 'midSubtitle', page.midSubtitle)
  setOptionalField(map, 'text', page.text)

  let photos = map.get(PHOTOS_KEY) as Y.Array<Y.Map<unknown>> | undefined
  if (!photos) {
    photos = new Y.Array<Y.Map<unknown>>()
    map.set(PHOTOS_KEY, photos)
  }
  reconcileList(photos, page.photos ?? [], photo => photo.id, writePhoto)
}

function writeMusic(map: Y.Map<unknown>, track: MusicRange): void {
  setField(map, 'id', track.id)
  setField(map, 'title', asString(track.title))
  setField(map, 'src', asString(track.src))
  if (map.get('startPage') !== track.startPage) map.set('startPage', track.startPage)
  if (map.get('endPage') !== track.endPage) map.set('endPage', track.endPage)
}

/** Ajusta un documento existente para que coincida con el álbum indicado. */
export function applyAlbumToDoc(doc: Y.Doc, album: AlbumData): void {
  doc.transact(() => {
    const root = doc.getMap<unknown>(ALBUM_MAP)
    setField(root, 'title', asString(album.title))
    setField(root, 'subtitle', asString(album.subtitle))
    setField(root, 'coverImage', asString(album.coverImage))
    setOptionalField(root, 'coverColor', album.coverColor)
    setOptionalBooleanField(root, 'coverImageFull', album.coverImageFull)

    for (const key of NUMBER_KEYS) setOptionalNumberField(root, key, album[key])

    const colors = root.get(TEXT_COLORS_KEY) as Y.Map<string> | undefined
    if (album.textColors) {
      const target = colors ?? new Y.Map<string>()
      if (!colors) root.set(TEXT_COLORS_KEY, target)
      for (const key of TEXT_COLOR_KEYS) {
        const value = album.textColors[key]
        if (target.get(key) !== value) target.set(key, value)
      }
    } else if (colors) {
      root.delete(TEXT_COLORS_KEY)
    }

    let pages = root.get(PAGES_KEY) as Y.Array<Y.Map<unknown>> | undefined
    if (!pages) {
      pages = new Y.Array<Y.Map<unknown>>()
      root.set(PAGES_KEY, pages)
    }
    reconcileList(pages, album.pages ?? [], page => page.id, writePage)

    let music = root.get(MUSIC_KEY) as Y.Array<Y.Map<unknown>> | undefined
    if (!music) {
      music = new Y.Array<Y.Map<unknown>>()
      root.set(MUSIC_KEY, music)
    }
    reconcileList(music, album.music ?? [], track => track.id, writeMusic)
  })
}

// --- Serialización ----------------------------------------------------------
// El estado se transporta como binario; sobre PostgREST y el canal de Realtime
// se envía codificado en base64.

/** Estado completo del documento como actualización binaria de Yjs. */
export function encodeState(doc: Y.Doc): Uint8Array {
  return Y.encodeStateAsUpdate(doc)
}

/** Aplica una actualización binaria (local o remota) al documento. */
export function applyState(doc: Y.Doc, update: Uint8Array): void {
  Y.applyUpdate(doc, update)
}

export function bytesToBase64(bytes: Uint8Array): string {
  let binary = ''
  const chunkSize = 0x8000
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize))
  }
  return btoa(binary)
}

export function base64ToBytes(base64: string): Uint8Array {
  const binary = atob(base64)
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i)
  return bytes
}

/** Estado completo del documento listo para guardar o enviar por el canal. */
export function encodeStateAsBase64(doc: Y.Doc): string {
  return bytesToBase64(encodeState(doc))
}

/** Restaura un documento desde un estado en base64 (por ejemplo, el guardado). */
export function applyStateFromBase64(doc: Y.Doc, base64: string): void {
  if (!base64) return
  Y.applyUpdate(doc, base64ToBytes(base64))
}

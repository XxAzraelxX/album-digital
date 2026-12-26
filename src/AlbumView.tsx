import { useEffect, useMemo, useRef, useState } from 'react'
import type { AnimationEvent, ClipboardEvent, CSSProperties, DragEvent, FocusEvent } from 'react'
import {
  ArrowLeft, ArrowRight, Check, ChevronDown, ChevronLeft, ChevronRight,
  Cloud, CloudOff, GripVertical, ImagePlus, Music2, Pencil, Plus, Settings2, Trash2, TriangleAlert, Upload, X
} from 'lucide-react'
import { deleteOwnedMedia, loadAlbumDoc, readSharedAlbum, saveAlbum, uploadMediaFile } from './cloudAlbum'
import HoldToConfirmButton from './HoldToConfirmButton'
import TopBar from './TopBar'
import AppFooter from './AppFooter'
import type { Profile } from './profile'
import { createThumbnailFile, optimizeImageFile } from './imageOptimize'
import { ACCEPT, validateFile } from './fileValidation'
import { AUDIO_PREFIX, deleteAudio, getAudio, saveAudio } from './mediaStore'
import { emptyAlbum } from './seed'
import { supabaseEnabled } from './supabase'
import SignedImage from './SignedImage'
import { useSignedMedia } from './signedMedia'
import { useAlbumDoc } from './collab/useAlbumDoc'
import CollaboratorsBar from './collab/CollaboratorsBar'
import { peerColor, shortPeerName } from './collab/peerColor'
import type { Peer } from './collab/realtimeProvider'
import type { AlbumData, AlbumPage, AlbumTextColors, MusicRange, Photo } from './types'

const STORAGE_KEY = 'album-digital-v1'
const FLIP_MS = 300
const COVER_MS = 2080
const makeId = () => `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
const DEFAULT_TEXT_COLORS: AlbumTextColors = {
  coverTitle: '#44352a',
  coverSubtitle: '#9a8d7e',
  pageTitle: '#44352a',
  pageSubtitle: '#9a8d7e',
  caption: '#5a4c3f',
  description: '#766c60'
}
// Tamaño de las letras de la portada en porcentaje (100 = tamaño predeterminado).
const DEFAULT_COVER_TITLE_SIZE = 100
const DEFAULT_COVER_SUBTITLE_SIZE = 100
// Tamaño de los textos de las páginas de fotos en porcentaje (100 = predeterminado).
const DEFAULT_PAGE_TITLE_SIZE = 100
const DEFAULT_PAGE_SUBTITLE_SIZE = 100
const DEFAULT_PAGE_CAPTION_SIZE = 100
// Color de la portada y del marco decorativo de las páginas (café de siempre).
const DEFAULT_COVER_COLOR = '#78654e'
// Paleta rápida de colores para la portada y los bordes de las páginas.
const COVER_COLOR_PRESETS: { name: string; value: string }[] = [
  { name: 'Café', value: '#78654e' },
  { name: 'Terracota', value: '#a5643f' },
  { name: 'Vino', value: '#8c3b3b' },
  { name: 'Verde bosque', value: '#2f5d50' },
  { name: 'Azul marino', value: '#33506e' },
  { name: 'Morado', value: '#5b4b7a' },
  { name: 'Grafito', value: '#3f4147' },
  { name: 'Arena', value: '#a98b4e' }
]

// Cada álbum tiene su propia copia local, así que la clave incluye su id.
function storageKeyFor(albumId: string | null) {
  return albumId ? `${STORAGE_KEY}:${albumId}` : STORAGE_KEY
}

// Props que marcan un campo editable del panel: lo identifican (data-field) y,
// si otra persona lo está editando, le añaden el resaltado con su color.
type FieldProps = {
  'data-field': string
  className?: string
  style?: CSSProperties
}

// Etiqueta flotante que señala quién está editando un campo, como en Drive.
function CollabTag({ owner }: { owner?: Peer }) {
  if (!owner) return null
  return (
    <span className="collab-field-tag" style={{ background: peerColor(owner.key) }}>
      {shortPeerName(owner.name)}
    </span>
  )
}

// Colores de texto del álbum, con migración desde el formato antiguo (un solo
// color para todos los títulos y otro para todos los subtítulos).
function normalizeTextColors(raw: unknown): AlbumTextColors {
  const values = (raw ?? {}) as Partial<AlbumTextColors> & { title?: string; subtitle?: string }
  return {
    coverTitle: values.coverTitle ?? values.title ?? DEFAULT_TEXT_COLORS.coverTitle,
    coverSubtitle: values.coverSubtitle ?? values.subtitle ?? DEFAULT_TEXT_COLORS.coverSubtitle,
    pageTitle: values.pageTitle ?? values.title ?? DEFAULT_TEXT_COLORS.pageTitle,
    pageSubtitle: values.pageSubtitle ?? values.subtitle ?? DEFAULT_TEXT_COLORS.pageSubtitle,
    caption: values.caption ?? DEFAULT_TEXT_COLORS.caption,
    description: values.description ?? DEFAULT_TEXT_COLORS.description
  }
}

function normalizeAlbum(data: AlbumData): AlbumData {
  const titleSize = data.coverTitleSize ?? DEFAULT_COVER_TITLE_SIZE
  const subtitleSize = data.coverSubtitleSize ?? DEFAULT_COVER_SUBTITLE_SIZE
  const pageTitle = data.pageTitleSize ?? DEFAULT_PAGE_TITLE_SIZE
  const pageSubtitle = data.pageSubtitleSize ?? DEFAULT_PAGE_SUBTITLE_SIZE
  const pageCaption = data.pageCaptionSize ?? DEFAULT_PAGE_CAPTION_SIZE
  return {
    ...data,
    textColors: normalizeTextColors(data.textColors),
    coverColor: data.coverColor ?? DEFAULT_COVER_COLOR,
    coverImageFull: data.coverImageFull ?? false,
    coverTitleSize: titleSize,
    coverSubtitleSize: subtitleSize,
    // Si nunca se ajustó la vista móvil, hereda el valor de escritorio.
    coverTitleSizeMobile: data.coverTitleSizeMobile ?? titleSize,
    coverSubtitleSizeMobile: data.coverSubtitleSizeMobile ?? subtitleSize,
    pageTitleSize: pageTitle,
    pageSubtitleSize: pageSubtitle,
    pageCaptionSize: pageCaption,
    pageTitleSizeMobile: data.pageTitleSizeMobile ?? pageTitle,
    pageSubtitleSizeMobile: data.pageSubtitleSizeMobile ?? pageSubtitle,
    pageCaptionSizeMobile: data.pageCaptionSizeMobile ?? pageCaption,
    music: data.music ?? []
  }
}

function loadInitial(albumId: string | null): AlbumData {
  try {
    const saved = localStorage.getItem(storageKeyFor(albumId))
    return saved ? normalizeAlbum(JSON.parse(saved) as AlbumData) : normalizeAlbum(emptyAlbum)
  } catch {
    return normalizeAlbum(emptyAlbum)
  }
}

type AlbumViewProps = {
  /** Id del álbum en Supabase; null en modo local (sin Supabase). */
  albumId: string | null
  profile?: Profile | null
  onOpenProfile?: () => void
  /** Si se pasa, muestra el botón para volver al panel de álbumes. */
  onExit?: () => void
  /** Modo de uso: dueño (por defecto), 'view' (solo lectura por enlace) o
      'edit' (edición por enlace, requiere sesión). */
  mode?: 'owner' | 'view' | 'edit'
  /** Token del enlace cuando se abre un álbum compartido. */
  shareToken?: string
}

export default function AlbumView({ albumId, profile, onOpenProfile, onExit, mode = 'owner', shareToken }: AlbumViewProps) {
  // En modo 'view' el álbum es de solo lectura: sin editor ni guardado.
  const readOnly = mode === 'view'
  const canEdit = mode !== 'view'
  // Copia local (o álbum vacío) como contenido provisional hasta que llegue lo
  // guardado en el servidor.
  const [initialAlbum] = useState<AlbumData>(() => loadInitial(albumId))
  // El álbum vive en un documento CRDT (Yjs): varias personas pueden editarlo a
  // la vez. `setAlbum` conserva el contrato de un `useState` (valor o función).
  const [docReady, setDocReady] = useState(false)
  const { album, setAlbum, replaceAlbum, replaceFromState, getYjsState, syncStatus, peers, setFocus } = useAlbumDoc({
    albumId,
    initial: initialAlbum,
    // Solo se sincroniza en modo edición y una vez cargado el álbum.
    syncEnabled: canEdit && supabaseEnabled && Boolean(albumId) && docReady,
    // Identidad publicada en la presencia (avatares de colaboradores).
    presenceKey: profile?.id,
    presenceName: profile ? `${profile.firstName} ${profile.lastName}`.trim() : undefined,
    presenceAvatar: profile?.avatarUrl ?? null,
  })
  // Colaboradores conectados ahora mismo, sin contar al usuario actual.
  const collaborators = useMemo(
    () => peers.filter(peer => peer.key !== profile?.id),
    [peers, profile?.id]
  )
  // Campo en edición → colaborador que lo tiene, para el resaltado remoto.
  const fieldOwners = useMemo(() => {
    const owners = new Map<string, Peer>()
    for (const peer of collaborators) if (peer.field) owners.set(peer.field, peer)
    return owners
  }, [collaborators])
  const [opened, setOpened] = useState(false)
  const [coverOpening, setCoverOpening] = useState(false)
  const [coverClosing, setCoverClosing] = useState(false)
  const [spread, setSpread] = useState(0)
  const [flip, setFlip] = useState<'next' | 'prev' | null>(null)
  const [selectedPhoto, setSelectedPhoto] = useState<{ photo: Photo; side: 'left' | 'right' } | null>(null)
  const [editorOpen, setEditorOpen] = useState(false)
  // Al cerrar el editor (o al desmontar) se limpia el campo publicado, para que
  // los demás no vean un resaltado fantasma.
  useEffect(() => {
    if (!editorOpen) setFocus(null)
  }, [editorOpen, setFocus])
  useEffect(() => () => setFocus(null), [setFocus])
  // Índice de la página pendiente de confirmar para eliminar (null = sin diálogo).
  const [pendingPageDelete, setPendingPageDelete] = useState<number | null>(null)
  // Fotografía pendiente de confirmar para eliminar (null = sin diálogo).
  const [pendingPhotoDelete, setPendingPhotoDelete] = useState<{ pageIndex: number; photoId: string } | null>(null)
  const [expandedPageEditors, setExpandedPageEditors] = useState<Record<string, boolean>>({})
  // Vista cuyos tamaños de portada se están editando en el panel.
  const [coverSizeTarget, setCoverSizeTarget] = useState<'desktop' | 'mobile'>('desktop')
  // La sección Portada arranca abierta y se puede comprimir para ahorrar espacio.
  const [coverSectionExpanded, setCoverSectionExpanded] = useState(true)
  const [draggedPageId, setDraggedPageId] = useState<string | null>(null)
  const [dragOverPageId, setDragOverPageId] = useState<string | null>(null)
  // Mitad de la tarjeta sobre la que se está arrastrando: define si la página
  // caerá antes o después de esa tarjeta (y por tanto dónde va la línea guía).
  const [dropEdge, setDropEdge] = useState<'before' | 'after' | null>(null)
  const [musicEnabled, setMusicEnabled] = useState(false)
  const [musicNotice, setMusicNotice] = useState('')
  // Fuente ya resuelta de la canción activa (una URL directa o un blob del almacén local).
  const [resolvedAudio, setResolvedAudio] = useState<{ musicId: string; src: string }>({ musicId: '', src: '' })
  const [storageError, setStorageError] = useState(false)
  const [cloudState, setCloudState] = useState<'disabled' | 'loading' | 'saving' | 'saved' | 'error'>(
    supabaseEnabled ? 'loading' : 'disabled'
  )
  const [cloudMessage, setCloudMessage] = useState('')
  const audioRef = useRef<HTMLAudioElement>(null)
  const importRef = useRef<HTMLInputElement>(null)
  const coverFileRef = useRef<HTMLInputElement>(null)
  const photoFileRef = useRef<HTMLInputElement>(null)
  const musicFileRef = useRef<HTMLInputElement>(null)
  const photoTargetRef = useRef<{ pageIndex: number; photoId: string } | null>(null)
  const musicTargetRef = useRef<string | null>(null)
  const flipRef = useRef<'next' | 'prev' | null>(null)
  const flipTimerRef = useRef<number | undefined>(undefined)
  const coverTimerRef = useRef<number | undefined>(undefined)
  const cloudReadyRef = useRef(false)
  const skipNextCloudSaveRef = useRef(false)
  // Último cambio aún sin sincronizar y su temporizador, para poder guardarlo
  // si el usuario sale del álbum antes de que se cumpla el retardo.
  const pendingAlbumRef = useRef<AlbumData | null>(null)
  const saveTimerRef = useRef<number | undefined>(undefined)

  const pageCount = album.pages.length
  const leftIndex = spread * 2
  const rightIndex = leftIndex + 1
  const leftPrintedPage = Math.min(leftIndex + 1, pageCount)
  const rightPrintedPage = Math.min(rightIndex + 1, pageCount)
  const currentPrintedPage = leftPrintedPage
  const busy = flip !== null
  const atLastSpread = rightIndex >= pageCount - 1
  // En el primer pliego (páginas 1 y 2, las dedicatorias) el borde izquierdo
  // cierra el álbum, igual que el borde derecho lo hace en el último pliego.
  const atFirstSpread = spread === 0

  // Índices de las páginas visibles durante un giro: la hoja que rota tiene
  // cara frontal y dorso, y debajo se revela la página del siguiente pliego.
  const flipSide: 'left' | 'right' | null = flip === 'next' ? 'right' : flip === 'prev' ? 'left' : null
  const staticLeftIndex = flip === 'prev' ? leftIndex - 2 : leftIndex
  const staticRightIndex = flip === 'next' ? rightIndex + 2 : rightIndex
  const frontIndex = flip === 'prev' ? leftIndex : rightIndex
  const backIndex = flip === 'prev' ? leftIndex - 1 : rightIndex + 1

  const activeMusic = useMemo(() => album.music.find(
    item => currentPrintedPage >= item.startPage && currentPrintedPage <= item.endPage && item.src.trim()
  ), [album.music, currentPrintedPage])
  // El bucket de medios es privado: las fotos y el audio solo se sirven con una
  // URL firmada temporal. Se recogen aquí todas las rutas del álbum y se
  // resuelven al pintar (por sesión o, para un enlace compartido sin sesión,
  // con el token). Ver src/signedMedia.ts.
  const mediaValues = useMemo(() => {
    const values = [album.coverImage]
    for (const page of album.pages) {
      for (const photo of page.photos) {
        if (photo.src) values.push(photo.src)
        if (photo.thumb) values.push(photo.thumb)
      }
    }
    for (const track of album.music) if (track.src) values.push(track.src)
    return values
  }, [album])
  const mediaUrl = useSignedMedia(mediaValues, readOnly ? shareToken : undefined)
  const textColors = { ...DEFAULT_TEXT_COLORS, ...album.textColors }
  const coverColor = album.coverColor ?? DEFAULT_COVER_COLOR
  // Con la imagen a pantalla completa, el título y el subtítulo no se dibujan
  // encima: la propia imagen ya los trae. Solo aplica si hay imagen cargada.
  const coverImageFull = (album.coverImageFull ?? false) && album.coverImage.trim() !== ''
  const coverTitleSize = album.coverTitleSize ?? DEFAULT_COVER_TITLE_SIZE
  const coverSubtitleSize = album.coverSubtitleSize ?? DEFAULT_COVER_SUBTITLE_SIZE
  const coverTitleSizeMobile = album.coverTitleSizeMobile ?? coverTitleSize
  const coverSubtitleSizeMobile = album.coverSubtitleSizeMobile ?? coverSubtitleSize
  const pageTitleSize = album.pageTitleSize ?? DEFAULT_PAGE_TITLE_SIZE
  const pageSubtitleSize = album.pageSubtitleSize ?? DEFAULT_PAGE_SUBTITLE_SIZE
  const pageCaptionSize = album.pageCaptionSize ?? DEFAULT_PAGE_CAPTION_SIZE
  const pageTitleSizeMobile = album.pageTitleSizeMobile ?? pageTitleSize
  const pageSubtitleSizeMobile = album.pageSubtitleSizeMobile ?? pageSubtitleSize
  const pageCaptionSizeMobile = album.pageCaptionSizeMobile ?? pageCaptionSize
  const albumTextStyles = {
    '--cover-color': coverColor,
    '--cover-title-color': textColors.coverTitle,
    '--cover-subtitle-color': textColors.coverSubtitle,
    '--page-title-color': textColors.pageTitle,
    '--page-subtitle-color': textColors.pageSubtitle,
    '--album-caption-color': textColors.caption,
    '--album-description-color': textColors.description,
    '--cover-title-scale': String(coverTitleSize / 100),
    '--cover-subtitle-scale': String(coverSubtitleSize / 100),
    '--cover-title-scale-mobile': String(coverTitleSizeMobile / 100),
    '--cover-subtitle-scale-mobile': String(coverSubtitleSizeMobile / 100),
    '--page-title-scale': String(pageTitleSize / 100),
    '--page-subtitle-scale': String(pageSubtitleSize / 100),
    '--page-caption-scale': String(pageCaptionSize / 100),
    '--page-title-scale-mobile': String(pageTitleSizeMobile / 100),
    '--page-subtitle-scale-mobile': String(pageSubtitleSizeMobile / 100),
    '--page-caption-scale-mobile': String(pageCaptionSizeMobile / 100)
  } as CSSProperties

  useEffect(() => {
    // En solo lectura no se guarda copia local (el visitante no es el dueño).
    if (!canEdit) return
    try {
      localStorage.setItem(storageKeyFor(albumId), JSON.stringify(album))
      setStorageError(false)
    } catch {
      // Cuota del navegador superada (por ejemplo, con imágenes incrustadas).
      setStorageError(true)
    }
  }, [album, albumId, canEdit])

  // Permite cerrar los diálogos de confirmación de borrado con Escape.
  useEffect(() => {
    if (pendingPageDelete === null && pendingPhotoDelete === null) return
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      setPendingPageDelete(null)
      setPendingPhotoDelete(null)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [pendingPageDelete, pendingPhotoDelete])

  useEffect(() => {
    // Entrada por enlace compartido: se lee con el token (sin sesión si es "ver").
    if (shareToken) {
      let cancelled = false
      cloudReadyRef.current = false
      setCloudState('loading')
      setCloudMessage('Cargando álbum compartido...')

      // En modo edición ya se es colaborador del álbum, así que se puede leer
      // también su instantánea CRDT; en modo "ver" solo se dispone del contenido.
      const loading = canEdit && supabaseEnabled && albumId
        ? loadAlbumDoc(albumId).then(({ content, yjsState }) => ({ content, yjsState }))
        : readSharedAlbum(shareToken).then(shared => ({ content: shared?.content ?? null, yjsState: null }))

      loading
        .then(({ content, yjsState }) => {
          if (cancelled) return
          cloudReadyRef.current = true
          if (yjsState) {
            skipNextCloudSaveRef.current = true
            replaceFromState(yjsState)
          } else if (content) {
            skipNextCloudSaveRef.current = true
            replaceAlbum(normalizeAlbum(content))
          } else {
            setDocReady(true)
            setCloudState('error')
            setCloudMessage('Este enlace no está disponible o ha caducado.')
            return
          }
          setDocReady(true)
          setCloudState('saved')
          setCloudMessage('Álbum cargado.')
        })
        .catch(() => {
          if (cancelled) return
          cloudReadyRef.current = true
          setCloudState('error')
          setCloudMessage('No se pudo abrir el álbum compartido.')
        })

      return () => {
        cancelled = true
      }
    }

    if (!supabaseEnabled || !albumId) {
      cloudReadyRef.current = true
      setCloudState('disabled')
      setCloudMessage('')
      return
    }

    let cancelled = false
    setCloudState('loading')
    setCloudMessage('Cargando álbum...')

    loadAlbumDoc(albumId)
      .then(({ content, yjsState }) => {
        if (cancelled) return
        cloudReadyRef.current = true
        if (yjsState) {
          // El álbum ya se abrió antes con el editor colaborativo: se restaura
          // su documento (conserva el historial de ediciones y fusión).
          skipNextCloudSaveRef.current = true
          replaceFromState(yjsState)
        } else if (content) {
          // Álbum antiguo sin instantánea CRDT: se parte de su contenido.
          skipNextCloudSaveRef.current = true
          replaceAlbum(normalizeAlbum(content))
        }
        setDocReady(true)
        setCloudState('saved')
        setCloudMessage(content || yjsState ? 'Álbum cargado.' : 'Conectado. El álbum se guardará en Supabase.')
      })
      .catch(() => {
        if (cancelled) return
        cloudReadyRef.current = true
        setCloudState('error')
        setCloudMessage('No se pudo conectar con Supabase. Seguimos en modo local.')
      })

    return () => {
      cancelled = true
    }
  }, [albumId, shareToken])

  useEffect(() => {
    if (readOnly) return
    if (!supabaseEnabled || !albumId || !cloudReadyRef.current) return
    if (skipNextCloudSaveRef.current) {
      skipNextCloudSaveRef.current = false
      return
    }

    pendingAlbumRef.current = album
    window.clearTimeout(saveTimerRef.current)
    saveTimerRef.current = window.setTimeout(() => {
      const payload = pendingAlbumRef.current
      pendingAlbumRef.current = null
      if (!payload) return
      setCloudState('saving')
      setCloudMessage('Guardando cambios en Supabase...')
      saveAlbum(albumId, payload, getYjsState())
        .then(() => {
          setCloudState('saved')
          setCloudMessage('Cambios sincronizados en la nube.')
        })
        .catch(() => {
          setCloudState('error')
          setCloudMessage('No se pudieron sincronizar los últimos cambios.')
        })
    }, 900)
  }, [album, albumId])

  // Las canciones subidas se recuperan del almacén local y se sirven como blob.
  // Las de la nube se resuelven a una URL firmada (bucket privado).
  useEffect(() => {
    const musicId = activeMusic?.id ?? ''
    const raw = activeMusic?.src.trim() ?? ''
    if (!raw.startsWith(AUDIO_PREFIX)) {
      setResolvedAudio({ musicId, src: raw ? mediaUrl(raw) : '' })
      return
    }
    let cancelled = false
    getAudio(raw.slice(AUDIO_PREFIX.length)).then(blob => {
      if (!blob) {
        if (!cancelled) {
          setResolvedAudio({ musicId, src: '' })
          setMusicNotice('La canción guardada ya no está disponible en este navegador.')
        }
        return
      }
      const objectUrl = URL.createObjectURL(blob)
      if (cancelled) {
        URL.revokeObjectURL(objectUrl)
        return
      }
      setResolvedAudio({ musicId, src: objectUrl })
    }).catch(() => {
      if (!cancelled) setResolvedAudio({ musicId, src: '' })
    })
    return () => { cancelled = true }
  }, [activeMusic, mediaUrl])

  useEffect(() => {
    const audio = audioRef.current
    if (!audio) return
    if (!musicEnabled || !activeMusic) {
      audio.pause()
      if (!activeMusic && musicEnabled) setMusicNotice('No hay una canción asignada a este rango de páginas.')
      return
    }
    // Mientras la canción activa no tenga fuente resuelta se deja sonar la anterior.
    if (resolvedAudio.musicId !== activeMusic.id || !resolvedAudio.src) return
    const resolved = resolvedAudio.src.startsWith('blob:') ? resolvedAudio.src : new URL(resolvedAudio.src, window.location.href).href
    if (audio.src !== resolved) {
      const previous = audio.src
      audio.src = resolvedAudio.src
      audio.load()
      if (previous.startsWith('blob:')) URL.revokeObjectURL(previous)
    }
    audio.play().then(() => setMusicNotice('')).catch(() => {
      setMusicNotice('Pulsa reproducir para escuchar esta canción.')
    })
  }, [activeMusic, resolvedAudio, musicEnabled])

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setSelectedPhoto(null)
      if (!opened || editorOpen || selectedPhoto || coverClosing) return
      if (event.key === 'ArrowRight') changeSpread(1)
      if (event.key === 'ArrowLeft') changeSpread(-1)
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [opened, editorOpen, selectedPhoto, spread, pageCount, coverClosing])

  useEffect(() => () => {
    window.clearTimeout(flipTimerRef.current)
    window.clearTimeout(coverTimerRef.current)
    // Al salir del álbum se guarda sin esperar, para no perder el último cambio.
    window.clearTimeout(saveTimerRef.current)
    const pending = pendingAlbumRef.current
    if (pending && albumId && canEdit) saveAlbum(albumId, pending, getYjsState()).catch(() => undefined)
  }, [])

  function openAlbum() {
    if (coverOpening || coverClosing || opened) return
    setCoverOpening(true)
    window.clearTimeout(coverTimerRef.current)
    coverTimerRef.current = window.setTimeout(() => {
      setOpened(true)
      setCoverOpening(false)
    }, COVER_MS)
  }

  function closeAlbum() {
    if (coverOpening || coverClosing) return
    setCoverClosing(true)
    window.clearTimeout(coverTimerRef.current)
    coverTimerRef.current = window.setTimeout(() => {
      setOpened(false)
      setCoverClosing(false)
      setSpread(0)
    }, COVER_MS)
  }

  function finishOpen() {
    window.clearTimeout(coverTimerRef.current)
    setOpened(true)
    setCoverOpening(false)
  }

  function finishClose() {
    window.clearTimeout(coverTimerRef.current)
    setOpened(false)
    setCoverClosing(false)
    setSpread(0)
  }

  function handleCoverStageAnimationEnd(event: AnimationEvent<HTMLElement>) {
    if (event.animationName !== 'book-settle' && event.animationName !== 'book-unsettle') return
    if (coverOpening) finishOpen()
    if (coverClosing) finishClose()
  }

  function readFileAsDataUrl(file: File) {
    return new Promise<string>((resolve, reject) => {
      const reader = new FileReader()
      reader.onload = () => resolve(String(reader.result))
      reader.onerror = () => reject(reader.error)
      reader.readAsDataURL(file)
    })
  }

  // Valida el archivo (lista blanca, tipo, firma binaria y decodificación) y
  // muestra el motivo del rechazo si no pasa las comprobaciones.
  async function checkFile(file: File, kind: 'image' | 'audio' | 'json') {
    const result = await validateFile(file, kind)
    if (!result.ok) window.alert(result.message)
    return result.ok
  }

  // Imagen única (por ejemplo la portada): se comprime y reescala antes de subirla.
  async function readImageFile(file: File | undefined) {
    if (!file || !(await checkFile(file, 'image'))) return null
    const optimized = await optimizeImageFile(file)
    if (!supabaseEnabled || !albumId) return readFileAsDataUrl(optimized)

    try {
      return await uploadMediaFile(optimized, 'images', albumId)
    } catch {
      window.alert('No se pudo subir la imagen a Supabase. Revisa la configuración del bucket y los permisos.')
      return null
    }
  }

  // Fotografía de página: además de la imagen completa se genera una miniatura
  // para que la cuadrícula cargue rápido; la foto completa se ve al hacer clic.
  async function readImagePair(file: File | undefined): Promise<{ src: string; thumb: string } | null> {
    if (!file || !(await checkFile(file, 'image'))) return null
    const full = await optimizeImageFile(file)
    const thumbFile = file.type === 'image/gif' ? null : await createThumbnailFile(file)

    if (!supabaseEnabled || !albumId) {
      const src = await readFileAsDataUrl(full)
      return { src, thumb: thumbFile ? await readFileAsDataUrl(thumbFile) : src }
    }

    try {
      const src = await uploadMediaFile(full, 'images', albumId)
      if (!src) return null
      const thumb = thumbFile ? await uploadMediaFile(thumbFile, 'images', albumId) : src
      return { src, thumb: thumb || src }
    } catch {
      window.alert('No se pudo subir la imagen a Supabase. Revisa la configuración del bucket y los permisos.')
      return null
    }
  }

  function clearCloudMedia(fileUrl: string) {
    deleteOwnedMedia(fileUrl).catch(() => undefined)
  }

  // Borra del almacén la imagen completa y su miniatura.
  function clearPhotoMedia(src?: string, thumb?: string) {
    if (src) clearCloudMedia(src)
    if (thumb && thumb !== src) clearCloudMedia(thumb)
  }

  // Si el portapapeles trae una imagen, se incrusta; si trae texto (una URL), se pega normal.
  function pasteImageFile(event: ClipboardEvent<HTMLInputElement>, apply: (dataUrl: string) => void) {
    const file = Array.from(event.clipboardData.files).find(item => item.type.startsWith('image/'))
    if (!file) return
    event.preventDefault()
    readImageFile(file).then(result => {
      if (result) apply(result)
    })
  }

  function uploadCover(file?: File) {
    const previous = album.coverImage
    readImageFile(file).then(result => {
      if (!result) return
      if (previous && previous !== result) clearCloudMedia(previous)
      updateAlbum({ coverImage: result })
    })
  }

  function uploadPhoto(file?: File) {
    const target = photoTargetRef.current
    photoTargetRef.current = null
    if (!target) return
    const previous = album.pages[target.pageIndex]?.photos.find(photo => photo.id === target.photoId)
    readImagePair(file).then(result => {
      if (!result) return
      if (previous) clearPhotoMedia(previous.src, previous.thumb)
      updatePhoto(target.pageIndex, target.photoId, { src: result.src, thumb: result.thumb })
    })
  }

  // Pegar una imagen con Ctrl+V en una foto de página (guarda imagen completa + miniatura).
  function pastePhotoImage(event: ClipboardEvent<HTMLInputElement>, pageIndex: number, photo: Photo) {
    const file = Array.from(event.clipboardData.files).find(item => item.type.startsWith('image/'))
    if (!file) return
    event.preventDefault()
    readImagePair(file).then(result => {
      if (!result) return
      clearPhotoMedia(photo.src, photo.thumb)
      updatePhoto(pageIndex, photo.id, { src: result.src, thumb: result.thumb })
    })
  }

  async function storeAudio(musicId: string, file: File) {
    if (!(await checkFile(file, 'audio'))) return
    const previous = album.music.find(item => item.id === musicId)?.src ?? ''

    if (supabaseEnabled && albumId) {
      uploadMediaFile(file, 'audio', albumId).then(result => {
        if (!result) return
        if (previous.startsWith(AUDIO_PREFIX)) {
          deleteAudio(previous.slice(AUDIO_PREFIX.length)).catch(() => undefined)
        } else if (previous) {
          clearCloudMedia(previous)
        }
        updateMusic(musicId, { src: result })
      }).catch(() => {
        window.alert('No se pudo subir la canción a Supabase. Revisa la configuración del bucket y los permisos.')
      })
      return
    }

    const audioId = makeId()
    saveAudio(audioId, file)
      .then(() => {
        if (previous.startsWith(AUDIO_PREFIX)) deleteAudio(previous.slice(AUDIO_PREFIX.length)).catch(() => undefined)
        updateMusic(musicId, { src: AUDIO_PREFIX + audioId })
      })
      .catch(() => {
        window.alert('No se pudo guardar la canción en este navegador. Inténtalo de nuevo.')
      })
  }

  function uploadMusic(file?: File) {
    const musicId = musicTargetRef.current
    musicTargetRef.current = null
    if (!musicId || !file) return
    storeAudio(musicId, file)
  }

  function pasteAudioFile(event: ClipboardEvent<HTMLInputElement>, musicId: string) {
    const file = Array.from(event.clipboardData.files).find(item => item.type.startsWith('audio/'))
    if (!file) return
    event.preventDefault()
    storeAudio(musicId, file)
  }

  function clearAudioSource(item: MusicRange) {
    if (item.src.startsWith(AUDIO_PREFIX)) deleteAudio(item.src.slice(AUDIO_PREFIX.length)).catch(() => undefined)
    if (item.src && !item.src.startsWith(AUDIO_PREFIX)) clearCloudMedia(item.src)
    updateMusic(item.id, { src: '' })
  }

  function removeMusicRange(item: MusicRange) {
    if (item.src.startsWith(AUDIO_PREFIX)) deleteAudio(item.src.slice(AUDIO_PREFIX.length)).catch(() => undefined)
    if (item.src && !item.src.startsWith(AUDIO_PREFIX)) clearCloudMedia(item.src)
    updateAlbum({ music: album.music.filter(entry => entry.id !== item.id) })
  }

  function changeSpread(direction: 1 | -1) {
    if (flipRef.current) return
    const maxSpread = Math.max(0, Math.ceil(pageCount / 2) - 1)
    const next = Math.max(0, Math.min(maxSpread, spread + direction))
    if (next === spread) {
      if (direction === 1 && atLastSpread) closeAlbum()
      if (direction === -1 && atFirstSpread) closeAlbum()
      return
    }
    const dir = direction === 1 ? 'next' : 'prev'
    flipRef.current = dir
    setFlip(dir)
    window.clearTimeout(flipTimerRef.current)
    // Red de seguridad por si el evento de animación no se dispara.
    flipTimerRef.current = window.setTimeout(commitFlip, FLIP_MS + 200)
  }

  function commitFlip() {
    const dir = flipRef.current
    if (!dir) return
    window.clearTimeout(flipTimerRef.current)
    flipRef.current = null
    setSpread(current => dir === 'next' ? current + 1 : Math.max(0, current - 1))
    setFlip(null)
  }

  function handleFlipEnd(event: AnimationEvent<HTMLDivElement>) {
    if (event.animationName === 'flip-next' || event.animationName === 'flip-prev') commitFlip()
  }

  // --- Presencia por campo (resaltado remoto) --------------------------------
  // Identifica el campo de un evento de foco leyendo su atributo data-field.
  function fieldIdOf(target: EventTarget | null): string | null {
    return target instanceof HTMLElement ? target.dataset.field ?? null : null
  }

  // Los eventos de foco burbujean, así que basta un manejador en el panel.
  function handleFieldFocus(event: FocusEvent<HTMLDivElement>) {
    const id = fieldIdOf(event.target)
    if (id) setFocus(id)
  }

  function handleFieldBlur(event: FocusEvent<HTMLDivElement>) {
    const id = fieldIdOf(event.target)
    if (id) setFocus(null)
  }

  // Props de un campo editable: identificador + resaltado si otro lo está editando.
  function fieldProps(id: string): FieldProps {
    const owner = fieldOwners.get(id)
    return owner
      ? { 'data-field': id, className: 'collab-field-remote', style: { '--collab-color': peerColor(owner.key) } as CSSProperties }
      : { 'data-field': id }
  }

  function updateAlbum(patch: Partial<AlbumData>) {
    setAlbum(current => ({ ...current, ...patch }))
  }

  function updateTextColor(key: keyof AlbumTextColors, value: string) {
    setAlbum(current => ({
      ...current,
      textColors: {
        ...DEFAULT_TEXT_COLORS,
        ...current.textColors,
        [key]: value
      }
    }))
  }

  function resetTextColors() {
    updateAlbum({ textColors: DEFAULT_TEXT_COLORS })
  }

  function resetPageTextSizes() {
    updateAlbum({
      pageTitleSize: DEFAULT_PAGE_TITLE_SIZE,
      pageSubtitleSize: DEFAULT_PAGE_SUBTITLE_SIZE,
      pageCaptionSize: DEFAULT_PAGE_CAPTION_SIZE,
      pageTitleSizeMobile: DEFAULT_PAGE_TITLE_SIZE,
      pageSubtitleSizeMobile: DEFAULT_PAGE_SUBTITLE_SIZE,
      pageCaptionSizeMobile: DEFAULT_PAGE_CAPTION_SIZE
    })
  }

  function updatePage(index: number, patch: Partial<AlbumPage>) {
    setAlbum(current => ({
      ...current,
      pages: current.pages.map((page, i) => i === index ? { ...page, ...patch } : page)
    }))
  }

  function addPage() {
    setAlbum(current => ({
      ...current,
      pages: [...current.pages, {
        id: makeId(), type: 'photos', title: 'Nueva página',
        subtitle: 'Añade un subtítulo', midSubtitle: '', photos: []
      }]
    }))
  }

  function togglePageEditor(pageId: string) {
    setExpandedPageEditors(current => ({
      ...current,
      [pageId]: !current[pageId]
    }))
  }

  function moveContentPage(fromIndex: number, toIndex: number) {
    if (fromIndex < 2 || toIndex < 2 || fromIndex === toIndex) return
    setAlbum(current => {
      if (fromIndex >= current.pages.length || toIndex >= current.pages.length) return current
      const pages = [...current.pages]
      const [moved] = pages.splice(fromIndex, 1)
      if (!moved) return current
      pages.splice(toIndex, 0, moved)
      return { ...current, pages }
    })
  }

  function moveContentPageById(sourceId: string, targetId: string, edge: 'before' | 'after' = 'before') {
    if (!sourceId || !targetId || sourceId === targetId) return
    setAlbum(current => {
      const fromIndex = current.pages.findIndex(page => page.id === sourceId)
      if (fromIndex < 2) return current
      const pages = [...current.pages]
      const [moved] = pages.splice(fromIndex, 1)
      if (!moved) return current
      const targetIndex = pages.findIndex(page => page.id === targetId)
      if (targetIndex < 2) return current
      // Al soltar en la mitad inferior de la tarjeta, la página cae justo después.
      pages.splice(edge === 'after' ? targetIndex + 1 : targetIndex, 0, moved)
      return { ...current, pages }
    })
  }

  function handlePageDragStart(event: DragEvent<HTMLDivElement>, pageId: string) {
    setDraggedPageId(pageId)
    setDragOverPageId(pageId)
    event.dataTransfer.effectAllowed = 'move'
    event.dataTransfer.setData('text/plain', pageId)
  }

  function handlePageDragOver(event: DragEvent<HTMLDivElement>, pageId: string) {
    if (!draggedPageId || draggedPageId === pageId) return
    event.preventDefault()
    event.dataTransfer.dropEffect = 'move'
    // Según la mitad de la tarjeta donde esté el cursor, la guía marca arriba o abajo.
    const rect = event.currentTarget.getBoundingClientRect()
    setDragOverPageId(pageId)
    setDropEdge(event.clientY < rect.top + rect.height / 2 ? 'before' : 'after')
  }

  function handlePageDrop(event: DragEvent<HTMLDivElement>, pageId: string) {
    event.preventDefault()
    const sourceId = draggedPageId ?? event.dataTransfer.getData('text/plain')
    moveContentPageById(sourceId, pageId, dropEdge ?? 'before')
    clearPageDragState()
  }

  function clearPageDragState() {
    setDraggedPageId(null)
    setDragOverPageId(null)
    setDropEdge(null)
  }

  function removePage(index: number) {
    if (index < 2) return
    setPendingPageDelete(index)
  }

  function confirmRemovePage() {
    const index = pendingPageDelete
    if (index === null) return
    setAlbum(current => ({ ...current, pages: current.pages.filter((_, i) => i !== index) }))
    setSpread(Math.max(0, Math.floor((Math.min(index, pageCount - 2) - 1) / 2)))
    setPendingPageDelete(null)
  }

  function updatePhoto(pageIndex: number, photoId: string, patch: Partial<Photo>) {
    const page = album.pages[pageIndex]
    if (!page) return
    updatePage(pageIndex, {
      photos: page.photos.map(photo => photo.id === photoId ? { ...photo, ...patch } : photo)
    })
  }

  function addPhoto(pageIndex: number) {
    const page = album.pages[pageIndex]
    if (!page || page.photos.length >= 4) return
    updatePage(pageIndex, {
      photos: [...page.photos, {
        id: makeId(), src: '', caption: 'Nueva fotografía', description: ''
      }]
    })
  }

  function removePhoto(pageIndex: number, photoId: string) {
    setPendingPhotoDelete({ pageIndex, photoId })
  }

  function confirmRemovePhoto() {
    if (!pendingPhotoDelete) return
    const { pageIndex, photoId } = pendingPhotoDelete
    const page = album.pages[pageIndex]
    if (!page) {
      setPendingPhotoDelete(null)
      return
    }
    const target = page.photos.find(photo => photo.id === photoId)
    if (target) clearPhotoMedia(target.src, target.thumb)
    const nextPhotos = page.photos.map(photo => (
      photo.id === photoId ? { ...photo, src: '', thumb: '', caption: '', description: '' } : photo
    ))

    while (nextPhotos.length > 0) {
      const lastPhoto = nextPhotos[nextPhotos.length - 1]
      if (lastPhoto.src.trim() || lastPhoto.caption.trim() || lastPhoto.description.trim()) break
      nextPhotos.pop()
    }

    updatePage(pageIndex, { photos: nextPhotos })
    setPendingPhotoDelete(null)
  }

  function addMusicRange() {
    setAlbum(current => ({
      ...current,
      music: [...current.music, {
        id: makeId(), title: 'Nueva canción', src: '',
        startPage: 3, endPage: Math.max(3, Math.min(current.pages.length, 4))
      }]
    }))
  }

  function updateMusic(id: string, patch: Partial<MusicRange>) {
    setAlbum(current => ({
      ...current,
      music: current.music.map(item => item.id === id ? { ...item, ...patch } : item)
    }))
  }

  function syncAlbumNow() {
    if (!supabaseEnabled || !albumId) return
    setCloudState('saving')
    setCloudMessage('Sincronizando álbum en Supabase...')
    saveAlbum(albumId, album, getYjsState())
      .then(() => {
        setCloudState('saved')
        setCloudMessage('Sincronización completada.')
      })
      .catch(() => {
        setCloudState('error')
        setCloudMessage('No se pudo sincronizar ahora mismo.')
      })
  }

  function exportAlbum() {
    const blob = new Blob([JSON.stringify(album, null, 2)], { type: 'application/json' })
    const url = URL.createObjectURL(blob)
    const anchor = document.createElement('a')
    anchor.href = url
    anchor.download = 'mi-album.json'
    anchor.click()
    URL.revokeObjectURL(url)
  }

  async function importAlbum(file?: File) {
    if (!file || !(await checkFile(file, 'json'))) return
    const reader = new FileReader()
    reader.onload = () => {
      try {
        const parsed = JSON.parse(String(reader.result)) as AlbumData
        if (!parsed.title || !Array.isArray(parsed.pages) || parsed.pages.length < 2) {
          throw new Error('El archivo no parece ser una configuración válida de álbum.')
        }
        replaceAlbum(normalizeAlbum(parsed))
        setSpread(0)
        setMusicEnabled(false)
        setMusicNotice('Álbum importado correctamente.')
      } catch {
        window.alert('No se pudo importar el archivo. Selecciona un JSON exportado desde este álbum.')
      }
    }
    reader.readAsText(file)
  }

  function renderPageContent(page: AlbumPage, side: 'left' | 'right', index: number, interactive: boolean) {
    if (page.type === 'dedication') {
      return (
        <>
          <div className="dedication-page">
            {page.title && <h2>{page.title}</h2>}
            {page.text && <p className="dedication-text">{page.text}</p>}
          </div>
          <span className="page-number">{index + 1}</span>
        </>
      )
    }
    const photoSlots = page.photos.slice(0, 4)
    const topSection = photoSlots.slice(0, 2).filter(photo => photo.src.trim())
    const bottomSection = photoSlots.slice(2, 4).filter(photo => photo.src.trim())
    const hasFilledPhotos = topSection.length > 0 || bottomSection.length > 0
    const showMidSubtitle = Boolean(page.midSubtitle?.trim() && bottomSection.length > 0)
    const renderPhotoCard = (photo: Photo) => interactive ? (
      <button className="photo-card" key={photo.id} onClick={() => setSelectedPhoto({ photo, side })} aria-label={`Ampliar ${photo.caption || 'fotografía'}`}>
        <span className="photo-frame"><SignedImage src={photo.thumb || photo.src} resolve={mediaUrl} alt={photo.caption} loading="lazy" /></span>
        <span className="photo-caption">{photo.caption}</span>
      </button>
    ) : (
      <div className="photo-card" key={photo.id}>
        <span className="photo-frame"><SignedImage src={photo.thumb || photo.src} resolve={mediaUrl} alt={photo.caption} loading="lazy" /></span>
        <span className="photo-caption">{photo.caption}</span>
      </div>
    )

    return (
      <>
        <header className="page-heading">
          <h2>{page.title || 'Un momento especial'}</h2>
          <p>{page.subtitle}</p>
        </header>
        <div className={`photo-layout${topSection.length > 0 && bottomSection.length > 0 ? ' two-sections' : ''}`}>
          {hasFilledPhotos ? (
            <>
              {topSection.length > 0 && (
                <div className={`photo-grid count-${topSection.length} section-${topSection.length}`}>
                  {topSection.map(renderPhotoCard)}
                </div>
              )}
              {showMidSubtitle && (
                <div className="photo-section-subtitle">
                  <span>{page.midSubtitle}</span>
                </div>
              )}
              {bottomSection.length > 0 && (
                <div className={`photo-grid count-${bottomSection.length} section-${bottomSection.length}`}>
                  {bottomSection.map(renderPhotoCard)}
                </div>
              )}
            </>
          ) : (
            <div className="empty-photo-state">
              <ImagePlus size={24} strokeWidth={1.4} />
              <span>Tus fotografías aparecerán aquí</span>
            </div>
          )}
        </div>
        <span className="page-number">{index + 1}</span>
      </>
    )
  }

  function renderStaticPage(page: AlbumPage | undefined, side: 'left' | 'right', index: number) {
    if (!page) return <div className={`paper-page ${side} blank-page`} key={`blank-${side}`} />
    return (
      <div className={`paper-page ${side}`} key={page.id}>
        {renderPageContent(page, side, index, true)}
      </div>
    )
  }

  function renderFlipFace(page: AlbumPage | undefined, index: number, side: 'left' | 'right') {
    return (
      <div className={`paper-page face-page ${side}`}>
        {page ? renderPageContent(page, side, index, false) : null}
      </div>
    )
  }

  return (
    <main className="app-shell" style={albumTextStyles}>
      <TopBar profile={profile} onOpenProfile={onOpenProfile} onBack={onExit} backLabel={mode === 'owner' ? 'Mis álbumes' : 'Salir'}>
        {canEdit && supabaseEnabled && albumId && (
          <CollaboratorsBar peers={collaborators} status={syncStatus} />
        )}
        {canEdit && (
          <>
            {opened && (
              <button className="quiet-button" onClick={() => setEditorOpen(true)}>
                <Pencil size={16} /> Editar álbum
              </button>
            )}
            <button className="icon-button" title="Abrir editor" aria-label="Abrir editor" onClick={() => setEditorOpen(true)}>
              <Settings2 size={18} />
            </button>
          </>
        )}
      </TopBar>

      {!opened || coverClosing ? (
        <section
          className={`cover-stage ${coverOpening ? 'is-opening' : ''} ${coverClosing ? 'is-closing' : ''}`}
          style={{ '--cover-ms': `${COVER_MS}ms` } as CSSProperties}
          onAnimationEnd={handleCoverStageAnimationEnd}
        >
          <div className="intro-copy">
            <p className="eyebrow">TUS RECUERDOS</p>
            <h1>Donde los recuerdos cobran vida<br /><em>y el tiempo se queda contigo.
</em></h1>
            <p className="intro-description">Un álbum para reunir las personas, los lugares y los momentos que siempre querrás conservar.</p>
          </div>
          <div
            className="opening-book"
            role="button"
            tabIndex={0}
            aria-label="Abrir álbum"
            onClick={openAlbum}
            onKeyDown={event => {
              if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); openAlbum() }
            }}
          >
            <div className="book-shadow" />
            {renderStaticPage(album.pages[1], 'right', 1)}
            <div className="opening-cover">
              <div className={`cover-face cover-front ${coverImageFull ? 'cover-image-full' : ''}`}>
                {album.coverImage && <SignedImage className="cover-image" src={album.coverImage} resolve={mediaUrl} alt="" />}
                {!coverImageFull && (
                  <>
                    <span className="cover-inner-border" />
                    <span className="cover-title">{album.title || 'Nuestros recuerdos'}</span>
                    <span className="cover-rule" />
                    <span className="cover-subtitle">{album.subtitle || 'Una historia para conservar'}</span>
                    <span className="cover-stamp">M<br />✳</span>
                  </>
                )}
              </div>
              <div className="cover-face cover-back">
                {renderStaticPage(album.pages[0], 'left', 0)}
                <span className="cover-inside" />
              </div>
              <span className="cover-shade" />
            </div>
          </div>
          <button className="open-hint" onClick={openAlbum}>
            <span>Haz clic para abrir</span><ArrowRight size={15} />
          </button>
        </section>
      ) : (
        <section className="reader-stage">
          <div className="reader-heading">
            <p className="eyebrow">NUESTRA HISTORIA, PÁGINA A PÁGINA</p>
            <h1>{album.title}</h1>
            <p>{album.subtitle}</p>
          </div>
          <div className={`book-spread ${flip ? 'is-flipping' : ''}`}>
            <button
              className="page-edge-hit left"
              type="button"
              aria-label={atFirstSpread ? 'Cerrar álbum' : 'Ir a la página anterior'}
              disabled={busy || coverClosing}
              onClick={() => changeSpread(-1)}
            >
              <ChevronLeft size={20} />
            </button>
            <button
              className="page-edge-hit right"
              type="button"
              aria-label={atLastSpread ? 'Cerrar álbum' : 'Ir a la página siguiente'}
              disabled={busy || coverClosing}
              onClick={() => changeSpread(1)}
            >
              <ChevronRight size={20} />
            </button>
            <div className="book-shadow" />
            <div className="book-pages" style={{ '--flip-ms': `${FLIP_MS}ms` } as CSSProperties}>
              {renderStaticPage(album.pages[staticLeftIndex], 'left', staticLeftIndex)}
              {renderStaticPage(album.pages[staticRightIndex], 'right', staticRightIndex)}
              <div className="book-gutter" />
              {flip && <div className={`flip-cast ${flip}`} />}
              {flip && flipSide && (
                <div className={`flip-sheet ${flip}`} onAnimationEnd={handleFlipEnd}>
                  <div className={`flip-face flip-front ${flipSide}`}>
                    {renderFlipFace(album.pages[frontIndex], frontIndex, flipSide)}
                    <span className="face-shade front-shade" />
                  </div>
                  <div className={`flip-face flip-back ${flipSide === 'right' ? 'left' : 'right'}`}>
                    {renderFlipFace(album.pages[backIndex], backIndex, flipSide === 'right' ? 'left' : 'right')}
                    <span className="face-shade back-shade" />
                  </div>
                </div>
              )}
            </div>
          </div>
          <div className="reader-controls">
            <button className="nav-button" disabled={spread === 0 || busy} onClick={() => changeSpread(-1)}>
              <ChevronLeft size={18} /> Anterior
            </button>
            <span className="page-counter">
              {leftPrintedPage === rightPrintedPage
                ? `Página ${leftPrintedPage} de ${pageCount}`
                : `Páginas ${leftPrintedPage} y ${rightPrintedPage} de ${pageCount}`}
            </span>
            <button className="nav-button" disabled={busy || coverClosing} onClick={() => changeSpread(1)}>
              {atLastSpread ? 'Cerrar álbum' : 'Siguiente'} <ChevronRight size={18} />
            </button>
          </div>
          {(activeMusic || musicNotice) && (
            <div className="reader-bottom">
              {activeMusic && (
                <>
                  <button className={`music-toggle ${musicEnabled ? 'active' : ''}`} onClick={() => {
                    setMusicEnabled(value => !value)
                    setMusicNotice('')
                  }}>
                    <Music2 size={16} /> {musicEnabled ? 'Música activada' : 'Activar música'}
                  </button>
                  <span>{activeMusic.title}</span>
                </>
              )}
              {musicNotice && <span className="music-notice">{musicNotice}</span>}
            </div>
          )}
          <audio ref={audioRef} loop />
        </section>
      )}

      {selectedPhoto && (
        <div className="modal-backdrop" role="presentation" onClick={() => setSelectedPhoto(null)}>
          <section className={`photo-modal description-${selectedPhoto.side}`} role="dialog" aria-modal="true" aria-label={selectedPhoto.photo.caption} onClick={event => event.stopPropagation()}>
            <button className="modal-close" onClick={() => setSelectedPhoto(null)} aria-label="Cerrar"><X size={19} /></button>
            {selectedPhoto.side === 'right' && (
              <div className="modal-description">
                <p className="eyebrow">UN RECUERDO</p>
                <h2>{selectedPhoto.photo.caption}</h2>
                <p>{selectedPhoto.photo.description || 'Este momento merece un lugar especial en nuestra historia.'}</p>
              </div>
            )}
            <div className="modal-image-wrap"><SignedImage src={selectedPhoto.photo.src} resolve={mediaUrl} alt={selectedPhoto.photo.caption} /></div>
            {selectedPhoto.side === 'left' && (
              <div className="modal-description">
                <p className="eyebrow">UN RECUERDO</p>
                <h2>{selectedPhoto.photo.caption}</h2>
                <p>{selectedPhoto.photo.description || 'Este momento merece un lugar especial en nuestra historia.'}</p>
              </div>
            )}
          </section>
        </div>
      )}

      {editorOpen && (
        <div className="editor-backdrop">
          <aside className="editor-panel" aria-label="Editor del álbum">
            <div className="editor-header">
              <div>
                <p className="eyebrow">PERSONALIZACIÓN</p>
                <h2>Editar álbum</h2>
              </div>
              <button className="icon-button" onClick={() => setEditorOpen(false)} aria-label="Cerrar editor"><X size={19} /></button>
            </div>
            <div className="editor-content" onFocus={handleFieldFocus} onBlur={handleFieldBlur}>
              <section className={`editor-section ${coverSectionExpanded ? '' : 'is-collapsed'}`}>
                <h3>
                  <button
                    className="section-collapse-toggle"
                    type="button"
                    aria-expanded={coverSectionExpanded}
                    onClick={() => setCoverSectionExpanded(value => !value)}
                  >
                    <span>Portada</span>
                    <ChevronDown size={15} className={coverSectionExpanded ? '' : 'rotated'} />
                  </button>
                </h3>
                {coverSectionExpanded && (
                  <>
                    <label>Título del álbum<input {...fieldProps('album:title')} value={album.title} onChange={event => updateAlbum({ title: event.target.value })} placeholder="Nuestros recuerdos" /><CollabTag owner={fieldOwners.get('album:title')} /></label>
                    <label>Subtítulo<input {...fieldProps('album:subtitle')} value={album.subtitle} onChange={event => updateAlbum({ subtitle: event.target.value })} placeholder="Una historia para conservar" /><CollabTag owner={fieldOwners.get('album:subtitle')} /></label>
                    <div className="cover-color-block">
                      <label>Color de la portada y los bordes
                        <div className="color-input-row">
                          <input {...fieldProps('album:coverColor')} type="color" value={coverColor} onChange={event => updateAlbum({ coverColor: event.target.value })} aria-label="Color de la portada y los bordes de las páginas" />
                          <input value={coverColor} readOnly aria-label="Código del color de la portada" />
                        </div>
                        <CollabTag owner={fieldOwners.get('album:coverColor')} />
                      </label>
                      <div className="cover-color-presets" role="group" aria-label="Colores predefinidos de la portada">
                        {COVER_COLOR_PRESETS.map(preset => (
                          <button
                            key={preset.value}
                            type="button"
                            className={`cover-color-swatch ${coverColor.toLowerCase() === preset.value ? 'active' : ''}`}
                            style={{ background: preset.value }}
                            onClick={() => updateAlbum({ coverColor: preset.value })}
                            title={preset.name}
                            aria-label={`Usar color ${preset.name}`}
                          />
                        ))}
                      </div>
                    </div>
                    <p className="field-help">El color elegido pinta la portada (con sus tonos) y el marco decorativo de todas las páginas del álbum.</p>
                    <div className="cover-size-row">
                      <div className="cover-size-head">
                        <span>Tamaño de las letras de la portada</span>
                        <div className="segmented">
                          <button type="button" className={coverSizeTarget === 'desktop' ? 'active' : ''} onClick={() => setCoverSizeTarget('desktop')}>Escritorio</button>
                          <button type="button" className={coverSizeTarget === 'mobile' ? 'active' : ''} onClick={() => setCoverSizeTarget('mobile')}>Móvil</button>
                        </div>
                      </div>
                      <div className="cover-size-field">
                        <div className="cover-size-head">
                          <span>Título</span>
                          <span>{(coverSizeTarget === 'desktop' ? coverTitleSize : coverTitleSizeMobile)}%</span>
                        </div>
                        <input
                          type="range"
                          min="60"
                          max="180"
                          step="5"
                          value={coverSizeTarget === 'desktop' ? coverTitleSize : coverTitleSizeMobile}
                          onChange={event => updateAlbum(coverSizeTarget === 'desktop'
                            ? { coverTitleSize: Number(event.target.value) }
                            : { coverTitleSizeMobile: Number(event.target.value) })}
                          aria-label={`Tamaño del título de la portada (${coverSizeTarget === 'desktop' ? 'escritorio' : 'móvil'})`}
                        />
                      </div>
                      <div className="cover-size-field">
                        <div className="cover-size-head">
                          <span>Subtítulo</span>
                          <span>{(coverSizeTarget === 'desktop' ? coverSubtitleSize : coverSubtitleSizeMobile)}%</span>
                        </div>
                        <input
                          type="range"
                          min="60"
                          max="180"
                          step="5"
                          value={coverSizeTarget === 'desktop' ? coverSubtitleSize : coverSubtitleSizeMobile}
                          onChange={event => updateAlbum(coverSizeTarget === 'desktop'
                            ? { coverSubtitleSize: Number(event.target.value) }
                            : { coverSubtitleSizeMobile: Number(event.target.value) })}
                          aria-label={`Tamaño del subtítulo de la portada (${coverSizeTarget === 'desktop' ? 'escritorio' : 'móvil'})`}
                        />
                      </div>
                    </div>
                    <p className="field-help">Elige arriba la vista y ajusta las letras solo en esa. 100% es el tamaño predeterminado de cada vista.</p>
                    <label>URL de imagen para portada<input {...fieldProps('album:coverImage')} value={album.coverImage} onChange={event => updateAlbum({ coverImage: event.target.value })} onPaste={event => pasteImageFile(event, dataUrl => updateAlbum({ coverImage: dataUrl }))} placeholder="https://... o pega con Ctrl+V" /><CollabTag owner={fieldOwners.get('album:coverImage')} /></label>
                    <div className="upload-row">
                      <button className="outline-button" onClick={() => coverFileRef.current?.click()}><Upload size={15} /> Subir desde el dispositivo</button>
                      {album.coverImage && <button className="outline-button" onClick={() => { clearCloudMedia(album.coverImage); updateAlbum({ coverImage: '' }) }}><Trash2 size={15} /> Quitar</button>}
                    </div>
                    <input ref={coverFileRef} type="file" accept={ACCEPT.image} hidden onChange={event => { uploadCover(event.target.files?.[0]); event.target.value = '' }} />
                    {album.coverImage && (
                      <>
                        <div className="media-preview"><SignedImage src={album.coverImage} resolve={mediaUrl} alt="Vista previa de la portada" /></div>
                        <label className="checkbox-field">
                          <input
                            {...fieldProps('album:coverImageFull')}
                            type="checkbox"
                            checked={album.coverImageFull ?? false}
                            onChange={event => updateAlbum({ coverImageFull: event.target.checked })}
                          />
                          <span>Mostrar la imagen completa (sin el título ni el subtítulo encima)</span>
                          <CollabTag owner={fieldOwners.get('album:coverImageFull')} />
                        </label>
                        <p className="field-help">Actívalo si tu imagen ya incluye el nombre y el subtítulo: se verá nítida, sin capas encima. Desactívalo para usar la imagen de fondo con el título y el subtítulo dibujados por el álbum.</p>
                      </>
                    )}
                    <p className="field-help">Pega un enlace directo, pega una imagen con Ctrl+V o súbela desde tu dispositivo. Las imágenes se comprimen y reescalan automáticamente (WebP) antes de subirse. Si Supabase está configurado, las imágenes locales se suben al bucket del usuario.</p>
                  </>
                )}
              </section>

              <section className="editor-section">
                <div className="section-title-row">
                  <h3>Colores del texto</h3>
                  <button className="outline-button small" onClick={resetTextColors}>Restaurar</button>
                </div>
                <p className="field-help">La portada y las páginas tienen colores independientes: puedes usar letras claras sobre una portada oscura y letras oscuras dentro del álbum.</p>
                <p className="editor-subhead">Portada</p>
                <div className="color-editor-grid">
                  <label className="color-field">
                    <span>Título de la portada</span>
                    <div className="color-input-row">
                      <input {...fieldProps('colors:coverTitle')} type="color" value={textColors.coverTitle} onChange={event => updateTextColor('coverTitle', event.target.value)} aria-label="Color del título de la portada" />
                      <input value={textColors.coverTitle} readOnly aria-label="Código del color del título de la portada" />
                    </div>
                    <CollabTag owner={fieldOwners.get('colors:coverTitle')} />
                  </label>
                  <label className="color-field">
                    <span>Subtítulo de la portada</span>
                    <div className="color-input-row">
                      <input {...fieldProps('colors:coverSubtitle')} type="color" value={textColors.coverSubtitle} onChange={event => updateTextColor('coverSubtitle', event.target.value)} aria-label="Color del subtítulo de la portada" />
                      <input value={textColors.coverSubtitle} readOnly aria-label="Código del color del subtítulo de la portada" />
                    </div>
                    <CollabTag owner={fieldOwners.get('colors:coverSubtitle')} />
                  </label>
                </div>
                <p className="editor-subhead">Páginas</p>
                <div className="color-editor-grid">
                  <label className="color-field">
                    <span>Títulos</span>
                    <div className="color-input-row">
                      <input {...fieldProps('colors:pageTitle')} type="color" value={textColors.pageTitle} onChange={event => updateTextColor('pageTitle', event.target.value)} aria-label="Color de títulos de las páginas" />
                      <input value={textColors.pageTitle} readOnly aria-label="Código del color de títulos de las páginas" />
                    </div>
                    <CollabTag owner={fieldOwners.get('colors:pageTitle')} />
                  </label>
                  <label className="color-field">
                    <span>Subtítulos</span>
                    <div className="color-input-row">
                      <input {...fieldProps('colors:pageSubtitle')} type="color" value={textColors.pageSubtitle} onChange={event => updateTextColor('pageSubtitle', event.target.value)} aria-label="Color de subtítulos de las páginas" />
                      <input value={textColors.pageSubtitle} readOnly aria-label="Código del color de subtítulos de las páginas" />
                    </div>
                    <CollabTag owner={fieldOwners.get('colors:pageSubtitle')} />
                  </label>
                  <label className="color-field">
                    <span>Descripción corta</span>
                    <div className="color-input-row">
                      <input {...fieldProps('colors:caption')} type="color" value={textColors.caption} onChange={event => updateTextColor('caption', event.target.value)} aria-label="Color de descripción corta" />
                      <input value={textColors.caption} readOnly aria-label="Código del color de descripción corta" />
                    </div>
                    <CollabTag owner={fieldOwners.get('colors:caption')} />
                  </label>
                  <label className="color-field">
                    <span>Descripción detallada</span>
                    <div className="color-input-row">
                      <input {...fieldProps('colors:description')} type="color" value={textColors.description} onChange={event => updateTextColor('description', event.target.value)} aria-label="Color de descripción detallada" />
                      <input value={textColors.description} readOnly aria-label="Código del color de descripción detallada" />
                    </div>
                    <CollabTag owner={fieldOwners.get('colors:description')} />
                  </label>
                </div>
              </section>

              <section className="editor-section">
                <div className="section-title-row">
                  <h3>Tamaño del texto de las páginas</h3>
                  <button className="outline-button small" onClick={resetPageTextSizes}>Restaurar</button>
                </div>
                <p className="field-help">Ajusta el tamaño de los títulos, subtítulos y descripciones cortas de las páginas. También se aplica a las páginas de dedicatoria: su título sigue a «Título» y su mensaje a «Subtítulo». Usa el selector Escritorio / Móvil de la portada para cambiar de vista; 100% es el tamaño predeterminado de cada una.</p>
                <div className="cover-size-row">
                  <div className="cover-size-field">
                    <div className="cover-size-head">
                      <span>Título</span>
                      <span>{(coverSizeTarget === 'desktop' ? pageTitleSize : pageTitleSizeMobile)}%</span>
                    </div>
                    <input
                      type="range"
                      min="60"
                      max="180"
                      step="5"
                      value={coverSizeTarget === 'desktop' ? pageTitleSize : pageTitleSizeMobile}
                      onChange={event => updateAlbum(coverSizeTarget === 'desktop'
                        ? { pageTitleSize: Number(event.target.value) }
                        : { pageTitleSizeMobile: Number(event.target.value) })}
                      aria-label={`Tamaño del título de las páginas (${coverSizeTarget === 'desktop' ? 'escritorio' : 'móvil'})`}
                    />
                  </div>
                  <div className="cover-size-field">
                    <div className="cover-size-head">
                      <span>Subtítulo</span>
                      <span>{(coverSizeTarget === 'desktop' ? pageSubtitleSize : pageSubtitleSizeMobile)}%</span>
                    </div>
                    <input
                      type="range"
                      min="60"
                      max="180"
                      step="5"
                      value={coverSizeTarget === 'desktop' ? pageSubtitleSize : pageSubtitleSizeMobile}
                      onChange={event => updateAlbum(coverSizeTarget === 'desktop'
                        ? { pageSubtitleSize: Number(event.target.value) }
                        : { pageSubtitleSizeMobile: Number(event.target.value) })}
                      aria-label={`Tamaño del subtítulo de las páginas (${coverSizeTarget === 'desktop' ? 'escritorio' : 'móvil'})`}
                    />
                  </div>
                  <div className="cover-size-field">
                    <div className="cover-size-head">
                      <span>Descripción corta</span>
                      <span>{(coverSizeTarget === 'desktop' ? pageCaptionSize : pageCaptionSizeMobile)}%</span>
                    </div>
                    <input
                      type="range"
                      min="60"
                      max="180"
                      step="5"
                      value={coverSizeTarget === 'desktop' ? pageCaptionSize : pageCaptionSizeMobile}
                      onChange={event => updateAlbum(coverSizeTarget === 'desktop'
                        ? { pageCaptionSize: Number(event.target.value) }
                        : { pageCaptionSizeMobile: Number(event.target.value) })}
                      aria-label={`Tamaño de la descripción corta de las páginas (${coverSizeTarget === 'desktop' ? 'escritorio' : 'móvil'})`}
                    />
                  </div>
                </div>
              </section>

              <section className="editor-section">
                <div className="section-title-row"><h3>Páginas</h3><span className="pill">{album.pages.length}</span></div>
                <p className="field-help">Las dos primeras páginas están reservadas para dedicatorias. Las demás se pueden reordenar con el selector de posición o arrastrando la tarjeta a otro lugar.</p>
                {album.pages.map((page, index) => (
                  <div
                    className={`page-editor-card ${index >= 2 ? 'collapsible' : ''} ${draggedPageId === page.id ? 'dragging' : ''} ${dragOverPageId === page.id && draggedPageId !== page.id && dropEdge ? `drag-over insert-${dropEdge}` : ''}`}
                    key={page.id}
                    draggable={index >= 2}
                    onDragStart={index >= 2 ? event => handlePageDragStart(event, page.id) : undefined}
                    onDragOver={index >= 2 ? event => handlePageDragOver(event, page.id) : undefined}
                    onDrop={index >= 2 ? event => handlePageDrop(event, page.id) : undefined}
                    onDragEnd={index >= 2 ? clearPageDragState : undefined}
                  >
                    <div className="page-editor-heading">
                      <strong>Página {index + 1}</strong>
                      <span>{index < 2 ? 'Dedicatoria' : 'Contenido'}</span>
                      {index >= 2 && <button className="mini-icon danger" onClick={() => removePage(index)} aria-label="Eliminar página"><Trash2 size={14} /></button>}
                    </div>
                    {index < 2 ? (
                      <>
                        <label>Título opcional<input {...fieldProps(`page:${page.id}:title`)} value={page.title} onChange={event => updatePage(index, { title: event.target.value })} placeholder="Para ti..." /><CollabTag owner={fieldOwners.get(`page:${page.id}:title`)} /></label>
                        <label>Dedicatoria<textarea {...fieldProps(`page:${page.id}:text`)} value={page.text ?? ''} onChange={event => updatePage(index, { text: event.target.value })} placeholder="Escribe aquí unas palabras..." rows={3} /><CollabTag owner={fieldOwners.get(`page:${page.id}:text`)} /></label>
                      </>
                    ) : (
                      <>
                        <div className="page-editor-summary">
                          <button
                            className="page-editor-toggle"
                            type="button"
                            onClick={() => togglePageEditor(page.id)}
                            aria-expanded={Boolean(expandedPageEditors[page.id])}
                          >
                            <div className="page-editor-toggle-main">
                              <strong>{page.title || 'Página sin título'}</strong>
                              <span>{page.subtitle || 'Pulsa para editar esta página'}</span>
                            </div>
                            <span className="page-editor-toggle-arrow">
                              {expandedPageEditors[page.id] ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
                            </span>
                          </button>
                          <div className="page-editor-toggle-meta">
                            <label className="page-order-control">
                              <span>Página</span>
                              <select
                                value={index + 1}
                                onChange={event => moveContentPage(index, Number(event.target.value) - 1)}
                              >
                                {album.pages.slice(2).map((_, contentIndex) => {
                                  const pageNumber = contentIndex + 3
                                  return <option key={pageNumber} value={pageNumber}>{pageNumber}</option>
                                })}
                              </select>
                            </label>
                            <span>{page.photos.filter(photo => photo.src.trim()).length} fotos</span>
                            <span className="drag-hint" aria-hidden="true"><GripVertical size={15} /></span>
                          </div>
                        </div>
                        {expandedPageEditors[page.id] && (
                          <>
                            <label>Título<input {...fieldProps(`page:${page.id}:title`)} value={page.title} onChange={event => updatePage(index, { title: event.target.value })} /><CollabTag owner={fieldOwners.get(`page:${page.id}:title`)} /></label>
                            <label>Subtítulo<input {...fieldProps(`page:${page.id}:subtitle`)} value={page.subtitle} onChange={event => updatePage(index, { subtitle: event.target.value })} /><CollabTag owner={fieldOwners.get(`page:${page.id}:subtitle`)} /></label>
                            <label>Subtítulo intermedio (opcional)<input {...fieldProps(`page:${page.id}:midSubtitle`)} value={page.midSubtitle ?? ''} onChange={event => updatePage(index, { midSubtitle: event.target.value })} placeholder="Aparece entre la segunda y la tercera foto" /><CollabTag owner={fieldOwners.get(`page:${page.id}:midSubtitle`)} /></label>
                            <div className="photo-editor-list">
                              {page.photos.map((photo, photoIndex) => (
                                <div className="photo-editor-item" key={photo.id}>
                                  <div className="photo-editor-top"><span>Foto {photoIndex + 1}</span><button className="mini-icon danger" onClick={() => removePhoto(index, photo.id)} aria-label="Eliminar foto"><Trash2 size={13} /></button></div>
                                  {photo.src && <div className="media-preview"><SignedImage src={photo.src} resolve={mediaUrl} alt="" /></div>}
                                  <label>URL de la imagen<input {...fieldProps(`photo:${photo.id}:src`)} value={photo.src} onChange={event => updatePhoto(index, photo.id, { src: event.target.value, thumb: '' })} onPaste={event => pastePhotoImage(event, index, photo)} placeholder="https://... o pega con Ctrl+V" /><CollabTag owner={fieldOwners.get(`photo:${photo.id}:src`)} /></label>
                                  <div className="upload-row">
                                    <button className="outline-button" onClick={() => { photoTargetRef.current = { pageIndex: index, photoId: photo.id }; photoFileRef.current?.click() }}><Upload size={15} /> Subir desde el dispositivo</button>
                                    {photo.src && <button className="outline-button" onClick={() => { clearPhotoMedia(photo.src, photo.thumb); updatePhoto(index, photo.id, { src: '', thumb: '' }) }}><Trash2 size={15} /> Quitar</button>}
                                  </div>
                                  <label>Descripción breve<input {...fieldProps(`photo:${photo.id}:caption`)} value={photo.caption} onChange={event => updatePhoto(index, photo.id, { caption: event.target.value })} /><CollabTag owner={fieldOwners.get(`photo:${photo.id}:caption`)} /></label>
                                  <label>Descripción extensa<textarea {...fieldProps(`photo:${photo.id}:description`)} value={photo.description} onChange={event => updatePhoto(index, photo.id, { description: event.target.value })} rows={2} /><CollabTag owner={fieldOwners.get(`photo:${photo.id}:description`)} /></label>
                                </div>
                              ))}
                            </div>
                            <button className="outline-button full" disabled={page.photos.length >= 4} onClick={() => addPhoto(index)}><Plus size={15} /> Añadir fotografía ({page.photos.length}/4)</button>
                          </>
                        )}
                      </>
                    )}
                  </div>
                ))}
                <input ref={photoFileRef} type="file" accept={ACCEPT.image} hidden onChange={event => { uploadPhoto(event.target.files?.[0]); event.target.value = '' }} />
                <button className="outline-button full" onClick={addPage}><Plus size={16} /> Añadir página de fotografías</button>
              </section>

              <section className="editor-section">
                <div className="section-title-row"><h3>Música por páginas</h3><Music2 size={16} /></div>
                <p className="field-help">Pega un enlace directo a un archivo de audio compatible, como MP3, o sube una canción desde tu dispositivo. Con Supabase, las canciones locales se suben al bucket del usuario; sin Supabase, se quedan en este navegador.</p>
                {album.music.map((item) => (
                  <div className="page-editor-card music-card" key={item.id}>
                    <div className="page-editor-heading">
                      <strong>{item.title || 'Canción'}</strong>
                      <button className="mini-icon danger" onClick={() => removeMusicRange(item)} aria-label="Eliminar canción"><Trash2 size={14} /></button>
                    </div>
                    <label>Nombre<input {...fieldProps(`music:${item.id}:title`)} value={item.title} onChange={event => updateMusic(item.id, { title: event.target.value })} /><CollabTag owner={fieldOwners.get(`music:${item.id}:title`)} /></label>
                    {item.src.startsWith(AUDIO_PREFIX) ? (
                      <p className="stored-media"><Music2 size={13} /> Canción guardada en este navegador</p>
                    ) : (
                      <label>URL del audio<input {...fieldProps(`music:${item.id}:src`)} value={item.src} onChange={event => updateMusic(item.id, { src: event.target.value })} onPaste={event => pasteAudioFile(event, item.id)} placeholder="https://.../cancion.mp3 o pega con Ctrl+V" /><CollabTag owner={fieldOwners.get(`music:${item.id}:src`)} /></label>
                    )}
                    <div className="upload-row">
                      <button className="outline-button" onClick={() => { musicTargetRef.current = item.id; musicFileRef.current?.click() }}><Upload size={15} /> Subir desde el dispositivo</button>
                      {item.src && <button className="outline-button" onClick={() => clearAudioSource(item)}><Trash2 size={15} /> Quitar</button>}
                    </div>
                    <div className="range-fields">
                      <label>Página inicial<input type="number" min={1} max={album.pages.length} value={item.startPage} onChange={event => updateMusic(item.id, { startPage: Math.max(1, Math.min(album.pages.length, Number(event.target.value))) })} /></label>
                      <label>Página final<input type="number" min={1} max={album.pages.length} value={item.endPage} onChange={event => updateMusic(item.id, { endPage: Math.max(item.startPage, Math.min(album.pages.length, Number(event.target.value))) })} /></label>
                    </div>
                  </div>
                ))}
                <input ref={musicFileRef} type="file" accept={ACCEPT.audio} hidden onChange={event => { uploadMusic(event.target.files?.[0]); event.target.value = '' }} />
                <button className="outline-button full" onClick={addMusicRange}><Plus size={15} /> Añadir canción</button>
              </section>
            </div>
            <div className="editor-footer">
              {storageError
                ? <span className="storage-warning"><TriangleAlert size={14} /> Sin espacio: los últimos cambios no se guardaron</span>
                : <span><Check size={14} /> Guardado automático en este navegador</span>}
              <span className={`cloud-status cloud-${cloudState}`}>
                {supabaseEnabled ? <Cloud size={14} /> : <CloudOff size={14} />}
                {supabaseEnabled ? cloudMessage || 'Supabase configurado.' : 'Supabase no configurado: seguimos en modo local.'}
              </span>
              <div className="footer-actions">
                {supabaseEnabled && albumId && <button className="outline-button" onClick={syncAlbumNow}>Sincronizar ahora</button>}
                <button className="outline-button" onClick={exportAlbum}><Upload size={15} /> Exportar JSON</button>
                <button className="outline-button" onClick={() => importRef.current?.click()}><ArrowLeft size={15} /> Importar</button>
                <input ref={importRef} type="file" accept={ACCEPT.json} hidden onChange={event => importAlbum(event.target.files?.[0])} />
              </div>
              <p className="field-help">El JSON sigue siendo una copia de seguridad útil, pero la fuente principal es Supabase. Si quitas o reemplazas un archivo subido al bucket, se borra también del almacenamiento.</p>
            </div>
          </aside>
          <button className="editor-dismiss" onClick={() => setEditorOpen(false)} aria-label="Cerrar editor" />
        </div>
      )}

      {pendingPageDelete !== null && (
        <div className="confirm-backdrop" role="presentation" onClick={() => setPendingPageDelete(null)}>
          <section className="confirm-card" role="dialog" aria-modal="true" aria-label="Eliminar página" onClick={event => event.stopPropagation()}>
            <h3>Eliminar página</h3>
            <p>¿Seguro que quieres eliminar la página {pendingPageDelete + 1}? Las fotos y textos de esa página se perderán. Esta acción no se puede deshacer.</p>
            <HoldToConfirmButton label="Mantén para eliminar" onConfirm={confirmRemovePage} />
            <button type="button" className="auth-link confirm-cancel" onClick={() => setPendingPageDelete(null)}>Cancelar</button>
          </section>
        </div>
      )}

      {pendingPhotoDelete && (
        <div className="confirm-backdrop" role="presentation" onClick={() => setPendingPhotoDelete(null)}>
          <section className="confirm-card" role="dialog" aria-modal="true" aria-label="Eliminar fotografía" onClick={event => event.stopPropagation()}>
            <h3>Eliminar fotografía</h3>
            <p>¿Seguro que quieres eliminar esta fotografía de la página {pendingPhotoDelete.pageIndex + 1}? Esta acción no se puede deshacer.</p>
            <div className="confirm-actions">
              <button type="button" className="outline-button" onClick={() => setPendingPhotoDelete(null)}>Cancelar</button>
              <button type="button" className="auth-submit compact" onClick={confirmRemovePhoto}><Trash2 size={15} /> Eliminar</button>
            </div>
          </section>
        </div>
      )}

      {canEdit && <AppFooter />}
    </main>
  )
}

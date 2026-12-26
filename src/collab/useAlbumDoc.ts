import { useCallback, useEffect, useRef, useState } from 'react'
import * as Y from 'yjs'
import type { AlbumData } from '../types'
import { supabase } from '../supabase'
import {
  applyAlbumToDoc,
  applyStateFromBase64,
  encodeStateAsBase64,
  toAlbumData
} from './albumDoc'
import {
  createAlbumSync,
  createSupabaseAlbumTransport,
  type AlbumTransport,
  type Peer,
  type SyncStatus
} from './realtimeProvider'

// Puente entre el editor (que trabaja con objetos `AlbumData` planos) y el
// documento CRDT de Yjs. `setAlbum` acepta el mismo contrato que un `useState`
// (valor nuevo o función `actual => siguiente`), pero escribe cambios
// granulares en el documento: dos personas pueden editar el mismo álbum a la
// vez sin pisarse. La sincronización en tiempo real se activa con `syncEnabled`
// (solo en modo edición) y solo después de cargar el álbum desde el servidor,
// para no difundir un estado provisional.

export type UseAlbumDocOptions = {
  /** Id del álbum; null en modo local. */
  albumId: string | null
  /** Contenido provisional para no arrancar en blanco (p. ej. la copia local). */
  initial: AlbumData
  /** Si es true, abre el canal privado y sincroniza con los demás clientes. */
  syncEnabled: boolean
  /** Clave de presencia que identifica al cliente (normalmente el id de usuario). */
  presenceKey?: string
  /** Nombre visible en la presencia (para los avatares de colaboradores). */
  presenceName?: string
  /** Avatar visible en la presencia. */
  presenceAvatar?: string | null
}

export type UseAlbumDocResult = {
  /** Vista plana del documento, actualizada con cada cambio local o remoto. */
  album: AlbumData
  /** Aplica un cambio (valor o función) sobre el documento. */
  setAlbum: (next: AlbumData | ((current: AlbumData) => AlbumData)) => void
  /** Sustituye todo el contenido, por ejemplo al cargar o importar un álbum. */
  replaceAlbum: (next: AlbumData) => void
  /** Restaura el documento desde su instantánea CRDT (columna yjs_state). */
  replaceFromState: (state: string) => void
  /** Instantánea CRDT lista para guardar en yjs_state. */
  getYjsState: () => string
  /** Estado de la conexión en tiempo real. */
  syncStatus: SyncStatus
  /** Clientes conectados al mismo álbum (incluido uno mismo). */
  peers: Peer[]
  /**
   * Publica en la presencia el campo que se está editando (o null al salir).
   * Los demás clientes pueden resaltarlo con el color del colaborador.
   */
  setFocus: (field: string | null) => void
}

export function useAlbumDoc(options: UseAlbumDocOptions): UseAlbumDocResult {
  const { albumId, initial, syncEnabled, presenceKey, presenceName, presenceAvatar } = options

  // El documento se reemplaza al cargar el álbum (así no se mezcla el contenido
  // provisional con el del servidor). Por eso vive en el estado, no en una ref.
  const [doc, setDoc] = useState<Y.Doc>(() => {
    const created = new Y.Doc()
    applyAlbumToDoc(created, initial)
    return created
  })
  const [album, setAlbumState] = useState<AlbumData>(() => toAlbumData(doc))
  const [syncStatus, setSyncStatus] = useState<SyncStatus>('connecting')
  const [peers, setPeers] = useState<Peer[]>([])

  // `getYjsState` debe seguir funcionando aunque el documento se reemplace,
  // (por ejemplo, desde el efecto de desmontaje del editor).
  const docRef = useRef(doc)
  docRef.current = doc
  const getYjsState = useCallback(() => encodeStateAsBase64(docRef.current), [])
  // Transporte activo, para publicar la presencia sin reabrir el canal.
  const transportRef = useRef<AlbumTransport | null>(null)

  // La interfaz se vuelve a renderizar con cada cambio del documento.
  useEffect(() => {
    const onChange = () => setAlbumState(toAlbumData(doc))
    doc.on('update', onChange)
    return () => { doc.off('update', onChange) }
  }, [doc])

  // Sincronización en tiempo real y presencia por un canal privado por álbum.
  useEffect(() => {
    if (!syncEnabled || !albumId || !supabase) {
      setPeers([])
      transportRef.current = null
      return
    }
    const presence = presenceKey
      ? { key: presenceKey, name: presenceName ?? '', avatarUrl: presenceAvatar ?? null }
      : undefined
    const transport = createSupabaseAlbumTransport({ supabase, albumId, presence })
    transportRef.current = transport
    transport.onPeers(setPeers)
    const sync = createAlbumSync(doc, transport)
    const unsubscribe = sync.onStatus(setSyncStatus)
    setSyncStatus(sync.getStatus())
    return () => {
      unsubscribe()
      sync.destroy()
      transportRef.current = null
    }
  }, [doc, syncEnabled, albumId, presenceKey, presenceName, presenceAvatar])

  // Publica el campo que se está editando (o null) para el resaltado remoto.
  const setFocus = useCallback((field: string | null) => {
    transportRef.current?.updatePresence({ field })
  }, [])

  const setAlbum = useCallback((next: AlbumData | ((current: AlbumData) => AlbumData)) => {
    const current = toAlbumData(doc)
    applyAlbumToDoc(doc, typeof next === 'function' ? next(current) : next)
  }, [doc])

  const replaceAlbum = useCallback((next: AlbumData) => {
    const created = new Y.Doc()
    applyAlbumToDoc(created, next)
    setDoc(created)
    setAlbumState(toAlbumData(created))
  }, [])

  const replaceFromState = useCallback((state: string) => {
    const created = new Y.Doc()
    applyStateFromBase64(created, state)
    setDoc(created)
    setAlbumState(toAlbumData(created))
  }, [])

  return { album, setAlbum, replaceAlbum, replaceFromState, getYjsState, syncStatus, peers, setFocus }
}

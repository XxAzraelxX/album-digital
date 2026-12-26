import * as Y from 'yjs'
import type { SupabaseClient } from '@supabase/supabase-js'
import { base64ToBytes, bytesToBase64, encodeStateAsBase64 } from './albumDoc.ts'

// Sincronización del álbum entre varios clientes sobre Supabase Realtime.
//
// `createAlbumSync` implementa el protocolo de sincronización de Yjs de forma
// independiente del transporte; `createSupabaseAlbumTransport` es la
// implementación del transporte sobre un canal de Realtime. Esta separación
// permite probar el protocolo sin red y sin Supabase.
//
// Protocolo (mensajes sobre el canal `album:<id>`):
//   • sync-request  → un cliente recién conectado pide el estado completo.
//   • sync-response → respuesta con el estado completo (para el que llega tarde).
//   • update        → actualización incremental de las ediciones en curso.
//
// Al conectarse, cada cliente pide el estado completo y además ofrece el suyo:
// así convergen tanto quien entra después como quien ya estaba dentro.
//
// Además del documento, el canal mantiene la *presencia*: cada cliente publica
// su identidad (nombre y avatar) y recibe la lista de quienes están conectados.

export type SyncStatus = 'connecting' | 'connected' | 'disconnected'

export type SyncMessage =
  | { type: 'sync-request' }
  | { type: 'sync-response'; update: string }
  | { type: 'update'; update: string }

// Presencia: quién está conectado al mismo álbum en este momento. Sirve para
// mostrar avatares y para saber cuántas personas más están editando.
export type Peer = PeerIdentity & {
  /** Campo que esta persona está editando ahora mismo (null si ninguno). */
  field: string | null
}

/** Identidad propia que cada cliente publica en el canal. */
export type PeerIdentity = {
  /** Clave de presencia (normalmente el id del usuario). */
  key: string
  /** Nombre para mostrar. */
  name: string
  /** URL del avatar, si la hay. */
  avatarUrl: string | null
}

export type AlbumTransport = {
  send(message: SyncMessage): void
  onMessage(handler: (message: SyncMessage) => void): void
  onStatus(handler: (status: SyncStatus) => void): void
  /** Recibe la lista de clientes conectados cada vez que cambia. */
  onPeers(handler: (peers: Peer[]) => void): void
  /** Actualiza la presencia propia (el campo que se está editando). */
  updatePresence(patch: { field?: string | null }): void
  destroy(): void
}

export type AlbumSync = {
  getStatus(): SyncStatus
  onStatus(handler: (status: SyncStatus) => void): () => void
  destroy(): void
}

// Origen que marca las actualizaciones recibidas de otro cliente: evita
// retransmitirlas y, con ello, los bucles de eco.
const REMOTE_ORIGIN = {}

function isSyncMessage(value: unknown): value is SyncMessage {
  if (!value || typeof value !== 'object') return false
  const type = (value as { type?: unknown }).type
  return type === 'sync-request' || type === 'sync-response' || type === 'update'
}

/**
 * Conecta un documento Yjs a un transporte e intercambia actualizaciones con
 * los demás clientes del mismo álbum.
 */
export function createAlbumSync(doc: Y.Doc, transport: AlbumTransport): AlbumSync {
  const statusHandlers = new Set<(status: SyncStatus) => void>()
  let status: SyncStatus = 'connecting'

  const sendFullState = () => {
    transport.send({ type: 'sync-response', update: encodeStateAsBase64(doc) })
  }

  const handleLocalUpdate = (update: Uint8Array, origin: unknown) => {
    // Solo se retransmiten las ediciones propias; las remotas ya vienen de otro.
    if (origin === REMOTE_ORIGIN) return
    transport.send({ type: 'update', update: bytesToBase64(update) })
  }

  doc.on('update', handleLocalUpdate)

  transport.onMessage(message => {
    if (message.type === 'sync-request') {
      sendFullState()
      return
    }
    // Las actualizaciones se aplican marcadas como remotas.
    Y.applyUpdate(doc, base64ToBytes(message.update), REMOTE_ORIGIN)
  })

  transport.onStatus(next => {
    status = next
    if (next === 'connected') {
      transport.send({ type: 'sync-request' })
      sendFullState()
    }
    for (const handler of statusHandlers) handler(status)
  })

  return {
    getStatus: () => status,
    onStatus: handler => {
      statusHandlers.add(handler)
      return () => { statusHandlers.delete(handler) }
    },
    destroy: () => {
      doc.off('update', handleLocalUpdate)
      statusHandlers.clear()
      transport.destroy()
    }
  }
}

// --- Transporte sobre Supabase Realtime -------------------------------------

type AlbumChannelConfig = {
  broadcast: { self: boolean }
  private: boolean
  presence?: { key: string }
}

export type SupabaseTransportOptions = {
  supabase: SupabaseClient
  albumId: string
  /** Identidad que este cliente publica en el canal (para la presencia). */
  presence?: PeerIdentity
  /** Canal privado: exige las políticas de Realtime en la base de datos. */
  privateChannel?: boolean
}

/** Transporte que mueve los mensajes de sincronización por un canal de Realtime. */
export function createSupabaseAlbumTransport(options: SupabaseTransportOptions): AlbumTransport {
  const { supabase, albumId, presence, privateChannel = true } = options

  let messageHandler: (message: SyncMessage) => void = () => {}
  let statusHandler: (status: SyncStatus) => void = () => {}
  let peersHandler: (peers: Peer[]) => void = () => {}
  let subscribed = false
  // Campo propio que se publica en la presencia (para el resaltado remoto).
  let field: string | null = null

  const config: AlbumChannelConfig = { broadcast: { self: false }, private: privateChannel }
  if (presence) config.presence = { key: presence.key }

  const channel = supabase.channel(`album:${albumId}`, { config })

  // Reproduce la presencia propia completa (identidad + campo en edición).
  const trackPresence = () => {
    if (!presence) return
    void channel.track({ name: presence.name, avatarUrl: presence.avatarUrl, field })
  }

  // La presencia la mantiene Realtime: aquí solo se traduce su estado a la
  // lista de clientes conectados (clave, nombre, avatar y campo en edición).
  const emitPeers = () => {
    const state = channel.presenceState() as unknown as Record<
      string,
      Array<{ name?: string; avatarUrl?: string | null; field?: string | null }>
    >
    const peers: Peer[] = Object.entries(state).map(([key, entries]) => {
      const meta = entries[entries.length - 1] ?? {}
      return { key, name: meta.name ?? '', avatarUrl: meta.avatarUrl ?? null, field: meta.field ?? null }
    })
    peersHandler(peers)
  }

  channel.on('broadcast', { event: 'yjs' }, incoming => {
    if (isSyncMessage(incoming.payload)) messageHandler(incoming.payload)
  })

  if (presence) channel.on('presence', { event: 'sync' }, emitPeers)

  channel.subscribe(next => {
    const state = next as string
    if (state === 'SUBSCRIBED') {
      subscribed = true
      statusHandler('connected')
      if (presence) {
        // Publica la identidad propia y refresca la lista de conectados.
        trackPresence()
        emitPeers()
      }
    } else if (state === 'CHANNEL_ERROR' || state === 'TIMED_OUT' || state === 'CLOSED') {
      subscribed = false
      statusHandler('disconnected')
    }
  })

  return {
    send: message => { void channel.send({ type: 'broadcast', event: 'yjs', payload: message }) },
    onMessage: handler => { messageHandler = handler },
    onStatus: handler => { statusHandler = handler },
    onPeers: handler => { peersHandler = handler },
    updatePresence: patch => {
      if (!presence) return
      if (patch.field !== undefined) field = patch.field
      if (subscribed) trackPresence()
    },
    destroy: () => {
      subscribed = false
      void supabase.removeChannel(channel)
    }
  }
}

import assert from 'node:assert/strict'
import test from 'node:test'
import * as Y from 'yjs'
import { seedYDoc, toAlbumData } from './albumDoc.ts'
import { createAlbumSync } from './realtimeProvider.ts'
import type { AlbumTransport, SyncMessage, SyncStatus } from './realtimeProvider.ts'
import type { AlbumData } from '../types'

const sample: AlbumData = {
  title: 'Verano 2026',
  subtitle: 'Recuerdos',
  coverImage: 'https://cdn.example.com/cover.jpg',
  pages: [
    { id: 'p1', type: 'dedication', title: 'Para ti', subtitle: '', photos: [] },
    { id: 'p2', type: 'photos', title: 'La playa', subtitle: '', photos: [] }
  ],
  music: []
}

// Canal de mensajería en memoria que reemplaza a Supabase Realtime en las pruebas.
function createHub() {
  const clients = new Set<{ deliver(message: SyncMessage): void }>()
  let messages = 0
  return {
    join(client: { deliver(message: SyncMessage): void }) { clients.add(client) },
    leave(client: { deliver(message: SyncMessage): void }) { clients.delete(client) },
    broadcast(from: { deliver(message: SyncMessage): void }, message: SyncMessage) {
      messages += 1
      for (const client of clients) if (client !== from) client.deliver(message)
    },
    get count() { return messages },
    reset() { messages = 0 }
  }
}

type FakeTransport = AlbumTransport & { connect(): void; disconnect(): void }

function createFakeTransport(hub: ReturnType<typeof createHub>): FakeTransport {
  let onMessage: (message: SyncMessage) => void = () => {}
  let onStatus: (status: SyncStatus) => void = () => {}
  const client = { deliver: (message: SyncMessage) => onMessage(message) }
  return {
    send: message => hub.broadcast(client, message),
    onMessage: handler => { onMessage = handler },
    onStatus: handler => { onStatus = handler },
    onPeers: () => {},
    updatePresence: () => {},
    destroy: () => hub.leave(client),
    connect: () => { hub.join(client); onStatus('connected') },
    disconnect: () => hub.leave(client)
  }
}

test('quien entra después recibe el estado completo del álbum', () => {
  const hub = createHub()
  const docA = seedYDoc(sample)
  const transportA = createFakeTransport(hub)
  createAlbumSync(docA, transportA)
  transportA.connect()

  const docB = new Y.Doc()
  const transportB = createFakeTransport(hub)
  createAlbumSync(docB, transportB)
  transportB.connect()

  assert.deepEqual(toAlbumData(docB), sample)
})

test('las ediciones llegan al otro cliente en ambos sentidos', () => {
  const hub = createHub()
  const docA = seedYDoc(sample)
  const transportA = createFakeTransport(hub)
  createAlbumSync(docA, transportA)
  transportA.connect()

  const docB = new Y.Doc()
  const transportB = createFakeTransport(hub)
  createAlbumSync(docB, transportB)
  transportB.connect()

  docA.getMap('album').set('title', 'Desde A')
  assert.equal(toAlbumData(docB).title, 'Desde A')

  const pagesB = docB.getMap('album').get('pages') as Y.Array<Y.Map<unknown>>
  pagesB.get(1).set('title', 'Desde B')
  assert.equal(toAlbumData(docA).pages[1].title, 'Desde B')
  assert.deepEqual(toAlbumData(docA), toAlbumData(docB))
})

test('las actualizaciones remotas no se retransmiten (sin bucles de eco)', () => {
  const hub = createHub()
  const docA = seedYDoc(sample)
  const transportA = createFakeTransport(hub)
  createAlbumSync(docA, transportA)
  transportA.connect()

  const docB = new Y.Doc()
  const transportB = createFakeTransport(hub)
  createAlbumSync(docB, transportB)
  transportB.connect()

  hub.reset()
  docA.getMap('album').set('title', 'Una sola vez')
  assert.equal(hub.count, 1)
})

test('al reconectar se recupera lo ocurrido mientras estaba desconectado', () => {
  const hub = createHub()
  const docA = seedYDoc(sample)
  const transportA = createFakeTransport(hub)
  createAlbumSync(docA, transportA)
  transportA.connect()

  const docB = new Y.Doc()
  const transportB = createFakeTransport(hub)
  createAlbumSync(docB, transportB)
  transportB.connect()

  transportB.disconnect()
  docA.getMap('album').set('title', 'Mientras B estaba fuera')
  assert.equal(toAlbumData(docB).title, sample.title)

  transportB.connect()
  assert.equal(toAlbumData(docB).title, 'Mientras B estaba fuera')
})

test('tres clientes que editan a la vez convergen al mismo documento', () => {
  const hub = createHub()
  const docs = [seedYDoc(sample), new Y.Doc(), new Y.Doc()]
  const transports = docs.map(doc => {
    const transport = createFakeTransport(hub)
    createAlbumSync(doc, transport)
    transport.connect()
    return transport
  })

  // Cada cliente toca una parte distinta del álbum.
  docs[0].getMap('album').set('title', 'Portada de A')
  const pagesB = docs[1].getMap('album').get('pages') as Y.Array<Y.Map<unknown>>
  pagesB.get(1).set('title', 'Página de B')
  const pagesC = docs[2].getMap('album').get('pages') as Y.Array<Y.Map<unknown>>
  pagesC.get(0).set('subtitle', 'De C')

  const result = toAlbumData(docs[0])
  assert.equal(result.title, 'Portada de A')
  assert.equal(result.pages[1].title, 'Página de B')
  assert.equal(result.pages[0].subtitle, 'De C')
  assert.deepEqual(toAlbumData(docs[1]), result)
  assert.deepEqual(toAlbumData(docs[2]), result)

  transports.forEach(transport => transport.disconnect())
})

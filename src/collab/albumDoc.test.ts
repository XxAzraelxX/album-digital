import assert from 'node:assert/strict'
import test from 'node:test'
import * as Y from 'yjs'
import { applyAlbumToDoc, applyState, applyStateFromBase64, encodeState, encodeStateAsBase64, seedYDoc, toAlbumData } from './albumDoc.ts'
import type { AlbumData, AlbumPage } from '../types'

// Álbum de ejemplo que cubre valores presentes y omitidos (opcionales sin valor).
const sample: AlbumData = {
  title: 'Verano 2026',
  subtitle: 'Recuerdos de la playa',
  coverImage: 'https://cdn.example.com/cover.jpg',
  coverColor: '#33506e',
  coverImageFull: true,
  textColors: {
    coverTitle: '#ffffff',
    coverSubtitle: '#eadfce',
    pageTitle: '#44352a',
    pageSubtitle: '#9a8d7e',
    caption: '#5a4c3f',
    description: '#766c60'
  },
  coverTitleSize: 120,
  coverSubtitleSize: 90,
  coverTitleSizeMobile: 110,
  coverSubtitleSizeMobile: 80,
  pageTitleSize: 100,
  pageSubtitleSize: 100,
  pageCaptionSize: 100,
  pageTitleSizeMobile: 95,
  pageSubtitleSizeMobile: 95,
  pageCaptionSizeMobile: 95,
  pages: [
    {
      id: 'p1',
      type: 'dedication',
      title: 'Para ti',
      subtitle: '',
      midSubtitle: 'Con cariño',
      text: 'Gracias por tanto.',
      photos: []
    },
    {
      id: 'p2',
      type: 'photos',
      title: 'La playa',
      subtitle: 'Julio',
      photos: [
        {
          id: 'f1',
          src: 'https://cdn.example.com/1.jpg',
          thumb: 'https://cdn.example.com/1t.jpg',
          caption: 'Amanecer',
          description: 'Primera luz del día'
        },
        { id: 'f2', src: 'https://cdn.example.com/2.jpg', caption: 'La ola', description: '' }
      ]
    }
  ],
  music: [
    { id: 'm1', title: 'Brisa', src: 'https://cdn.example.com/song.mp3', startPage: 1, endPage: 3 }
  ]
}

test('el álbum sobrevive el viaje AlbumData → Y.Doc → AlbumData', () => {
  const doc = seedYDoc(sample)
  assert.deepEqual(toAlbumData(doc), sample)
})

test('un álbum sin campos opcionales no los inventa al reconstruirse', () => {
  const minimal: AlbumData = {
    title: 'Mínimo',
    subtitle: '',
    coverImage: '',
    pages: [],
    music: []
  }
  const result = toAlbumData(seedYDoc(minimal))
  assert.deepEqual(result, minimal)
  assert.equal('textColors' in result, false)
  assert.equal('coverTitleSize' in result, false)
  assert.equal('coverColor' in result, false)
  assert.equal('coverImageFull' in result, false)
})

test('el estado se serializa a base64 y se restaura intacto', () => {
  const doc = seedYDoc(sample)
  const restored = new Y.Doc()
  applyStateFromBase64(restored, encodeStateAsBase64(doc))
  assert.deepEqual(toAlbumData(restored), sample)
})

test('dos documentos con ediciones distintas se fusionan sin perder datos', () => {
  // Un documento se siembra y el otro carga su estado (como haría quien entra
  // después al álbum). Así no hay escrituras duplicadas: solo ediciones reales.
  const docA = seedYDoc(sample)
  const docB = new Y.Doc()
  applyState(docB, encodeState(docA))

  // A cambia el título de la portada; B cambia el título de la segunda página.
  docA.getMap('album').set('title', 'Verano 2026 (A)')
  const pagesB = docB.getMap('album').get('pages') as Y.Array<Y.Map<unknown>>
  pagesB.get(1).set('title', 'La playa (B)')

  // Intercambio de actualizaciones, como haría el canal de Realtime.
  Y.applyUpdate(docA, Y.encodeStateAsUpdate(docB))
  Y.applyUpdate(docB, Y.encodeStateAsUpdate(docA))

  assert.equal(toAlbumData(docA).title, 'Verano 2026 (A)')
  assert.equal(toAlbumData(docA).pages[1].title, 'La playa (B)')
  assert.deepEqual(toAlbumData(docA), toAlbumData(docB))
})

// --- Reconciliación (applyAlbumToDoc) ---------------------------------------

test('aplicar el mismo álbum deja el documento idéntico', () => {
  const doc = new Y.Doc()
  applyAlbumToDoc(doc, sample)
  applyAlbumToDoc(doc, sample)
  assert.deepEqual(toAlbumData(doc), sample)
})

test('applyAlbumToDoc fusiona ediciones concurrentes en campos distintos', () => {
  const docA = new Y.Doc()
  applyAlbumToDoc(docA, sample)
  // B parte de la misma base (como quien entra después al álbum).
  const docB = new Y.Doc()
  applyState(docB, encodeState(docA))

  // A cambia el título del álbum; B cambia el pie de una foto. Al reconciliar
  // solo se escriben los campos que cambian, así que ninguna edición se pisa.
  applyAlbumToDoc(docA, { ...sample, title: 'Título de A' })
  const albumB = toAlbumData(docB)
  albumB.pages[1].photos[0].caption = 'Pie de B'
  applyAlbumToDoc(docB, albumB)

  Y.applyUpdate(docA, Y.encodeStateAsUpdate(docB))
  Y.applyUpdate(docB, Y.encodeStateAsUpdate(docA))

  const result = toAlbumData(docA)
  assert.equal(result.title, 'Título de A')
  assert.equal(result.pages[1].photos[0].caption, 'Pie de B')
  assert.deepEqual(toAlbumData(docB), result)
})

test('reordenar páginas conserva su contenido y sus fotos', () => {
  const doc = new Y.Doc()
  applyAlbumToDoc(doc, sample)
  const reordered: AlbumData = { ...sample, pages: [sample.pages[1], sample.pages[0]] }
  applyAlbumToDoc(doc, reordered)

  const result = toAlbumData(doc)
  assert.deepEqual(result, reordered)
  assert.equal(result.pages[0].id, 'p2')
  assert.equal(result.pages[0].photos[0].caption, 'Amanecer')
})

test('quitar una página del álbum la elimina del documento', () => {
  const doc = new Y.Doc()
  applyAlbumToDoc(doc, sample)
  applyAlbumToDoc(doc, { ...sample, pages: [sample.pages[0]] })
  assert.deepEqual(toAlbumData(doc).pages.map(page => page.id), ['p1'])
})

// --- Concurrencia entre varios clientes -------------------------------------
// Se simulan varios clientes que parten del mismo álbum, editan a la vez y
// luego intercambian sus actualizaciones (lo que haría el canal de Realtime).

/** Crea `count` documentos que parten del mismo álbum (uno sembrado, el resto llegando después). */
function makeClients(count: number, base: AlbumData): Y.Doc[] {
  const seeded = new Y.Doc()
  applyAlbumToDoc(seeded, base)
  const docs = [seeded]
  for (let i = 1; i < count; i += 1) {
    const doc = new Y.Doc()
    applyState(doc, encodeState(seeded))
    docs.push(doc)
  }
  return docs
}

/** Intercambia el estado de todos con todos (malla completa, una pasada). */
function exchange(docs: Y.Doc[]): void {
  const states = docs.map(encodeState)
  for (const doc of docs) for (const state of states) applyState(doc, state)
}

test('tres clientes editando campos distintos convergen sin perder cambios', () => {
  const [docA, docB, docC] = makeClients(3, sample)

  applyAlbumToDoc(docA, { ...toAlbumData(docA), title: 'Portada de A' })
  const albumB = toAlbumData(docB)
  albumB.pages[1].title = 'Página de B'
  applyAlbumToDoc(docB, albumB)
  const albumC = toAlbumData(docC)
  albumC.pages[1].photos[0].caption = 'Pie de C'
  applyAlbumToDoc(docC, albumC)

  exchange([docA, docB, docC])

  const result = toAlbumData(docA)
  assert.equal(result.title, 'Portada de A')
  assert.equal(result.pages[1].title, 'Página de B')
  assert.equal(result.pages[1].photos[0].caption, 'Pie de C')
  assert.deepEqual(toAlbumData(docB), result)
  assert.deepEqual(toAlbumData(docC), result)
})

test('dos clientes añaden una página a la vez y se conservan ambas', () => {
  const [docA, docB] = makeClients(2, sample)
  const pageA: AlbumPage = { id: 'pa', type: 'photos', title: 'De A', subtitle: '', photos: [] }
  const pageB: AlbumPage = { id: 'pb', type: 'photos', title: 'De B', subtitle: '', photos: [] }

  applyAlbumToDoc(docA, { ...toAlbumData(docA), pages: [...toAlbumData(docA).pages, pageA] })
  applyAlbumToDoc(docB, { ...toAlbumData(docB), pages: [...toAlbumData(docB).pages, pageB] })

  exchange([docA, docB])

  const pages = toAlbumData(docA).pages
  assert.equal(pages.length, sample.pages.length + 2)
  assert.ok(pages.some(page => page.id === 'pa'))
  assert.ok(pages.some(page => page.id === 'pb'))
  assert.deepEqual(toAlbumData(docB), toAlbumData(docA))
})

test('dos clientes cambiando el mismo campo convergen al mismo resultado', () => {
  const [docA, docB] = makeClients(2, sample)
  applyAlbumToDoc(docA, { ...toAlbumData(docA), title: 'Título de A' })
  applyAlbumToDoc(docB, { ...toAlbumData(docB), title: 'Título de B' })

  exchange([docA, docB])

  // En una escritura al mismo campo gana una de las dos (de forma determinista),
  // pero lo importante es que ambos clientes acaban viendo lo mismo.
  assert.equal(toAlbumData(docA).title, toAlbumData(docB).title)
  assert.deepEqual(toAlbumData(docA), toAlbumData(docB))
})

test('aplicar el estado propio varias veces es idempotente', () => {
  const doc = new Y.Doc()
  applyAlbumToDoc(doc, sample)
  // Reaplicar la instantánea del propio documento (por ejemplo, al reconectar)
  // no debe alterar ni duplicar el contenido.
  applyState(doc, encodeState(doc))
  applyState(doc, encodeState(doc))
  assert.deepEqual(toAlbumData(doc), sample)
  assert.equal(toAlbumData(doc).pages.length, sample.pages.length)
})

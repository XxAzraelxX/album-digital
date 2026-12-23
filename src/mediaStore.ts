// Las canciones subidas desde el dispositivo pesan demasiado para localStorage,
// así que se guardan como blobs en IndexedDB y en el álbum solo queda la referencia.
const DB_NAME = 'album-digital-media'
const STORE_NAME = 'audio'

/** Prefijo que distingue una canción subida de una simple URL. */
export const AUDIO_PREFIX = 'audio:'

function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1)
    request.onupgradeneeded = () => request.result.createObjectStore(STORE_NAME)
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
}

async function withStore<T>(mode: IDBTransactionMode, action: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const database = await openDatabase()
  try {
    return await new Promise<T>((resolve, reject) => {
      const request = action(database.transaction(STORE_NAME, mode).objectStore(STORE_NAME))
      request.onsuccess = () => resolve(request.result)
      request.onerror = () => reject(request.error)
    })
  } finally {
    database.close()
  }
}

export function saveAudio(id: string, blob: Blob) {
  return withStore('readwrite', store => store.put(blob, id))
}

export function getAudio(id: string) {
  return withStore<Blob | undefined>('readonly', store => store.get(id))
}

export function deleteAudio(id: string) {
  return withStore('readwrite', store => store.delete(id))
}

import type { AlbumData } from './types'

// Álbum con el que arranca un proyecto nuevo: sin textos, sin fotos y sin
// contenido de ejemplo. Conserva las dos dedicatorias porque el álbum las
// necesita estructuralmente (las páginas 1 y 2 siempre son dedicatorias).
export const emptyAlbum: AlbumData = {
  title: '',
  subtitle: '',
  coverImage: '',
  pages: [
    { id: 'dedication-1', type: 'dedication', title: '', subtitle: '', text: '', photos: [] },
    { id: 'dedication-2', type: 'dedication', title: '', subtitle: '', text: '', photos: [] }
  ],
  music: []
}

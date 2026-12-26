export type Photo = {
  id: string
  src: string
  /** Miniatura ligera para la cuadrícula; si falta se usa `src`. */
  thumb?: string
  caption: string
  description: string
}

export type AlbumPage = {
  id: string
  type: 'dedication' | 'photos'
  title: string
  subtitle: string
  midSubtitle?: string
  text?: string
  photos: Photo[]
}

export type MusicRange = {
  id: string
  title: string
  src: string
  startPage: number
  endPage: number
}

export type AlbumTextColors = {
  /** Título y subtítulo de la portada (van sobre la foto). */
  coverTitle: string
  coverSubtitle: string
  /** Título y subtítulo de las páginas interiores. */
  pageTitle: string
  pageSubtitle: string
  /** Descripción corta (pies de foto) y descripción detallada. */
  caption: string
  description: string
}

export type AlbumData = {
  title: string
  subtitle: string
  coverImage: string
  /** Color de la portada y del marco decorativo de las páginas (hex). */
  coverColor?: string
  /** Si es true, la imagen de portada se muestra completa (sin el título ni el
      subtítulo encima), pensada para diseños que ya incluyen esos textos. */
  coverImageFull?: boolean
  textColors?: AlbumTextColors
  /** Tamaño del título/subtítulo de la portada en porcentaje (100 = predeterminado).
      Los valores sin sufijo aplican a escritorio; los "Mobile" solo a la vista móvil. */
  coverTitleSize?: number
  coverSubtitleSize?: number
  coverTitleSizeMobile?: number
  coverSubtitleSizeMobile?: number
  /** Tamaño del título/subtítulo/descripción corta de las páginas de fotos, en
      porcentaje (100 = predeterminado). Sin sufijo = escritorio; "Mobile" = móvil. */
  pageTitleSize?: number
  pageSubtitleSize?: number
  pageCaptionSize?: number
  pageTitleSizeMobile?: number
  pageSubtitleSizeMobile?: number
  pageCaptionSizeMobile?: number
  pages: AlbumPage[]
  music: MusicRange[]
}

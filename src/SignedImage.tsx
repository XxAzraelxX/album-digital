import type { ImgHTMLAttributes } from 'react'

// Imagen cuyo origen es una URL firmada (bucket privado). Mientras la firma no
// está lista se dibuja un "esqueleto" en su lugar: reserva el hueco, evita el
// salto de maquetación y hace que la espera se perciba más corta.
// El resolutor lo devuelve useSignedMedia (ver src/signedMedia.ts).
type SignedImageProps = Omit<ImgHTMLAttributes<HTMLImageElement>, 'src'> & {
  /** Valor guardado en el álbum; su ruta se resuelve a una URL firmada. */
  src: string
  /** Resolutor devuelto por useSignedMedia. */
  resolve: (value: string) => string
}

export default function SignedImage({ src, resolve, className, ...rest }: SignedImageProps) {
  const url = resolve(src)
  if (!url) return <span className={`media-skeleton${className ? ` ${className}` : ''}`} aria-hidden="true" />
  return <img src={url} className={className} {...rest} />
}

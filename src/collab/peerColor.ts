// Color estable por colaborador. Se deriva del id (no del orden de conexión)
// para que cada persona conserve siempre su mismo color, tanto en el avatar
// como en los campos que resalta mientras edita.

const PEER_COLORS = [
  '#d9822b', // naranja
  '#3f8efc', // azul
  '#2fa96b', // verde
  '#b06ad9', // violeta
  '#e0525b', // rojo
  '#0fa3a3', // turquesa
  '#c9a227', // ámbar
  '#7b654d'  // marrón
]

/** Color asignado a un colaborador a partir de su clave de presencia. */
export function peerColor(key: string): string {
  let hash = 0
  for (let i = 0; i < key.length; i += 1) hash = (hash * 31 + key.charCodeAt(i)) | 0
  return PEER_COLORS[Math.abs(hash) % PEER_COLORS.length]
}

/** Nombre corto para las etiquetas (la primera palabra del nombre). */
export function shortPeerName(name: string): string {
  const trimmed = name.trim()
  if (!trimmed) return 'Alguien'
  return trimmed.split(/\s+/)[0]
}

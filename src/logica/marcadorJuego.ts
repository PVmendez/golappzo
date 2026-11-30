// US-06 (#6): tamaño de los dígitos del marcador del Juego, para que se lean a 15 m.
/**
 * font-size de los goles de un equipo en el marcador tipo "scorebug": cada bloque (A o B) es
 * su propio contenedor (`container-type: size`). Ocupa casi todo el alto del bloque salvo que
 * no entre a lo ancho: se reserva ~22% del ancho para el escudo (chico, en la esquina) y los
 * márgenes y se calcula con ~0,47 em por dígito (Barlow Condensed itálica 900 mide ~0,45). Los dos
 * bloques usan la misma cantidad de dígitos para que los números midan lo mismo.
 */
export function tamanoGolesBloque(golesA: number, golesB: number): string {
  const digitos = Math.max(String(Math.max(0, golesA)).length, String(Math.max(0, golesB)).length)
  const ancho = Math.floor(78 / (0.47 * digitos))
  return `min(96cqh, ${ancho}cqw)`
}

// US-06 (#6): tamaño de los dígitos del marcador del Juego, para que se lean a 15 m.
/**
 * font-size de los dígitos del marcador (container query: el contenedor es la caja negra).
 * Tan alto como la caja, pero que los dos números y la raya entren a lo ancho: se calcula
 * con ~0,7 em por dígito en negrita (peor caso) + ~0,75 em de raya y márgenes. Con un dígito
 * por equipo da ~46 cqw (≥ 20% del alto en un celular); con "10" se achica.
 */
export function tamanoDigitosMarcador(golesA: number, golesB: number): string {
  const digitos = String(Math.max(0, golesA)).length + String(Math.max(0, golesB)).length
  const ancho = Math.floor(100 / (0.7 * digitos + 0.75))
  return `min(100cqh, ${ancho}cqw)`
}

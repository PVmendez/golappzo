// Nombres de jugador: cómo se guardan y cómo se comparan (US-01, US-14). Lo usan el cliente
// (nombres únicos por grupo) y el Worker (vínculo automático por nombre).

/** Recorta y colapsa espacios internos. Es como se guarda un nombre. */
export function limpiarNombre(nombre: string): string {
  return nombre.trim().replace(/\s+/g, ' ')
}

/** Forma para comparar nombres: sin mayúsculas, acentos ni espacios de más. */
export function normalizarNombre(nombre: string): string {
  return limpiarNombre(nombre)
    .normalize('NFD')
    .replace(/ñ/gi, (n) => (n[0] === 'n' ? 'ñ' : 'Ñ')) // la ñ no es un acento
    .replace(/\p{M}/gu, '')
    .toLocaleLowerCase('es')
}

export function compararNombres(a: string, b: string): number {
  return a.localeCompare(b, 'es', { sensitivity: 'base' })
}

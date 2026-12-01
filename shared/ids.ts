// Generación de IDs en el cliente (también la puede usar el Worker).
// El id del grupo es el secreto del link: 22 caracteres base62 (~131 bits de azar).

const BASE62 = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz'
export const LARGO_ID_GRUPO = 22
export const PATRON_ID_GRUPO = /^[0-9A-Za-z]{22}$/

/** Id secreto de grupo: 22 caracteres base62 con crypto.getRandomValues, sin sesgo. */
export function nuevoIdGrupo(): string {
  let id = ''
  while (id.length < LARGO_ID_GRUPO) {
    const bytes = crypto.getRandomValues(new Uint8Array(32))
    for (const b of bytes) {
      // 248 = 62 * 4: descartar 248..255 evita que unos caracteres salgan más que otros.
      if (b < 248) id += BASE62[b % 62]
      if (id.length === LARGO_ID_GRUPO) break
    }
  }
  return id
}

/** Id de cualquier otra entidad (jugador, partido, evento): UUID v4. */
export function nuevoId(): string {
  return crypto.randomUUID()
}

// ---- US-13 (#21): código del grupo ----
// 6 caracteres de un alfabeto sin 0/O/1/I/L para dictarlo sin confusiones (31^6 ≈ 887 millones).

export const ALFABETO_CODIGO = '23456789ABCDEFGHJKMNPQRSTUVWXYZ'
export const LARGO_CODIGO = 6
export const PATRON_CODIGO = /^[23456789ABCDEFGHJKMNPQRSTUVWXYZ]{6}$/

/** Código de grupo con crypto.getRandomValues, sin sesgo. */
export function nuevoCodigoGrupo(): string {
  let codigo = ''
  while (codigo.length < LARGO_CODIGO) {
    const bytes = crypto.getRandomValues(new Uint8Array(16))
    for (const b of bytes) {
      // 248 = 31 * 8: descartar 248..255 evita sesgo.
      if (b < 248) codigo += ALFABETO_CODIGO[b % 31]
      if (codigo.length === LARGO_CODIGO) break
    }
  }
  return codigo
}

/** Como lo escribe la gente (" k7p 2qx ") → como se guarda ("K7P2QX"). */
export function normalizarCodigo(texto: string): string {
  return texto.replace(/\s+/g, '').toUpperCase()
}

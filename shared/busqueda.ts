// Normalización de texto para buscar por nombre (US-12, "Grupos públicos"): sin acentos, en
// minúsculas y con los espacios de más colapsados. La usa el Worker para guardar
// `grupos.nombre_busqueda` y para la búsqueda; la UI la puede usar para filtrar local.
export function normalizarBusqueda(texto: string): string {
  return texto
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim()
}

// D1 falso en memoria para testear el Worker sin Cloudflare.
// Implementa la parte de la interfaz D1 que usa el Worker (prepare/bind/run/all/first/raw,
// batch y exec) sobre node:sqlite (DatabaseSync, Node 22) y aplica migrations/*.sql.
// Es infraestructura de tests: no se usa en producción.
import type { DatabaseSync as TipoDatabaseSync, SQLInputValue, StatementSync } from 'node:sqlite'

// Vite no sabe resolver `node:sqlite` en el entorno jsdom ("Cannot bundle Node.js built-in"),
// así que los módulos de Node se cargan en tiempo de ejecución, por fuera del bundler.
const { DatabaseSync } = process.getBuiltinModule('node:sqlite') as typeof import('node:sqlite')
const { readdirSync, readFileSync } = process.getBuiltinModule('node:fs') as typeof import('node:fs')
const { dirname, join, resolve } = process.getBuiltinModule('node:path') as typeof import('node:path')
const { fileURLToPath } = process.getBuiltinModule('node:url') as typeof import('node:url')
type DatabaseSync = TipoDatabaseSync

const DIR_MIGRACIONES = resolve(dirname(fileURLToPath(import.meta.url)), '../../migrations')

type Valor = string | number | bigint | boolean | null | Uint8Array | ArrayBuffer

export interface ResultadoD1<T = Record<string, unknown>> {
  results: T[]
  success: true
  meta: {
    changes: number
    last_row_id: number
    duration: number
    rows_read: number
    rows_written: number
    changed_db: boolean
    size_after: number
  }
}

export interface SentenciaD1Memoria {
  bind(...valores: Valor[]): SentenciaD1Memoria
  run<T = Record<string, unknown>>(): Promise<ResultadoD1<T>>
  all<T = Record<string, unknown>>(): Promise<ResultadoD1<T>>
  first<T = Record<string, unknown>>(columna?: string): Promise<T | null>
  raw<T = unknown[]>(opciones?: { columnNames?: boolean }): Promise<T[]>
}

export interface D1Memoria {
  prepare(sql: string): SentenciaD1Memoria
  batch<T = Record<string, unknown>>(sentencias: SentenciaD1Memoria[]): Promise<ResultadoD1<T>[]>
  exec(sql: string): Promise<{ count: number; duration: number }>
  /** Acceso directo a SQLite para que los tests inspeccionen el estado de "la nube". */
  sqlite: DatabaseSync
}

function convertir(valor: Valor): SQLInputValue {
  if (valor === undefined) {
    // D1 real tira error con undefined: así no se esconden bugs del Worker.
    throw new Error('D1_TYPE_ERROR: undefined no es un valor soportado en bind()')
  }
  if (typeof valor === 'boolean') return valor ? 1 : 0
  if (valor instanceof ArrayBuffer) return new Uint8Array(valor)
  return valor
}

function meta(changes = 0, lastRowId = 0): ResultadoD1['meta'] {
  return {
    changes,
    last_row_id: lastRowId,
    duration: 0,
    rows_read: 0,
    rows_written: changes,
    changed_db: changes > 0,
    size_after: 0,
  }
}

const ES_LECTURA = /^\s*(select|with|pragma)\b|\breturning\b/i

class Sentencia implements SentenciaD1Memoria {
  constructor(
    private readonly db: DatabaseSync,
    private readonly sql: string,
    private readonly valores: SQLInputValue[] = [],
  ) {}

  bind(...valores: Valor[]): SentenciaD1Memoria {
    return new Sentencia(this.db, this.sql, valores.map(convertir))
  }

  private preparada(): StatementSync {
    return this.db.prepare(this.sql)
  }

  /** Ejecución sincrónica, usada también por batch dentro de una transacción. */
  ejecutar<T>(): ResultadoD1<T> {
    const stmt = this.preparada()
    if (ES_LECTURA.test(this.sql)) {
      const filas = stmt.all(...this.valores) as T[]
      return { results: filas.map((f) => ({ ...f })), success: true, meta: meta() }
    }
    const r = stmt.run(...this.valores)
    return { results: [], success: true, meta: meta(Number(r.changes), Number(r.lastInsertRowid)) }
  }

  async run<T>(): Promise<ResultadoD1<T>> {
    return this.ejecutar<T>()
  }

  async all<T>(): Promise<ResultadoD1<T>> {
    return this.ejecutar<T>()
  }

  async first<T>(columna?: string): Promise<T | null> {
    const fila = this.preparada().get(...this.valores) as Record<string, unknown> | undefined
    if (!fila) return null
    if (columna !== undefined) {
      if (!(columna in fila)) throw new Error(`D1_COLUMN_NOTFOUND: ${columna}`)
      return fila[columna] as T
    }
    return { ...fila } as T
  }

  async raw<T>(opciones?: { columnNames?: boolean }): Promise<T[]> {
    const filas = this.preparada().all(...this.valores) as Record<string, unknown>[]
    const arrays = filas.map((f) => Object.values(f))
    if (opciones?.columnNames) {
      const columnas = this.preparada().columns().map((c) => c.name)
      return [columnas, ...arrays] as T[]
    }
    return arrays as T[]
  }
}

function archivosDeMigracion(): string[] {
  return readdirSync(DIR_MIGRACIONES)
    .filter((f) => f.endsWith('.sql'))
    .sort()
}

/**
 * SQL de las migraciones cuyo nombre de archivo es >= `desde` (p. ej. '0004'), en orden. Sirve
 * para probar una migración sobre datos viejos: crear el D1 con `antesDe` y aplicar estas.
 */
export function migracionesDesde(desde: string): string[] {
  return archivosDeMigracion()
    .filter((f) => f >= desde)
    .map((f) => readFileSync(join(DIR_MIGRACIONES, f), 'utf8'))
}

export interface OpcionesD1Memoria {
  /** Aplica solo las migraciones cuyo nombre de archivo es < este prefijo (p. ej. '0004'). */
  antesDe?: string
}

export function crearD1EnMemoria(opciones: OpcionesD1Memoria = {}): D1Memoria {
  const sqlite = new DatabaseSync(':memory:')
  sqlite.exec('PRAGMA foreign_keys = ON;')
  const migraciones = archivosDeMigracion().filter((f) => opciones.antesDe === undefined || f < opciones.antesDe)
  for (const archivo of migraciones) {
    sqlite.exec(readFileSync(join(DIR_MIGRACIONES, archivo), 'utf8'))
  }

  return {
    sqlite,
    prepare(sql: string) {
      return new Sentencia(sqlite, sql)
    },
    async batch<T>(sentencias: SentenciaD1Memoria[]) {
      // D1 ejecuta el batch como una transacción: si una falla, no queda nada.
      sqlite.exec('BEGIN')
      try {
        const resultados = sentencias.map((s) => (s as Sentencia).ejecutar<T>())
        sqlite.exec('COMMIT')
        return resultados
      } catch (error) {
        sqlite.exec('ROLLBACK')
        throw error
      }
    },
    async exec(sql: string) {
      sqlite.exec(sql)
      return { count: sql.split(';').filter((s) => s.trim()).length, duration: 0 }
    },
  }
}

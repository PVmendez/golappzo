# Arquitectura

## Vista general

```
Celular (PWA)                                  Cloudflare
┌───────────────────────────────┐              ┌──────────────────────────────┐
│ React + Tailwind (src/)       │              │ Worker golappzo (worker/)    │
│   │                           │   HTTPS      │   /api/*  → API JSON         │
│   ▼                           │  ─────────►  │   resto   → assets de la PWA │
│ src/datos/: Dexie (IndexedDB) │              │             │                │
│   tablas + cola "pendientes"  │              │             ▼                │
│ Service worker (offline)      │              │   D1 "golappzo" (SQLite)     │
└───────────────────────────────┘              └──────────────────────────────┘
```

Un solo Worker sirve la PWA (static assets) y la API bajo `/api/*`. No hay Pages separado.

## Offline primero

1. Toda escritura (crear grupo, jugador, partido, gol, deshacer) se guarda primero en
   IndexedDB y se agrega a la cola `pendientes`. La UI lee siempre de IndexedDB.
2. Cuando hay conexión (evento `online`, al abrir la app y cada tanto durante el partido),
   la cola se manda en lote a `POST /api/grupos/:grupoId/sync`.
3. El servidor hace `INSERT ... ON CONFLICT(id) DO NOTHING` (o `DO UPDATE` para
   `terminado_en` de un partido), así que mandar el mismo lote dos veces no duplica nada.
   Si responde 200, se vacía de la cola lo enviado.
4. Al abrir un link de grupo, la app baja `GET /api/grupos/:grupoId` y lo guarda local.

Los IDs los genera el cliente. El id del grupo es largo y aleatorio (ej. 22 caracteres
base62 de `crypto.getRandomValues`) porque es el secreto del link.

### Cola `pendientes` (IndexedDB)

Una fila por cambio: `{ seq, grupoId, entidad, clave, creadoEn }`, con `entidad` en
`'grupo' | 'jugador' | 'partido' | 'partidoJugador' | 'evento' | 'puntuacion'` y `clave` = id
de la entidad (claves compuestas unidas con `|`, p. ej. `partidoId|jugadorId` o
`partidoId|deJugadorId|aJugadorId`). Al sincronizar se manda el
estado **actual** de cada entidad pendiente (hasta 500 por POST, siempre con el grupo) y, si
la respuesta es OK, se borran solo los `seq` que viajaron. Si responde 4xx, el lote se parte
en mitades (en orden de `seq`) hasta aislar al culpable, que pasa a la tabla `rechazados`
(con `status` y `motivo`; el dato sigue en su tabla) para que no trabe al resto. Un 5xx o
la falta de red no aparta nada. Al arrancar, la app sincroniza todos los grupos con
pendientes (`iniciarSincronizacionGlobal`), no solo el abierto. Para sumar una entidad nueva:
agregarla a `EntidadPendiente` en `src/datos/db.ts`, a `armarLote` en `src/datos/sync.ts` y al
`LoteSync`. La clave `puntuaciones` del lote viaja solo si hay alguna.

Índices Dexie: `jugadores` por `grupoId`; `partidos` por `grupoId` y `[grupoId+empezadoEn]`;
`partidoJugadores` con clave `[partidoId+jugadorId]` e índices `partidoId`, `jugadorId`;
`eventos` por `partidoId` y `[partidoId+creadoEn]`; `pendientes` y `rechazados` (versión 2)
por `grupoId`. Versión 3 (US-11): `puntuaciones` y `puntuacionesSubidas` con clave
`[partidoId+deJugadorId+aJugadorId]` e índice `partidoId` (`puntuaciones` también
`[partidoId+deJugadorId]`); `estrellas` con clave `grupoId`.

### Partidos en el celular (`src/datos/partidos.ts`, `src/datos/marcador.ts`)

`empezarPartido` escribe el `Partido` (duración 60, `terminadoEn` nulo), un `PartidoJugador`
por presente y sus pendientes en una sola transacción Dexie; antes verifica, dentro de la
misma transacción, que no haya otro partido en curso en el grupo (`PartidoEnCursoError`) y
que el armado sea válido (`ArmadoInvalidoError`). Después guarda en `localStorage`
`golappzo:marcador:<partidoId>` = `1` (este celular marca). "En curso" = `terminadoEn` nulo;
como IndexedDB no indexa `null`, se filtra en memoria sobre `[grupoId+empezadoEn]`.

`terminarPartido(partidoId)` (US-07) fija `terminadoEn = Date.now()` y encola el partido en
una sola transacción, y después borra `golappzo:marcador:<partidoId>` (`dejarDeMarcar`). Si
ya estaba terminado lo devuelve sin cambios; si no está en el celular tira
`PartidoNoEncontradoError` sin escribir. Un partido terminado no acepta eventos.
`partidosTerminados(grupoId)` / `ultimoPartidoTerminado(grupoId)` ordenan por `terminadoEn`
descendente. Hooks: `usePartidosTerminados(grupoId)`, `useUltimoPartidoTerminado(grupoId)` y
`usePendientesDelPartido(partidoId)` (cambios sin subir del grupo, el partido, sus jugadores,
armado, eventos y puntuaciones: 0 → "Guardado en la nube").

## Puntuaciones con estrellas (US-11)

- Reglas puras en `shared/puntuaciones.ts`: `PLAZO_PUNTUAR_MS` (24 h), `puntuacionAbierta(partido,
  ahora)` (terminó y `ahora ≤ terminadoEn + 24 h`) y `estrellasValidas` (entero de 1 a 5).
- `src/datos/puntuaciones.ts`: `puntuar(partidoId, de, a, estrellas)` hace upsert en la tabla
  Dexie `puntuaciones` + pendiente `'puntuacion'` en una transacción (`actualizadoEn = Date.now()`,
  o 1 ms después de la versión anterior; si las estrellas no cambian no escribe). Tira
  `PuntuacionInvalidaError` sin escribir si falla alguna regla (las mismas del servidor).
  `misPuntuaciones` / `useMisPuntuaciones(partidoId, deId)` → `aJugadorId → estrellas`.
- El celular solo guarda las puntuaciones que dio él. Cuando un POST con puntuaciones responde
  OK, sus valores pasan a `puntuacionesSubidas`. `descargarGrupo` guarda en `estrellas` (una
  fila por grupo) los agregados del GET y una copia de las `puntuacionesSubidas` del grupo
  tomada **antes** del GET (las que la nube ya cuenta en esos agregados). Para que esa copia
  sea fiel, primero espera el `sincronizar` en curso del grupo; y si durante el GET se
  confirmó otra puntuación propia (o sigue una subida en curso con puntuaciones en la cola),
  mezcla todo lo demás pero conserva los agregados anteriores hasta el próximo GET.
- `usePuntuacionesPromedio(grupoId)` → `jugadorId → { cantidad, suma }` = agregados del GET; por
  cada puntuación propia, si estaba incluida se reemplaza su valor viejo por el actual, y si no
  se suma. Así la propia no cuenta doble ni antes ni después de subirla.
- Quién es el dueño del celular: `src/datos/soy.ts` (`claveSoy`, `soyEn`, `elegirSoy`,
  `useSoy`) sobre `localStorage` `golappzo:soy:<grupoId>`, con respaldo en memoria si falla.

## Eventos del partido

El partido es una lista de eventos que solo crece:

| tipo        | jugadorId  | eventoRef        |
|-------------|------------|------------------|
| `gol`       | goleador   | —                |
| `asistencia`| asistidor  | id del gol       |
| `deshacer`  | —          | id del gol anulado (su asistencia se anula con él) |

El marcador y las estadísticas se calculan con funciones puras a partir de los eventos y
de `partido_jugadores` (que dice a qué equipo suma cada gol). Deshacer no borra: agrega un
evento, así sincroniza igual que lo demás.

Reglas (`shared/marcador.ts`: `eventosVigentes`, `calcularMarcador`, `golesPorJugador`,
`asistenciasPorJugador`, `ultimoGolVigente`, `compararEventos`):
- Un gol cuenta si ningún `deshacer` lo refiere. Un `deshacer` que apunta a algo que no es un
  gol (o que no existe) se ignora.
- Una asistencia cuenta si su gol cuenta; si un gol tiene varias (dos celulares), cuenta la
  primera por `creadoEn`.
- Orden siempre por `creadoEn` (desempate: gol, asistencia, deshacer; después id), nunca por el
  orden en que llegaron.

Escritura en el celular (`src/datos/eventos.ts`), cada una con su pendiente en una sola
transacción Dexie; si tira `EventoInvalidoError` no escribe nada:
- `registrarGol(partidoId, jugadorId)`: el partido tiene que estar en el celular y en curso y
  el jugador tener `PartidoJugador` en él.
- `deshacerUltimoGol(partidoId)`: agrega un `deshacer` al `ultimoGolVigente`; `null` si no hay
  goles vivos.
- `registrarAsistencia(golId, jugadorId)`: el gol existe, es `gol`, está vigente y no tiene
  asistencia; el asistidor es compañero de equipo del goleador en ese partido (no él mismo).
- `minutoMs = ahora − empezadoEn`; `creadoEn = max(ahora, último creadoEn del partido + 1)`, así
  dos toques en el mismo milisegundo quedan ordenados y "Deshacer" anula el último de verdad.

Hooks (`src/datos/hooks.ts`): `useEventos(partidoId)` (todos, por creadoEn),
`useMarcador(partidoId)` y `useEstadoJuego(partidoId)` → `{ marcador, goles, asistencias,
ultimoGol }` (lo que necesita la pantalla de Juego en una sola consulta reactiva).

Estadísticas del grupo (US-08, `shared/estadisticas.ts`): `calcularEstadisticas(partidos,
partidoJugadores, eventos, jugadores, estrellas?) → FilaEstadisticas[]` (`jugadorId, nombre,
invitado, pj, goles, asistencias, promedio, estrellas | null`). Solo partidos con
`terminadoEn`; una fila por jugador con al menos un partido terminado; G/A con
`eventosVigentes`; orden goles → asistencias → promedio → nombre (es, sin mayúsculas ni
acentos) → id. Hooks: `useEstadisticas(grupoId)` (con las ★ de `estrellasDelGrupo`) y
`useHistorialPartidos(grupoId)` → `{ partido, marcador, goles: GolesDeJugador[] }[]`, del
terminado más reciente al más viejo (el primero es "Último partido").

### Celular que marca, "Solo mirar" y "Tomar el marcador" (spec 0.6)

- `src/datos/marcador.ts`: `esteCelularMarca(partidoId)`, `marcarEsteCelular(partidoId)`,
  `tomarMarcador(partidoId)` (igual que marcar; no avisa al otro celular, no hay tiempo real:
  si los dos siguen marcando se suman los eventos de ambos, sin conflicto por id) y
  `useEsteCelularMarca(partidoId)` (reactivo con `useSyncExternalStore`; también escucha el
  evento `storage`). Si escribir en `localStorage` falla, el partido se recuerda en memoria
  mientras la app está abierta (solo en ese caso).
- `useRefrescoGrupo(grupoId, { intervaloMs = 15000, partidoId?, activo = true })` →
  `{ actualizadoEn }`: llama a `descargarGrupo` al montar y cada `intervaloMs` (sin señal no
  pide). Con `partidoId` se pausa sola mientras este celular marca ese partido, así el Juego
  lo monta siempre y al "Tomar el marcador" deja de refrescar. `actualizadoEn` es para
  "Actualizado hace N s".

### Sync cada 10 s en el Juego

Hay un solo loop de sincronización por grupo: el que monta `CargaGrupo` con
`useSincronizacion(grupoId)` (30 s). El Juego no levanta otro: llama a
`useIntervaloSync(grupoId, INTERVALO_SYNC_JUEGO_MS)`, que registra un intervalo preferido
para el grupo (`preferirIntervaloSync` en `src/datos/sincronizacion.ts`). El loop usa el
menor entre su intervalo y los preferidos registrados, y se reprograma cuando cambian (al
entrar o salir del Juego). Se eligió esto en vez de que `CargaGrupo` lea la ruta para no
acoplar la capa de datos al router y para que cualquier pantalla pueda pedir más frecuencia.

## Modelo (D1)

Ver `migrations/0001_inicial.sql`, `migrations/0002_puntuaciones.sql` y `shared/tipos.ts`:
`grupos`, `jugadores`, `partidos`, `partido_jugadores`, `eventos` y `puntuaciones`
(`partido_id`, `de_jugador_id`, `a_jugador_id`, `estrellas` 1–5, `actualizado_en`; PK de las
tres primeras; tipo `Puntuacion`).

## API

| Método y ruta                         | Qué hace                                         |
|---------------------------------------|--------------------------------------------------|
| `GET  /api/salud`                     | `{ ok: true }`                                   |
| `GET  /api/grupos/:grupoId`           | Grupo + jugadores + partidos + eventos + estrellas agregadas |
| `POST /api/grupos/:grupoId/sync`      | Recibe un `LoteSync`, inserta idempotente        |
| `GET  /api/grupos/:grupoId/estadisticas` | Opcional: la app también puede calcularlas local |

Quien tiene el id del grupo puede leer y escribir en ese grupo (decisión de producto: sin
cuentas). Validar siempre que todo lo que llega en un lote pertenezca a `:grupoId`.

- `GET /api/grupos/:grupoId` → 200 `RespuestaGrupo` (`LoteSync` con `grupo` obligatorio, en
  camelCase y `invitado` booleano, sin `puntuaciones`) más `estrellas: EstrellasJugador[]`
  (`{ jugadorId, cantidad, suma }` por jugador que recibió, sumando todos los partidos del
  grupo; nunca dice quién puntuó a quién), o 404 si no existe o el id no es de 22 base62.
- `POST /api/grupos/:grupoId/sync` → 200 `{ ok: true }`. Exige `content-type:
  application/json` (415) y cuerpo de hasta 1 MB (413). Responde 400 `{ error }` sin escribir
  nada si: el cuerpo no es un `LoteSync` válido (campos de más, tipos, nombres de 1 a 40/24
  caracteres, ids, rangos; ver `shared/validacion.ts`), algo pertenece a otro grupo, el
  grupo no existe y no viene en el lote, un partido o jugador referenciado no es del grupo,
  o un `eventoRef` no es un evento del mismo partido. Escribe todo en un solo `db.batch()`
  (una sentencia `INSERT ... SELECT FROM json_each(?)` por tabla, idempotente). La primera
  sentencia del batch vuelve a verificar, dentro de la transacción, que ningún id del lote
  esté ocupado en otro grupo/partido; si otro pedido lo ocupó después de validar, se revierte
  todo y responde 409.
- `puntuaciones` (opcional en el lote): una con forma mal hecha (campos de más, `estrellas` no
  numérico, ids, `actualizadoEn`) da 400. Las que rompen una regla se descartan en silencio y
  el resto del lote se escribe igual (200): estrellas no entero de 1 a 5, de = a, el partido no
  es del grupo o no terminó (vale el `terminado_en` de D1 o, si es nulo, el del mismo lote),
  alguno no está en `partido_jugadores` (D1 o lote), o `actualizadoEn > terminadoEn + 24 h`.
  Upsert por PK: gana el `actualizado_en` mayor.
- El cliente valida el GET con `parsearRespuestaGrupo` (mismos tipos, sin tope de elementos:
  el historial crece sin límite).

## Puesta en marcha en Cloudflare (una vez, con OK de Pablo)

```bash
npx wrangler login
npx wrangler d1 create golappzo        # copiar el database_id a wrangler.jsonc
npm run db:migrate:remote
npm run deploy
```

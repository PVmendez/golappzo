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
`'grupo' | 'jugador' | 'partido' | 'partidoJugador' | 'evento'` y `clave` = id de la entidad
(claves compuestas unidas con `|`, p. ej. `partidoId|jugadorId`). Al sincronizar se manda el
estado **actual** de cada entidad pendiente (hasta 500 por POST, siempre con el grupo) y, si
la respuesta es OK, se borran solo los `seq` que viajaron. Si responde 4xx, el lote se parte
en mitades (en orden de `seq`) hasta aislar al culpable, que pasa a la tabla `rechazados`
(con `status` y `motivo`; el dato sigue en su tabla) para que no trabe al resto. Un 5xx o
la falta de red no aparta nada. Al arrancar, la app sincroniza todos los grupos con
pendientes (`iniciarSincronizacionGlobal`), no solo el abierto. Para sumar una entidad nueva
(p. ej. `puntuacion`): agregarla a `EntidadPendiente` en `src/datos/db.ts`, a `armarLote` en
`src/datos/sync.ts` y al `LoteSync`.

Índices Dexie: `jugadores` por `grupoId`; `partidos` por `grupoId` y `[grupoId+empezadoEn]`;
`partidoJugadores` con clave `[partidoId+jugadorId]` e índices `partidoId`, `jugadorId`;
`eventos` por `partidoId` y `[partidoId+creadoEn]`; `pendientes` y `rechazados` (versión 2)
por `grupoId`.

### Partidos en el celular (`src/datos/partidos.ts`, `src/datos/marcador.ts`)

`empezarPartido` escribe el `Partido` (duración 60, `terminadoEn` nulo), un `PartidoJugador`
por presente y sus pendientes en una sola transacción Dexie; antes verifica, dentro de la
misma transacción, que no haya otro partido en curso en el grupo (`PartidoEnCursoError`) y
que el armado sea válido (`ArmadoInvalidoError`). Después guarda en `localStorage`
`golappzo:marcador:<partidoId>` = `1` (este celular marca). "En curso" = `terminadoEn` nulo;
como IndexedDB no indexa `null`, se filtra en memoria sobre `[grupoId+empezadoEn]`.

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

Ver `migrations/0001_inicial.sql` y `shared/tipos.ts`: `grupos`, `jugadores`, `partidos`,
`partido_jugadores`, `eventos`.

## API

| Método y ruta                         | Qué hace                                         |
|---------------------------------------|--------------------------------------------------|
| `GET  /api/salud`                     | `{ ok: true }`                                   |
| `GET  /api/grupos/:grupoId`           | Grupo + jugadores + partidos + eventos           |
| `POST /api/grupos/:grupoId/sync`      | Recibe un `LoteSync`, inserta idempotente        |
| `GET  /api/grupos/:grupoId/estadisticas` | Opcional: la app también puede calcularlas local |

Quien tiene el id del grupo puede leer y escribir en ese grupo (decisión de producto: sin
cuentas). Validar siempre que todo lo que llega en un lote pertenezca a `:grupoId`.

- `GET /api/grupos/:grupoId` → 200 `RespuestaGrupo` (`LoteSync` con `grupo` obligatorio, en
  camelCase y `invitado` booleano) o 404 si no existe o el id no es de 22 base62.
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
- El cliente valida el GET con `parsearRespuestaGrupo` (mismos tipos, sin tope de elementos:
  el historial crece sin límite).

## Puesta en marcha en Cloudflare (una vez, con OK de Pablo)

```bash
npx wrangler login
npx wrangler d1 create golappzo        # copiar el database_id a wrangler.jsonc
npm run db:migrate:remote
npm run deploy
```

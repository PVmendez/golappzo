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
`[partidoId+deJugadorId]`); `estrellas` con clave `grupoId`. Versión 4 (US-12): `infoGrupos`
con clave `grupoId` (`publico`, `idPublico`, `vinculados` del último GET) y el upgrade le
asigna un `id` aleatorio a cada puntuación que ya estaba. US-13 suma `codigo` (opcional, sin
índice: no hizo falta versión nueva) con el último código conocido del grupo.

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
  o 1 ms después de la versión anterior; si las estrellas no cambian no escribe). US-12: cada
  puntuación tiene un `id` aleatorio (UUID) que se genera la primera vez y se conserva al
  cambiar las estrellas; viaja en el lote junto con `deJugadorId`, que la nube usa solo para
  validar y no guarda. Tira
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

## Cuentas de Google y grupos públicos (US-12)

La cuenta es opcional: todo lo de antes sigue andando sin ella (el link del grupo es la llave).

- **Login**: el botón de Google Identity Services le da a la PWA un ID token (JWT RS256). La PWA
  lo manda a `POST /api/sesion`; el Worker (`worker/google.ts`) verifica la firma con WebCrypto
  contra `https://www.googleapis.com/oauth2/v3/certs` (claves cacheadas en memoria según
  `cache-control`; ante un `kid` desconocido vuelve a pedirlas, como mucho cada 5 min), `iss` ∈
  {`accounts.google.com`, `https://accounts.google.com`}, `aud` = `GOOGLE_CLIENT_ID` y `exp`
  vigente (60 s de tolerancia). De Google se guarda solo `sub`, nombre y foto; nunca el email.
- **Config**: `GOOGLE_CLIENT_ID` en `vars` de `wrangler.jsonc` (es público). Vacío = login
  apagado (`GET /api/sesion` da `googleClientId: null` y `POST` responde 503).
- **Sesión**: token de 32 bytes aleatorios (base64url) en la cookie `golappzo_sesion`
  (`HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=2592000`, 30 días). D1 guarda solo su
  SHA-256 hex. Al entrar se borran las sesiones vencidas de esa cuenta.
- **CSRF**: los POST/PUT/DELETE que usan la cookie (`/api/sesion`, `.../vinculo`, y desde US-14
  `/api/yo/nombre`, `.../yo`, `.../yo/sumarme`) responden 403
  si viene `Origin` de otro host; los que tienen cuerpo exigen `content-type: application/json`
  (415), que un formulario de otro sitio no puede mandar.
- **Vínculo**: una cuenta tiene un jugador por grupo y un jugador una sola cuenta; los invitados
  no se vinculan. Vincular otro jugador en el mismo grupo reemplaza el anterior.
- **Público**: `grupos.publico` (0/1) e `id_publico` (22 base62 con `nuevoIdGrupo`, distinto del
  id secreto). Desde US-13 cambia el sentido: ver "Lista de grupos y código (US-13)". La
  búsqueda usa `grupos.nombre_busqueda` = `normalizarBusqueda(nombre)` (`shared/busqueda.ts`:
  sin acentos, minúsculas, espacios simples).
- **Estrellas anónimas**: la nube guarda las puntuaciones en `puntuaciones_anonimas` (`id`,
  `partido_id`, `a_jugador_id`, `estrellas`, `actualizado_en`), sin quién puntuó.
- **Solo a tu equipo**: `POST /sync` descarta en silencio una puntuación si `deJugadorId` y
  `aJugadorId` no están en el mismo equipo de ese partido (`partido_jugadores.equipo`, de D1 o
  del mismo lote). El tope por jugador es (jugadores de su equipo − 1). `puntuar()` en el
  celular aplica la misma regla y la pantalla solo muestra a los compañeros.

### En el celular (`src/datos/cuenta.ts`)

No se encola nada: entrar, salir, vincular, desvincular y "Grupo público" necesitan señal
(sin señal tiran `SinConexionError`). Para verse sin señal se guarda una copia en
`localStorage`: `golappzo:sesion` = `{ usuario, googleClientId }` (solo con sesión) y
`golappzo:yo` = última `RespuestaYo`. Un 401 borra las dos; los grupos y datos locales quedan.

| Función / hook | Qué hace |
|---|---|
| `obtenerSesion()` → `RespuestaSesion` | `GET /api/sesion`; actualiza o borra el cache |
| `entrarConGoogle(credencial)` → `Usuario` | `POST /api/sesion`; guarda el cache. 401/503 → `CuentaError` |
| `salir()` | `DELETE /api/sesion`; borra el cache |
| `obtenerYo()` → `RespuestaYo \| null` | `GET /api/yo`; suma a "Tus grupos" los que faltan (sin tocar el orden de los que estaban). 401 → null |
| `descargarGruposVinculados(yo)` | Baja los grupos vinculados que no están en el celular |
| `vincularJugador(grupoId, jugadorId)` | `PUT .../vinculo`; con 200 `elegirSoy`. 409 → `JugadorVinculadoError` |
| `desvincular(grupoId)` | `DELETE .../vinculo`; "Soy" queda |
| `cambiarVisibilidad(grupoId, publico)` → `{ publico, idPublico }` | `PUT .../visibilidad`; actualiza `infoGrupos` |
| `sesionActual()`, `yoGuardado()`, `vinculoEn(grupoId)` | Lecturas del cache, sin red |
| `useSesion()` → `{ usuario, googleClientId }` | Arranca del cache; refresca al montar y al volver la señal |
| `useYo()` → `RespuestaYo \| null` | Con sesión pide `/api/yo` al montar y baja los grupos que faltan; PJ/G/A/★ de los grupos que están en el celular se calculan local (US-08) |
| `useVinculo(grupoId)` → `{ jugadorId, jugadorNombre } \| null` | "Vinculado como …" |
| `useInfoGrupo(grupoId)` → `{ publico, idPublico, codigo, vinculados } \| undefined` | De `infoGrupos` (último GET o último cambio desde este celular) |

Errores: `SinConexionError`, `JugadorVinculadoError`, `CuentaError` (`status`).

## Tu jugador es uno solo para todos los grupos (US-14)

- La identidad global es la cuenta: `usuarios.nombre_jugador` (0007) es tu nombre de jugador,
  null hasta que lo confirmás (`PUT /api/yo/nombre`). Volver a entrar con Google no lo pisa.
  Cambiarlo no renombra jugadores ni toca vínculos ya hechos.
- Los datos del partido siguen apuntando a `jugadores` de cada grupo; `vinculos` sigue siendo
  el puente, pero ahora lo crea la app sola: al abrir un grupo con sesión, `POST
  /api/grupos/:grupoId/yo` vincula si hay **un solo** habitual sin vínculo cuyo nombre
  normalizado (`normalizarNombre` de `shared/nombres.ts`: sin mayúsculas, acentos ni espacios
  de más; la ñ cuenta) es igual a tu nombre de jugador (si es null, se usa el nombre de pila de
  Google). Nunca crea jugadores; para eso está `.../yo/sumarme`.
- **Nadie se hace pasar por vos**: en `/sync`, una puntuación cuyo `deJugadorId` está en
  `vinculos` solo vale si el pedido trae la cookie de esa cuenta; si no, se descarta en
  silencio. El `de` se usa para validar y no se guarda.
- Sin señal no se consulta ni se crea el vínculo (no se encola): queda el último conocido.

### En el celular (`src/datos/jugadorGlobal.ts`)

| Función | Qué hace |
|---|---|
| `confirmarNombreJugador(nombre)` → `string` | `PUT /api/yo/nombre`; con 200 actualiza `sesionActual().usuario.nombreJugador`. Errores: `SinConexionError`, `CuentaError` |
| `entrarComoYo(grupoId)` → `ResultadoYo` | `POST .../yo`. Manda `{}` o `{ autoVincular: false }` si en este celular se tocó `desvincular(grupoId)` (`localStorage` `golappzo:sinAutoVinculo:<grupoId>`, se limpia al `vincularJugador` o `sumarme`). Con `vinculado`/`auto`: `elegirSoy` + `vinculoEn` + `vinculados` local |
| `sumarme(grupoId)` → `Id` | `POST .../yo/sumarme`; con 200 `descargarGrupo` (el jugador nuevo llega por el GET), `elegirSoy` y vínculo local. `NombreTomadoError` (409 `nombre_tomado`), `CuentaError(409)` si ya tenías vínculo, `SinConexionError` |

`SinConexionError` se reexporta de `cuenta.ts`. `src/datos/nombres.ts` reexporta `shared/nombres.ts`.

## Lista de grupos y código (US-13)

Todos los grupos aparecen en "Buscar grupos" (`GET /api/grupos-lista`). **Público** = se entra
directo desde la lista (acceso completo, como con el link). **Privado** (por defecto) = aparece
con candado y se entra con el código del grupo o con el link. La vista pública de solo lectura
de US-12 (`/api/publicos`, `/api/publicos/:id`) se quitó: da 404.

- **Código**: `grupos.codigo`, 6 caracteres de `23456789ABCDEFGHJKMNPQRSTUVWXYZ` (sin 0/O/1/I/L),
  generado con `nuevoCodigoGrupo()` (`shared/ids.ts`, `crypto.getRandomValues` sin sesgo). El
  grupo nace con código, `id_publico` y `nombre_busqueda` al crearse por sync. Los grupos
  anteriores a 0005 reciben el código (y se les recalcula `nombre_busqueda`) en el primer
  `GET /api/grupos/:grupoId` o en el primer intento de entrar con código. Se compara con `normalizarCodigo()` (sin espacios, mayúsculas) y
  sin cortar en el primer carácter distinto. Quien tiene el link lo ve y lo puede cambiar.
- **Bloqueo**: `intentos_codigo (clave, fallos, desde)` con dos claves por intento:
  `'<ip>|<idPublico>'` (`ip` = `CF-Connecting-IP` en IPv4; en IPv6 el prefijo /64 normalizado,
  `claveIp()` en `worker/rutas/lista.ts`) y `'*|<idPublico>'` (todo el grupo). Cada intento con
  código a un privado suma en las dos ANTES de comparar, con upserts con `RETURNING` en un solo
  `db.batch()` (pedidos en paralelo no pasan el tope). Con más de 5 intentos de la IP o más de 50
  del grupo desde `desde` (ventana fija de 15 min que empieza con el primer fallo) → 429 con
  `reintentarEn = desde + 15 min` (el mayor si pasan los dos), aunque el código sea correcto. Un
  acierto borra la fila de esa IP, no la del grupo; las vencidas se borran en
  cada intento. Sin `CF-Connecting-IP` (dev local) la IP es `''`. Entrar a un privado sin
  código da 403 y no cuenta.

### En el celular (`src/datos/listaGrupos.ts`)

No se encola: buscar, entrar y cambiar código necesitan señal. Ajustes muestra sin señal el
último código conocido (`useInfoGrupo(grupoId).codigo`, `null` si nunca se bajó).

| Función | Qué hace |
|---|---|
| `listarGrupos(q)` → `GrupoLista[]` | `GET /api/grupos-lista?q=` |
| `entrarAGrupo(idPublico, codigo?)` → `grupoId` | `POST .../entrar`; con 200 `descargarGrupo` + `registrarGrupo` (queda primero en "Mis grupos"). 403 → `CodigoIncorrectoError`; 429 → `DemasiadosIntentosError` (`reintentarEn`, epoch ms). Si falla no registra nada |
| `cambiarCodigo(grupoId)` → `codigo` | `POST /api/grupos/:id/codigo`; lo guarda en `infoGrupos` |

Errores: `CodigoIncorrectoError`, `DemasiadosIntentosError`, `SinConexionError` (el mismo de
`cuenta.ts`, re-exportado) y `CuentaError` para cualquier otra respuesta.

## Modelo (D1)

Ver `migrations/` y `shared/tipos.ts`: `grupos` (más `publico`, `id_publico`,
`nombre_busqueda` desde 0003 y `codigo` desde 0005; 0005 le da `id_publico` a todos los grupos
que no tenían —los públicos conservan el suyo— y una aproximación en SQL de `nombre_busqueda`),
`intentos_codigo` (0005: `clave` PK, `fallos`, `desde`), `jugadores`, `partidos`, `partido_jugadores`, `eventos`,
`puntuaciones_anonimas` (0004: `id` PK, `partido_id`, `a_jugador_id`, `estrellas` 1–5,
`actualizado_en`; reemplaza a `puntuaciones` de 0002, cuyas filas se copiaron con un id
aleatorio y sin `de_jugador_id`), `usuarios` (`id` = sub de Google, `nombre`, `foto`; `nombre_jugador` desde 0007),
`sesiones` (`token_hash` PK, `usuario_id`, `creada_en`, `vence_en`) y `vinculos`
(`usuario_id`, `grupo_id`, `jugador_id` UNIQUE, `creado_en`; PK `usuario_id, grupo_id`).

## API

| Método y ruta                         | Qué hace                                         |
|---------------------------------------|--------------------------------------------------|
| `GET  /api/salud`                     | `{ ok: true }`                                   |
| `GET  /api/grupos/:grupoId`           | Grupo + jugadores + partidos + eventos + estrellas agregadas + `publico`, `idPublico`, `codigo`, `vinculados` |
| `POST /api/grupos/:grupoId/codigo`    | Código nuevo para el grupo (US-13)               |
| `POST /api/grupos/:grupoId/sync`      | Recibe un `LoteSync`, inserta idempotente        |
| `GET  /api/sesion`                    | `RespuestaSesion` (US-12)                        |
| `POST /api/sesion`                    | Entrar con el ID token de Google                 |
| `DELETE /api/sesion`                  | Salir                                            |
| `GET  /api/yo`                        | `RespuestaYo`: perfil y grupos vinculados con números |
| `PUT  /api/yo/nombre`                 | Nombre de jugador de la cuenta (US-14)           |
| `POST /api/grupos/:grupoId/yo`        | Vínculo automático al entrar al grupo (US-14)    |
| `POST /api/grupos/:grupoId/yo/sumarme`| Crear mi jugador en el grupo y vincularlo (US-14)|
| `PUT  /api/grupos/:grupoId/vinculo`   | Vincular la cuenta con un jugador del grupo      |
| `DELETE /api/grupos/:grupoId/vinculo` | Desvincular                                      |
| `PUT  /api/grupos/:grupoId/visibilidad` | Prender/apagar "Grupo público"                 |
| `GET  /api/grupos-lista?q=`           | Lista de todos los grupos (US-13)                |
| `POST /api/grupos-lista/:idPublico/entrar` | Entrar desde la lista (con código si es privado) |

Quien tiene el id del grupo puede leer y escribir en ese grupo (decisión de producto: sin
cuentas). Validar siempre que todo lo que llega en un lote pertenezca a `:grupoId`.

- `GET /api/grupos/:grupoId` → 200 `RespuestaGrupo` (`LoteSync` con `grupo` obligatorio, en
  camelCase y `invitado` booleano, sin `puntuaciones`) más `estrellas: EstrellasJugador[]`
  (`{ jugadorId, cantidad, suma }` por jugador que recibió, sumando todos los partidos del
  grupo; nunca dice quién puntuó a quién), `publico: boolean`, `idPublico: string`, `codigo:
  string` (US-13; si faltaban se generan y guardan en ese GET) y `vinculados: Id[]` (jugadores con cuenta, sin decir de quién), o 404 si no existe o el id no
  es de 22 base62.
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
- `puntuaciones` (opcional en el lote): `{ id, partidoId, deJugadorId, aJugadorId, estrellas,
  actualizadoEn }`. Una con forma mal hecha (campos de más, `estrellas` no numérico, ids
  —incluido un `id` con caracteres raros—, `actualizadoEn`) da 400. Las que no traen `id`
  (clientes anteriores a US-12) y las que rompen una regla se descartan en silencio y el resto
  del lote se escribe igual (200): estrellas no entero de 1 a 5, de = a, el partido no es del
  grupo o no terminó (vale el `terminado_en` de D1 o, si es nulo, el del mismo lote), alguno no
  está en `partido_jugadores` (D1 o lote), `actualizadoEn > terminadoEn + 24 h`, o el `id` ya
  existe en D1 con otro partido u otro `aJugadorId`. Se guardan en `puntuaciones_anonimas` sin
  `deJugadorId`; upsert por `id`: gana el `actualizado_en` mayor. US-14: también se descartan
  las de un `deJugadorId` vinculado a una cuenta si el pedido no trae la cookie de esa cuenta.
- `Usuario` = `{ id, nombre, foto, nombreJugador: string | null }` (US-14), en `/api/sesion` y
  `/api/yo`.
- `GET /api/sesion` → 200 `{ usuario: Usuario | null, googleClientId: string | null }`. Una
  cookie inválida o vencida da `usuario: null` (no 401).
- `POST /api/sesion` `{ credencial }` → 200 `{ usuario }` + `Set-Cookie`; 400 sin credencial;
  401 token inválido; 403 `Origin` de otro host; 415 sin JSON; 503 sin `GOOGLE_CLIENT_ID`.
- `DELETE /api/sesion` → 200 `{ ok: true }` siempre (borra la sesión si había) + cookie con
  `Max-Age=0`; 403 `Origin` de otro host.
- `GET /api/yo` → 401 sin sesión; 200 `{ usuario, grupos: GrupoDeUsuario[] }` (`grupoId`,
  `nombre`, `publico`, `jugadorId`, `jugadorNombre`, `pj`, `goles`, `asistencias`,
  `victorias`, `empates`, `derrotas`, `estrellas: { cantidad, suma }`), con
  `calcularEstadisticas` sobre los partidos terminados (y todos sus armados, para el resultado).
- `PUT /api/grupos/:grupoId/vinculo` `{ jugadorId }` → 200 `{ jugadorId }` (idempotente;
  reemplaza el vínculo anterior de la cuenta en ese grupo); 400 cuerpo inválido o invitado;
  401 sin sesión; 403 otro origen; 404 grupo o jugador inexistente o de otro grupo; 409
  `{ error: 'jugador_vinculado' }` si es de otra cuenta; 415 sin JSON.
- `DELETE /api/grupos/:grupoId/vinculo` → 200 `{ ok: true }` (idempotente); 401 sin sesión.
- `PUT /api/yo/nombre` `{ nombreJugador }` → 200 `{ nombreJugador }` (recortado y con espacios
  simples, 1 a 24 caracteres); 400 vacío, largo o cuerpo inválido; 401 sin sesión; 403 otro
  origen; 415 sin JSON.
- `POST /api/grupos/:grupoId/yo` `{}` o `{ autoVincular: false }` (otra cosa → 400) → 200
  `ResultadoYo`: `{ estado: 'vinculado', jugadorId }` si ya tenías vínculo; `{ estado: 'auto',
  jugadorId }` si un único habitual sin vínculo tiene tu nombre normalizado (lo vincula);
  `{ estado: 'elegir', candidatos: { jugadorId, nombre }[] }` si hay varios, o uno con
  `autoVincular: false` (no vincula); `{ estado: 'nuevo' }` si ninguno (no vincula ni crea).
  Invitados y jugadores vinculados a otra cuenta no son candidatos. 401 sin sesión; 403 otro
  origen; 404 grupo inexistente; 415 sin JSON.
- `POST /api/grupos/:grupoId/yo/sumarme` `{}` → 200 `{ jugadorId }`: crea un habitual con tu
  nombre de jugador (UUID v4 generado en el Worker, `creado_en` = ahora) y lo vincula en un solo
  `db.batch()`; el celular lo baja con el GET del grupo. Si ya hay un habitual libre con ese
  nombre, lo vincula a él (no duplica). 409 `{ error: 'ya_vinculado' }` si ya tenés vínculo en
  el grupo; 409 `{ error: 'nombre_tomado' }` si el nombre es de un jugador vinculado a otra
  cuenta o de un invitado; 400 cuerpo distinto de `{}`; 401; 403; 404; 415.
- `PUT /api/grupos/:grupoId/visibilidad` `{ publico: boolean }` → sin sesión (el link es la
  llave). 200 `{ publico, idPublico }`; 400 cuerpo inválido; 404 grupo inexistente; 415.
- `POST /api/grupos/:grupoId/codigo` `{}` → sin sesión (el link es la llave). 200 `{ codigo }`
  nuevo (distinto del anterior, que deja de servir); 400 cuerpo distinto de `{}`; 403
  `Origin` de otro host; 404 grupo inexistente; 415 sin JSON; 405 otro método.
- `GET /api/grupos-lista?q=` → 200 hasta 50 `GrupoLista` (`idPublico`, `nombre`, `publico`,
  `jugadores`, `partidos` terminados, `ultimoPartidoEn` = `terminadoEn` más reciente o null),
  de TODOS los grupos, filtrados por `nombre_busqueda LIKE %q%` (con `q` normalizado y
  comodines escapados; `q` vacío = todos). Orden: último partido terminado desc, después
  `creado_en` desc. Nunca el id secreto ni el código. Solo GET (405).
- `POST /api/grupos-lista/:idPublico/entrar` `{ codigo?: string }` (hasta 32 caracteres) →
  público: 200 `{ grupoId }` sin mirar el código. Privado: 200 `{ grupoId }` con el código
  correcto; 403 `{ error: 'codigo_incorrecto' }` (también sin código); 429 `{ error:
  'demasiados_intentos', reintentarEn }`. 400 cuerpo inválido; 403 `Origin` de otro host; 404
  si el `idPublico` no existe (el id secreto no sirve como `idPublico`); 415 sin JSON.
- `/api/publicos` y `/api/publicos/:idPublico` → 404 (se quitaron en US-13).
- El cliente valida el GET con `parsearRespuestaGrupo` (mismos tipos, sin tope de elementos:
  el historial crece sin límite; `publico`, `idPublico`, `codigo` y `vinculados` opcionales para tolerar
  un Worker anterior).

## Puesta en marcha en Cloudflare (una vez, con OK de Pablo)

```bash
npx wrangler login
npx wrangler d1 create golappzo        # copiar el database_id a wrangler.jsonc
npm run db:migrate:remote
npm run deploy
```

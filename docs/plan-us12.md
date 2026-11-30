# Plan técnico US-12 (#19): cuentas Google, grupos públicos, estrellas anónimas

## Migraciones (nuevas, no editar las aplicadas)
`migrations/0003_cuentas.sql`:
- `usuarios (id TEXT PK /* sub de Google */, nombre TEXT NOT NULL, foto TEXT, creado_en INTEGER NOT NULL, actualizado_en INTEGER NOT NULL)`. Sin email.
- `sesiones (token_hash TEXT PK /* SHA-256 hex del token */, usuario_id TEXT NOT NULL REFERENCES usuarios(id), creada_en INTEGER NOT NULL, vence_en INTEGER NOT NULL)` + índice por usuario.
- `vinculos (usuario_id TEXT NOT NULL REFERENCES usuarios(id), grupo_id TEXT NOT NULL REFERENCES grupos(id), jugador_id TEXT NOT NULL UNIQUE REFERENCES jugadores(id), creado_en INTEGER NOT NULL, PRIMARY KEY (usuario_id, grupo_id))`.
- `ALTER TABLE grupos ADD COLUMN publico INTEGER NOT NULL DEFAULT 0;` `ALTER TABLE grupos ADD COLUMN id_publico TEXT;` + `CREATE UNIQUE INDEX grupos_id_publico ON grupos(id_publico)`.

`migrations/0004_puntuaciones_anonimas.sql`:
- `CREATE TABLE puntuaciones_anonimas (id TEXT PRIMARY KEY, partido_id TEXT NOT NULL REFERENCES partidos(id), a_jugador_id TEXT NOT NULL REFERENCES jugadores(id), estrellas INTEGER NOT NULL CHECK (estrellas BETWEEN 1 AND 5), actualizado_en INTEGER NOT NULL)` + índices por a_jugador_id y partido_id.
- Copiar las existentes con `id = lower(hex(randomblob(16)))`, después `DROP TABLE puntuaciones`. (Así nunca más queda quién puntuó.)

## shared/tipos.ts
- `Puntuacion` gana `id: Id` (aleatorio, lo genera el celular una vez por (partido, de, a) y lo reutiliza al cambiar las estrellas). `deJugadorId` sigue en el tipo porque el celular lo guarda local y lo manda para validar; la nube no lo guarda nunca.
- `Usuario { id, nombre, foto: string | null }`.
- `RespuestaSesion { usuario: Usuario | null, googleClientId: string | null }`.
- `GrupoDeUsuario { grupoId, nombre, publico, jugadorId, jugadorNombre, pj, goles, asistencias, estrellas: { cantidad, suma } }`, `RespuestaYo { usuario: Usuario, grupos: GrupoDeUsuario[] }`.
- `RespuestaGrupo` suma `publico: boolean` y `vinculados: Id[]` (jugadores con cuenta, sin decir de quién). Opcionales en el parseo del cliente para tolerar respuestas viejas.
- `GrupoPublico { idPublico, nombre, jugadores, partidos, ultimoPartidoEn: number | null }`, `RespuestaGrupoPublico { idPublico, nombre, estadisticas: FilaEstadisticas[], ultimoPartido: { empezadoEn, terminadoEn, marcador: {A, B}, goles: {nombre, goles}[] } | null }`.

## API (worker/)
Config: `GOOGLE_CLIENT_ID` en `vars` de wrangler.jsonc (es público, no es secreto). Vacío = login apagado.
- `GET /api/sesion` → 200 `RespuestaSesion` (con cookie válida trae el usuario).
- `POST /api/sesion` `{ credencial }` (ID token de Google) → verifica firma RS256 con las claves de `https://www.googleapis.com/oauth2/v3/certs` (WebCrypto, cache en memoria según `cache-control`), `iss` ∈ {accounts.google.com, https://accounts.google.com}, `aud` = GOOGLE_CLIENT_ID, `exp` vigente. Upsert usuario (nombre = `name`, foto = `picture`), crea sesión (token 32 bytes aleatorios, en D1 solo el SHA-256), `Set-Cookie: golappzo_sesion=<token>; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=2592000`. 200 `{ usuario }`; 401 token inválido; 503 si no hay client ID.
- `DELETE /api/sesion` → borra la sesión y la cookie (Max-Age=0). 200 `{ ok: true }` siempre.
- `GET /api/yo` → 401 sin sesión; 200 `RespuestaYo` (stats calculadas con `calcularEstadisticas` de shared sobre los datos de cada grupo vinculado).
- `PUT /api/grupos/:grupoId/vinculo` `{ jugadorId }` → 401 sin sesión, 404 grupo o jugador no existe / no es del grupo, 400 si es invitado, 409 `{ error: 'jugador_vinculado' }` si el jugador ya es de otra cuenta. Reemplaza tu vínculo anterior en ese grupo. 200 `{ jugadorId }`.
- `DELETE /api/grupos/:grupoId/vinculo` → 401 sin sesión; 200 siempre (idempotente).
- `PUT /api/grupos/:grupoId/visibilidad` `{ publico: boolean }` → no pide sesión (el link es la llave). 404 si el grupo no existe. Al pasar a público por primera vez genera `id_publico` (22 base62) y lo conserva. 200 `{ publico, idPublico }`.
- `GET /api/publicos?q=` → hasta 50 `GrupoPublico`, filtro por nombre (LIKE, sin distinguir mayúsculas), orden último partido desc.
- `GET /api/publicos/:idPublico` → 404 si no existe o es privado; 200 `RespuestaGrupoPublico`. Nunca devuelve el id secreto, ids de grupo ni de jugadores.
- `POST /sync`: `puntuaciones` ahora con `id`; se valida igual que antes (incluido `deJugadorId`) y se guarda en `puntuaciones_anonimas` sin `de`. Upsert por id, gana `actualizado_en` mayor; el id no puede pertenecer a otro partido/jugador (si ya existe con otro partido o a_jugador → se descarta). Puntuaciones sin `id` (clientes viejos) se descartan en silencio. Agregados del GET salen de la tabla nueva.
- CSRF: en POST/PUT/DELETE que usan la cookie, si viene `Origin` tiene que ser el mismo host; exigir `content-type: application/json` en los que tienen cuerpo.

## Cliente (src/datos/)
- `src/datos/cuenta.ts`: `obtenerSesion()`, `entrarConGoogle(credencial)`, `salir()`, `obtenerYo()`, `vincularJugador(grupoId, jugadorId)`, `desvincular(grupoId)`, `cambiarVisibilidad(grupoId, publico)`, `buscarPublicos(q)`, `obtenerPublico(idPublico)`; errores tipados (`JugadorVinculadoError`, `SinConexionError`). Hooks `useSesion()` (cache en localStorage `golappzo:sesion` para mostrar el avatar sin señal; se refresca con red) y `useYo()`.
- Al entrar y al abrir la app con sesión: los grupos de `/api/yo` se agregan a "Tus grupos" (`registrarGrupo`, sin pisar el orden de uso si ya estaban).
- Al vincular: `elegirSoy(grupoId, jugadorId)`.
- `descargarGrupo` guarda `publico` y `vinculados` (tabla/campo local que elijas; Dexie versión nueva si hace falta).
- Puntuaciones: Dexie versión nueva, a cada puntuación local se le asigna `id` (`crypto.randomUUID()` o base62) una vez; migrar las existentes asignándoles id.

## Pantallas (src/, frontend-dev)
- Componente `BotonGoogle` que carga `https://accounts.google.com/gsi/client` a demanda y renderiza el botón oficial (tema oscuro, `google.accounts.id.initialize({ client_id, callback })`).
- Inicio: barra arriba con "Entrar con Google" o avatar → `/yo`; enlace "Grupos públicos" → `/explorar`.
- Hub: tarjeta "Vincular mi jugador" / "Vinculado como X · Cambiar" (solo con sesión); "Ajustes del grupo" con interruptor "Grupo público".
- Rutas nuevas: `/yo`, `/explorar`, `/publico/:idPublico`.

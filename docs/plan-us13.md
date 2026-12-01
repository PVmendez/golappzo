# Plan técnico US-13 (#21): pantalla de inicio, lista de grupos, código para privados

## Modelo
`migrations/0005_codigo_grupo.sql`:
- `ALTER TABLE grupos ADD COLUMN codigo TEXT;` (6 caracteres de `23456789ABCDEFGHJKMNPQRSTUVWXYZ`, sin 0/O/1/I/L). Lo genera el Worker: al crear el grupo por sync y, para los que no tienen, al primer GET del grupo (lazy). No hace falta índice único (se compara junto con el id público).
- Rellenar `id_publico` de todos los grupos que no tengan uno (todos los grupos ahora se listan). El formato tiene que ser el mismo que usa el Worker (22 base62): si SQLite no lo puede generar igual, hacerlo lazy en el Worker al listar/crear y validar ambos formatos. Elegí lo más simple y consistente. Los grupos nuevos reciben `id_publico` al crearse por sync.
- Tabla `intentos_codigo (clave TEXT PRIMARY KEY /* ip|idPublico */, fallos INTEGER NOT NULL, desde INTEGER NOT NULL)`: 5 fallos en 15 min por IP (`CF-Connecting-IP`) y grupo → 429 con `reintentarEn` (epoch ms). Un acierto borra la fila.

## API
- `GET /api/grupos/:grupoId` suma `codigo: string` (quien tiene el link lo ve) e `idPublico` siempre.
- `POST /api/grupos/:grupoId/codigo` → genera uno nuevo y lo devuelve `{ codigo }` (el viejo deja de servir). Mismas reglas CSRF que el resto de escrituras.
- `GET /api/grupos-lista?q=` (reemplaza a `/api/publicos`, que puede quedar como alias o borrarse junto con su pantalla): hasta 50 `{ idPublico, nombre, publico, jugadores, partidos, ultimoPartidoEn }` de TODOS los grupos, búsqueda que ignora mayúsculas y acentos, orden último partido desc y después creado desc. Nunca el id secreto ni el código.
- `POST /api/grupos-lista/:idPublico/entrar` `{ codigo?: string }` → público: 200 `{ grupoId }` sin código. Privado: compara el código sin distinguir mayúsculas ni espacios; 200 `{ grupoId }`, 403 `{ error: 'codigo_incorrecto' }`, 429 `{ error: 'demasiados_intentos', reintentarEn }`, 404 si no existe.
- La vista pública de solo lectura `/api/publicos/:idPublico` y la pantalla `/publico/:idPublico` se quitan: ahora un público se entra directo.

## Cliente
- `src/datos/cuenta.ts` (o un módulo nuevo `src/datos/listaGrupos.ts`): `listarGrupos(q)`, `entrarAGrupo(idPublico, codigo?) → grupoId` (después `descargarGrupo` + `registrarGrupo`), `cambiarCodigo(grupoId)`; errores `CodigoIncorrectoError`, `DemasiadosIntentosError(reintentarEn)`, `SinConexionError`. `useInfoGrupo(grupoId)` suma `codigo`.

## Pantallas (estilo Transmisión + logo Placa; Pablo no quiere nada simplón)
- `/` **Inicio nuevo**: ya no redirige al hub con un solo grupo ni muestra el formulario de una. Pantalla de presentación tipo apertura de transmisión: logo Placa grande, bajada, "Entrar con Google"/avatar arriba, y tres acciones grandes: **Mis grupos** (con la lista de los grupos de este celular, del último usado; si hay un partido en curso en alguno, mostrarlo destacado "EN VIVO"), **Buscar grupos** → `/grupos`, **Crear grupo** → `/crear` (el formulario actual en su propia pantalla). Se mantiene la regla de retomar: al abrir la app, si este celular marca un partido en curso, entra directo al Juego.
- `/grupos` **Buscar grupos** (reemplaza `/explorar`): buscador, lista tipo "tabla de posiciones" de TV con nombre, jugadores, partidos y último partido; candado en los privados. Tocar público → entra. Tocar privado → panel/hoja "Código del grupo" con campo grande de 6 caracteres (mayúsculas automáticas), "Entrar", errores "Código incorrecto" y "Demasiados intentos. Probá de nuevo en N min". Sin señal: "Necesita conexión".
- `/crear` formulario de crear grupo (el `FormularioGrupo` actual).
- Hub "Ajustes del grupo": muestra el código grande, "Compartir código" (share/copiar: "Código de <grupo> en GolAPPzo: K7P2QX") y "Cambiar código". El interruptor "Grupo público" queda con texto nuevo: público = cualquiera entra desde la lista; privado = se entra con código o con el link.
- Links del hub "Crear otro grupo"/"Cambiar de grupo" que hoy van a `/?nuevo` pasan a `/crear` y `/`.

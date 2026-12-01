# Plan US-14: tu jugador es uno solo para todos los grupos

Pedido de Pablo (2026-12-01): vincular una sola vez; después, en cada grupo quedás como ese jugador, con estadísticas globales, y nadie se puede hacer pasar por vos en otro grupo. Reemplaza el "un vínculo que elegís por grupo" de US-12.

## Modelo
- La identidad global es la cuenta (`usuarios`). Se suma `usuarios.nombre_jugador TEXT` (tu nombre de jugador; por defecto el nombre de pila de Google). Migración nueva `0007_jugador_global.sql`. Los datos del partido siguen apuntando a `jugadores` de cada grupo; `vinculos (usuario_id, grupo_id, jugador_id)` sigue siendo el puente (una fila por grupo) pero ahora lo maneja la app sola. En producción hay 0 vínculos, así que no hay datos que migrar.
- "Vincular una sola vez" = la primera vez que entrás con Google confirmás tu nombre de jugador (pantalla corta "¿Cómo te dicen en la cancha?" con el nombre de pila precargado). Se puede cambiar después en Mi perfil.

## Al entrar a un grupo con sesión (automático)
`POST /api/grupos/:grupoId/yo` (cookie obligatoria, mismoOrigen, JSON):
1. Si ya tenés vínculo en el grupo → `{ jugadorId, estado: 'vinculado' }`.
2. Si no: busca jugadores habituales (no invitados) del grupo, sin vínculo, cuyo nombre normalizado (minúsculas, sin acentos, sin espacios extra) sea igual a tu `nombre_jugador`. Si hay exactamente uno → lo vincula y responde `estado: 'auto'`. Si hay varios → `estado: 'elegir'` con la lista de candidatos, sin vincular.
3. Si no hay ninguno → `estado: 'nuevo'`, sin vincular ni crear nada (abrir un grupo público no te agrega solo).
- `POST /api/grupos/:grupoId/yo/sumarme` → crea un jugador habitual con tu `nombre_jugador` y lo vincula (`{ jugadorId }`). El jugador se crea en el servidor con un id del mismo formato que los del cliente; el celular lo baja con `descargarGrupo`.
- `PUT /api/grupos/:grupoId/vinculo` sigue existiendo para "No soy yo" / elegir otro (409 si es de otra cuenta). `DELETE` también.
- El hub, con sesión: "Jugás como Valentino" (con "No soy yo" que abre la elección), o la tarjeta "No estás en este grupo · Sumarme como Valentino" (y "Soy otro de la lista" → elegir), o el selector si hubo varios candidatos. Sin sesión, nada cambia.
- El cliente llama a `/yo` al abrir un grupo con sesión (CargaGrupo/Hub) y también, al entrar con Google, para cada grupo del celular. Al quedar vinculado fija `elegirSoy(grupoId, jugadorId)`.

## Nadie se hace pasar por vos
- Un jugador vinculado a una cuenta no aparece para elegir en "Soy X" (Puntuar) ni en Vincular para otras cuentas o celulares sin esa sesión (el GET del grupo ya trae `vinculados`). Con sesión y vínculo, "Soy" queda fijo en tu jugador (no se puede cambiar a otro).
- Servidor: en `/sync`, una puntuación cuyo `deJugadorId` está vinculado a una cuenta solo vale si el pedido trae la cookie de esa cuenta; si no, se descarta en silencio (como las otras reglas). La validación usa el `de` y lo descarta: la nube sigue sin guardar quién puntuó.
- Jugadores sin cuenta siguen funcionando como siempre (sin cuentas es una regla del producto).

## Estadísticas globales
- Mi perfil ya suma todos los grupos vinculados. Como ahora la vinculación es automática, quedan todos tus grupos. Destacar el total arriba ("Tus números en todos los grupos": PJ, G, A, ★) y después el detalle por grupo.

## Fuera de alcance
- Unir dos jugadores del mismo grupo (duplicados) en uno: R2.

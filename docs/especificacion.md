# Especificación del MVP

Especificación funcional de US-01..US-14 para desarrollar sin preguntar. Fuente:
`docs/producto.md`, issues con label `historia`, `docs/arquitectura.md`. Las decisiones que
no estaban en esas fuentes están en `docs/decisiones.md`. Textos entre comillas: textos
exactos de la UI.

## 0. Global

### 0.1 Rutas (SPA, React Router)

| Ruta | Pantalla | Historias |
|---|---|---|
| `/` | Inicio (logo, Mis grupos, Buscar grupos, Crear grupo) | US-13 (antes US-01) |
| `/crear` | Crear grupo | US-13, US-01 |
| `/grupos` | Buscar grupos (todos, privados con candado) | US-13 |
| `/g/:grupoId` | Grupo (hub). Es el **link del grupo** que se comparte | US-01, US-07, US-11 |
| `/g/:grupoId/jugadores` | Jugadores | US-01 |
| `/g/:grupoId/armar` | Armado del partido | US-03, US-02 |
| `/g/:grupoId/partido/:partidoId` | Juego (marcar o solo mirar) | US-04, 05, 06, 09, 10, 07 |
| `/g/:grupoId/partido/:partidoId/resumen` | Resumen de un partido terminado | US-07, US-08 |
| `/g/:grupoId/estadisticas` | Estadísticas (tabla + historial) | US-08 |
| `/g/:grupoId/puntuar/:partidoId` | Puntuar compañeros | US-11 |
| `/g/:grupoId/vincular` | Elegir mi jugador ("No soy yo") | US-12, US-14 |
| `/yo` | Mi perfil (con sesión de Google) | US-12, US-14 |
| `/yo/nombre` | ¿Cómo te dicen en la cancha? | US-14 |

- `/explorar` y `/publico/:idPublico` (US-12) se quitan y redirigen a `/grupos`; `/?nuevo`
  redirige a `/` (US-13).
- Cualquier otra ruta redirige a `/`.
- El worker sirve `index.html` para toda ruta que no sea `/api/*` ni un asset (fallback SPA).
- Orientación vertical (`"orientation": "portrait"` en el manifest).
- Todas las pantallas salvo Juego tienen arriba una barra con "‹ Volver" (al hub; en el hub
  no hay) y el nombre del grupo.

### 0.2 Estado local del celular (no se sincroniza)

`localStorage`, envuelto en try/catch:
- `golappzo:grupos`: ids de grupos abiertos en este celular, con nombre y fecha de último uso.
- `golappzo:marcador:<partidoId>` = `1`: este celular es el que marca ese partido.
- `golappzo:soy:<grupoId>` = `jugadorId`: quién es el dueño de este celular (US-11).
- `golappzo:sesion` y `golappzo:yo`: copia de la sesión de Google (nombre, foto, vínculos por grupo) para
  mostrarla sin señal (US-12). La sesión de verdad es la cookie.

### 0.3 Cargar un grupo

Al entrar a cualquier `/g/:grupoId/...`:
1. Se agrega el grupo a `golappzo:grupos`.
2. Se muestra lo que haya en IndexedDB y, si hay señal, se hace `GET /api/grupos/:grupoId`
   y se mezcla en IndexedDB (idempotente por id; `terminadoEn` no nulo gana sobre nulo).
3. Si el grupo no está en IndexedDB y el GET falla por red: pantalla "No pudimos cargar el
   grupo. Revisá la señal y probá de nuevo." con botón "Reintentar".
4. Si el GET da 404 y no está local: "Este grupo no existe. Revisá el link." con botón
   "Ir al inicio".

### 0.4 Sincronización y estado de conexión

- Toda escritura va a IndexedDB + cola `pendientes` y se manda con `POST /sync` al abrir,
  al volver `online`, después de cada escritura si hay señal y cada 10 s en la pantalla de
  Juego (en el resto de la app, cada 30 s). El Juego no levanta otro loop: mientras está
  abierto en modo marcar registra un "intervalo preferido" de 10 s para el grupo y el loop de
  sincronización del grupo usa el menor entre su intervalo y los preferidos (la capa de datos
  no conoce las rutas).
- Indicador en la barra superior de todas las pantallas (en Juego, chico en una esquina):
  sin señal y con pendientes → "Sin señal · N sin subir"; con señal y pendientes →
  "Subiendo…"; sin pendientes → nada.

### 0.5 Retomar un partido en curso

Un partido está **en curso** si `terminadoEn` es nulo. Hay a lo sumo uno por grupo
(US-03 no deja armar otro).
- Al abrir la app (`/` o `/g/:grupoId`), si hay un partido en curso y este celular tiene
  `golappzo:marcador:<partidoId>`, se va **directo** a `/g/:grupoId/partido/:partidoId`.
  Solo en la primera pantalla de la app (recién abierta): si después se navega al hub o al
  Inicio desde dentro de la app, no se redirige (el hub muestra "Volver al partido" y el
  Inicio lo destaca "EN VIVO") y volver atrás desde el Juego no redirige otra vez. Con
  varios grupos, `/` entra al Juego del grupo que tenga el partido en curso. Sin partido
  que marque este celular, `/` muestra el Inicio (US-13): ya no redirige al hub.
- La pantalla de Juego se reconstruye entera desde IndexedDB: marcador y contadores desde
  los eventos, cronómetro desde `empezadoEn` (no se pausa nunca), intervalo de arquero desde
  `cambioArqueroMin`. Se vuelve a pedir Wake Lock.
- Lo que no se recupera: un panel de asistencia abierto al cerrar (el gol queda sin
  asistencia) y las alertas de arquero que pasaron con la app cerrada (ver US-10).

### 0.6 Dos celulares en el mismo grupo

MVP: **un solo celular marca; los demás miran.**
- Marca el celular que tocó "Iniciar partido" (guarda `golappzo:marcador:<id>`).
- Otro celular que abre el grupo ve en el hub el aviso del partido en curso con "Ver
  partido". La pantalla de Juego se abre en **modo solo mirar**: marcador, cronómetro y
  botones de jugadores con sus goles, pero los botones no responden, no hay "Deshacer" ni
  "Terminar partido", y arriba dice "Solo mirar · Lo marca otro celular". Se refresca con
  `GET` cada 15 s y muestra "Actualizado hace N s".
- Botón "Tomar el marcador" (abajo, chico) → diálogo "Usalo solo si el otro celular ya no
  puede marcar (se quedó sin batería, se fue). ¿Marcar desde este celular?" con "Tomar el
  marcador" / "Cancelar". Confirmado: este celular pasa a marcar. No se avisa al otro.
- Si llega por GET que el partido terminó, cualquier celular en Juego pasa al Resumen.
- Como los eventos solo se agregan y tienen id propio, si dos celulares marcan a la vez no
  se rompe nada: se suman los eventos de ambos.

### 0.7 Estilo común

- Fondo `--color-cancha`, texto `--color-tiza`. Equipo A = `--color-equipo-a` (verde),
  Equipo B = `--color-equipo-b` (ámbar). Siempre se nombran "Equipo A" y "Equipo B".
- Botones táctiles de al menos 48 px fuera de Juego; en Juego, ver US-04.
- Números con coma decimal ("0,8"). Fechas en formato corto rioplatense: "mar 1/12 · 20:05".
- Nombres: se recortan espacios; jugador hasta 24 caracteres, grupo hasta 40.

---

## US-01 (#1) Tener al grupo cargado una sola vez

### Pantallas
**Inicio `/`**
- Sin grupos en este celular: título "GolAPPzo", texto "Marcador de fútbol 5 y 7. Cada uno
  toca su nombre cuando hace un gol.", campo "Nombre del grupo" (placeholder "Ej: Fútbol de
  los martes"), botón "Crear grupo" (deshabilitado con el campo vacío).
- Con un solo grupo: redirige a `/g/:grupoId` (o al Juego, ver 0.5).
- Con varios: "Tus grupos" (lista por último uso, tocar abre el hub) y abajo el mismo
  formulario con título "Crear otro grupo".
- `/?nuevo` (viene del hub): nunca redirige. Muestra "Tus grupos" (aunque haya uno solo) y
  el formulario con título "Crear otro grupo".

**Grupo (hub) `/g/:grupoId`**
- Título: nombre del grupo.
- Avisos arriba (si aplican): partido en curso (US-03/0.6), puntuar (US-11).
- Botones grandes en columna: "Armar partido", "Estadísticas", "Jugadores", "Compartir link".
- Al pie, chico (link de texto, no botón grande, al menos 48 px de alto): "Crear otro grupo"
  si este celular tiene un solo grupo, "Cambiar de grupo" si tiene varios. Lleva a `/?nuevo`.
- "Compartir link": Web Share API con texto "Sumate al grupo <nombre> en GolAPPzo" y la URL
  `<origen>/g/<grupoId>`; si no hay Web Share, copia al portapapeles y muestra "Link
  copiado".

**Jugadores `/g/:grupoId/jugadores`**
- Título "Jugadores" y contador "12 jugadores": cuenta solo los habituales (los invitados
  no suman).
- Campo "Nombre o apodo" + botón "Agregar". Enter también agrega; el campo se vacía y
  conserva el foco para cargar el siguiente.
- Lista alfabética de habituales. Debajo, si hay, sección "Invitados" con los jugadores
  `invitado = true` (solo lectura).
- Si el nombre ya existe en el grupo (comparando sin mayúsculas, acentos ni espacios de
  más): no se agrega y se muestra "Ya hay un jugador llamado Juan. Agregalo con otro apodo."
- Botón "Listo" al pie → hub.

### Flujo
1. Inicio → escribe nombre → "Crear grupo" → se crea el grupo y se navega a
   `/g/:grupoId/jugadores`.
2. Agrega nombres uno tras otro → "Listo" → hub → "Compartir link".
3. Otro celular abre el link → 0.3 → ve el hub y en "Jugadores" los mismos nombres.

### Datos
- Escribe `Grupo { id (22 base62 aleatorio), nombre, creadoEn }` y
  `Jugador { id, grupoId, nombre, invitado: false, creadoEn }` → IndexedDB + `pendientes`.
- Lee jugadores del grupo desde IndexedDB; el GET de 0.3 trae los de la nube.

### Criterios de aceptación
```gherkin
Escenario: el organizador carga su grupo por primera vez
  Dado que abro la app por primera vez y no tengo cuenta creada
  Cuando creo el grupo "Fútbol de los martes" y agrego 12 nombres
  Entonces el grupo queda guardado en la nube con los 12 jugadores
  Y cualquiera que abra el link del grupo desde otro celular los ve sin volver a cargarlos

Escenario: crear el grupo sin señal
  Dado que no tengo internet
  Cuando creo el grupo y agrego 3 jugadores
  Entonces los veo en la lista y se suben a la nube cuando vuelve la señal

Escenario: nombre repetido
  Dado que el grupo tiene a "Juan"
  Cuando intento agregar " juan "
  Entonces no se agrega y veo "Ya hay un jugador llamado Juan. Agregalo con otro apodo."

Escenario: link de un grupo inexistente
  Cuando abro "/g/noexiste" con señal
  Entonces veo "Este grupo no existe. Revisá el link."

Escenario: reabrir la app
  Dado que ya creé un grupo en este celular
  Cuando abro la app en "/"
  Entonces entro directo al hub de mi grupo

Escenario: crear un segundo grupo
  Dado que tengo un solo grupo en este celular y estoy en su hub
  Cuando toco "Crear otro grupo"
  Entonces veo "Tus grupos" con mi grupo y el formulario "Crear otro grupo"
  Y al crear "Fútbol de los jueves" voy a sus Jugadores
  Y al abrir la app en "/" veo los dos en "Tus grupos"
```

### Fuera de alcance
Editar, renombrar, borrar o fusionar jugadores (R2); renombrar el grupo; cuentas; foto o
emoji por jugador (R2).

---

## US-03 (#3) Armar los dos equipos de hoy

El armado tiene dos pasos en la misma ruta (pedido de Pablo): primero se arma el partido
(quiénes vinieron y cómo se juega) y después, antes de iniciar, se arman los equipos.

### Pantalla Armado `/g/:grupoId/armar`, Paso 1 "Armar partido"
- Título "Armar partido".
- Selector de formato (dos botones): "Fútbol 5" / "Fútbol 7". Por defecto el formato del
  último partido del grupo; si no hay, "Fútbol 5". Debajo, texto "10 jugadores" o "14
  jugadores" (informativo).
- Fila "Cambio de arquero cada" [−] "6 min" [+]. Rango 1 a 30, por defecto el del último
  partido del grupo o 6.
- Resumen fijo arriba de la lista: "Presentes: 8 de 10" (presentes / jugadores que pide el
  formato: 10 en Fútbol 5, 14 en Fútbol 7).
- Botón "+ Invitado" (US-02).
- Lista de jugadores del grupo: habituales en orden alfabético y después "Invitados
  anteriores" (invitados de otros partidos). Cada fila: casilla de presente + nombre (toda
  la fila es tocable). En este paso no hay botones A/B.
- Botón fijo abajo "Armar equipos". Deshabilitado con menos de 2 presentes, con el motivo
  debajo: "Elegí al menos 2 jugadores". Al tocarlo pasa al Paso 2 sin cambiar de ruta.

### Pantalla Armado, Paso 2 "Equipos"
- Título "Equipos". Arriba a la izquierda, botón "‹ Volver": vuelve al Paso 1 conservando
  formato, intervalo, presentes y los equipos ya asignados. El "atrás" del celular hace lo
  mismo.
- Debajo del título, línea chica de recordatorio: "Fútbol 5 · Arquero cada 6 min".
- Resumen fijo arriba de la lista: "Presentes: 10 · Equipo A: 5 · Equipo B: 5".
- Lista solo con los presentes, en el mismo orden del Paso 1. Cada fila: nombre (y
  etiqueta "Invitado" si corresponde) y a la derecha dos botones "A" y "B" con el color del
  equipo (tocar el elegido otra vez lo deja sin equipo).
- Botón fijo abajo "Iniciar partido". Deshabilitado, con el motivo debajo, si:
  - no hay al menos un jugador en cada equipo: "Asigná al menos un jugador a cada equipo";
  - hay presentes sin equipo: "Falta asignar equipo a N presentes" (con 1: "Falta asignar
    equipo a 1 presente").
- Si los equipos tienen distinta cantidad, al tocar "Iniciar partido" aparece el diálogo
  "Los equipos tienen distinta cantidad (6 contra 4). ¿Empezar igual?" con "Empezar igual" /
  "Volver".
- Si al volver al Paso 1 se desmarca a un presente, pierde su equipo; si se marca uno
  nuevo, llega al Paso 2 sin equipo.

### Ambos pasos
- El paso actual y lo elegido viven en el estado de la pantalla (no se guardan): si se sale
  del armado o se cierra la app antes de "Iniciar partido", no queda nada y se arranca de
  nuevo desde el Paso 1. No hay partido hasta tocar "Iniciar partido".
- Si ya hay un partido en curso en el grupo, la ruta redirige al hub (ahí está "Volver al
  partido" / "Ver partido").

### Hub mientras hay partido en curso
- Aviso arriba: "Partido en curso · Faltan 23:10 · 3 – 1".
- El botón "Armar partido" se reemplaza por "Volver al partido" (si este celular marca) o
  "Ver partido" (si no).

### Flujo
1. Hub → "Armar partido" → Paso 1: elige formato e intervalo, agrega invitados si hace
   falta y marca presentes → "Armar equipos".
2. Paso 2: asigna A/B a cada presente (puede ir y volver con "‹ Volver" sin perder nada).
3. "Iniciar partido" (con diálogo si están desparejos) → se crea el partido, este celular
   queda como marcador, se desbloquea el audio (US-10) y se navega al Juego.

### Datos
- Lee jugadores del grupo y el último partido (para formato e intervalo por defecto).
- Escribe recién al tocar "Iniciar partido": `Partido { id, grupoId, formato, duracionMin:
  60, cambioArqueroMin, empezadoEn: ahora, terminadoEn: null }` y un `PartidoJugador {
  partidoId, jugadorId, equipo }` por presente → IndexedDB + `pendientes`.
  `golappzo:marcador:<partidoId>` = 1. Los invitados nuevos se escriben al agregarlos
  (US-02).

### Criterios de aceptación
```gherkin
Escenario: partido de 5 con 10 presentes
  Dado que tengo 12 jugadores en el grupo y vinieron 10
  Cuando marco los 10 presentes, elijo "Fútbol 5" y toco "Armar equipos"
  Y asigno 5 a cada equipo
  Entonces puedo tocar "Iniciar partido"
  Y la pantalla de juego muestra los 10 botones agrupados por color de equipo

Escenario: primero el partido, después los equipos
  Dado que estoy en "Armar partido"
  Entonces veo formato, cambio de arquero, "+ Invitado" y la lista con casillas de presente
  Y no veo botones "A" ni "B" ni "Iniciar partido"
  Y el resumen dice "Presentes: 0 de 10" (con Fútbol 5)

Escenario: no se arman equipos con menos de 2
  Dado que marqué 1 presente
  Entonces "Armar equipos" está deshabilitado y dice "Elegí al menos 2 jugadores"

Escenario: el paso de equipos muestra solo a los presentes
  Dado que marqué 10 presentes de 12
  Cuando toco "Armar equipos"
  Entonces veo "Equipos" con solo esos 10 jugadores, cada uno con botones "A" y "B"
  Y el resumen dice "Presentes: 10 · Equipo A: 0 · Equipo B: 0"

Escenario: volver conserva todo
  Dado que estoy en "Equipos" con 3 jugadores asignados
  Cuando toco "‹ Volver"
  Entonces veo "Armar partido" con el mismo formato, intervalo y presentes
  Y si toco "Armar equipos" los 3 siguen con su equipo

Escenario: desmarcar a alguien después de asignarlo
  Dado que "Juan" estaba en el Equipo A
  Cuando vuelvo a "Armar partido", lo desmarco y toco "Armar equipos"
  Entonces "Juan" no aparece y el Equipo A tiene uno menos

Escenario: equipos desparejos
  Dado que asigné 6 jugadores al Equipo A y 4 al B
  Cuando toco "Iniciar partido"
  Entonces la app me avisa "Los equipos tienen distinta cantidad (6 contra 4). ¿Empezar igual?"
  Y si toco "Empezar igual" empieza el partido
  Y si toco "Volver" sigo en "Equipos" con todo como estaba

Escenario: intervalo de arquero configurado
  Dado que estoy armando el partido
  Cuando pongo el cambio de arquero en 10 min, armo los equipos e inicio el partido
  Entonces el partido queda guardado con cambio de arquero cada 10 minutos

Escenario: intervalo por defecto
  Dado que el grupo no tiene partidos anteriores
  Cuando abro "Armar partido"
  Entonces el cambio de arquero dice "6 min" y el formato es "Fútbol 5"

Escenario: falta asignar equipo
  Dado que marqué 10 presentes, toqué "Armar equipos" y 1 no tiene equipo
  Entonces "Iniciar partido" está deshabilitado y dice "Falta asignar equipo a 1 presente"

Escenario: no se guarda nada antes de iniciar
  Dado que estoy en "Equipos" con los equipos armados
  Cuando salgo del armado sin tocar "Iniciar partido"
  Entonces no hay partido en curso y "Armar partido" arranca de nuevo en el primer paso

Escenario: no se arman dos partidos a la vez
  Dado que hay un partido en curso en el grupo
  Cuando abro el hub
  Entonces no veo "Armar partido" sino "Volver al partido" o "Ver partido"
```

### Fuera de alcance
Equipos parejos automáticos o al azar (R2); cambiar a alguien de equipo con el partido
empezado (R2); duración distinta de 60 min; guardar un armado a medias.

---

## US-02 (#2) Sumar a un invitado en segundos

### Pantalla (dentro de Armado)
- "+ Invitado" abre, sin salir de la pantalla, una fila con campo "Nombre del invitado"
  (foco automático), botón "Agregar" y "Cancelar".
- Al agregar: el invitado aparece **primero** en la lista, presente y sin equipo, con la
  etiqueta "Invitado". Se le asigna A/B como a cualquiera.
- Nombre repetido: mismo mensaje y regla que US-01.
- Queda guardado en el grupo; en los próximos armados aparece en "Invitados anteriores".

### Datos
Escribe `Jugador { invitado: true }` → IndexedDB + `pendientes`.

### Criterios de aceptación
```gherkin
Escenario: viene "el primo de Juan"
  Dado que estoy armando el partido
  Cuando toco "+ Invitado" y escribo "Primo de Juan"
  Entonces aparece en la lista de presentes, marcado como invitado, sin salir de la pantalla de armado

Escenario: el invitado vuelve otra semana
  Dado que "Primo de Juan" jugó un partido anterior
  Cuando abro "Armar partido"
  Entonces aparece en "Invitados anteriores" y lo puedo marcar presente

Escenario: invitado sin señal
  Dado que no tengo internet
  Cuando agrego un invitado y empiezo el partido
  Entonces el invitado y sus goles se suben cuando vuelve la señal
```

### Fuera de alcance
Convertir un invitado en habitual (R2).

---

## US-04 (#4) Registrar un gol tocando a quien lo hizo

### Pantalla Juego `/g/:grupoId/partido/:partidoId` (modo marcar)
De arriba a abajo, todo visible sin scroll:
1. **Barra superior** (≈8% del alto): cronómetro "Faltan 36:19" a la izquierda, "Arquero
   2:19" en el centro (US-10). "Terminar partido" (botón chico con borde, US-07) va arriba a
   la izquierda del marcador; arriba a la derecha, el indicador de conexión.
2. **Marcador** (≈25% del alto): "3 – 1", el número de A en verde y el de B en ámbar,
   "Equipo A" / "Equipo B" chicos en las esquinas de abajo de la caja negra (US-06).
3. **Botones de jugadores**: dos columnas (izquierda A, derecha B), fondo del color del
   equipo, texto oscuro. Cada botón: nombre grande y, si hizo goles, "· 2". Orden
   alfabético. Alto de cada botón ≥ 1/7 del alto de pantalla; si un equipo tiene más de 4
   jugadores, sus botones se reparten en dos subcolumnas para que entren (con 5 en una
   columna, en 640 px el marcador quedaba de unos 60 px).
4. **Barra inferior**: "Deshacer" (US-05).

Al tocar un jugador:
- El gol se guarda y el marcador y su contador cambian en < 1 s (sin esperar red).
- Confirmación: el botón destella en blanco ~300 ms, aparece un "+1" grande sobre el número
  de su equipo en el marcador (~1,5 s) y vibra 100 ms (`navigator.vibrate`, si existe).
- Se abre el panel de asistencia (US-09).

### Datos
- Escribe `Evento { id, partidoId, tipo: 'gol', jugadorId, eventoRef: null, minutoMs:
  ahora - empezadoEn, creadoEn: ahora }` → IndexedDB + `pendientes`.
- Marcador = goles vivos (gol sin `deshacer` que lo refiera) sumados al equipo de su
  `PartidoJugador`. Función pura.

### Criterios de aceptación
```gherkin
Escenario: Juan (Equipo A) mete un gol
  Dado que el partido está en curso y va 2–1 a favor del Equipo A
  Y el botón de Juan está en la columna del Equipo A
  Cuando toco el botón de Juan
  Entonces en menos de 1 segundo el marcador pasa a 3–1, el contador de Juan muestra un gol más
  Y hay una confirmación visual y vibración

Escenario: gol sin señal
  Dado que no hay internet
  Cuando toco el botón de Juan
  Entonces el marcador se actualiza igual y el gol se sube cuando vuelve la señal

Escenario: dos goles seguidos
  Dado que acabo de registrar un gol de Juan
  Cuando toco "Sin asistencia" y después el botón de Pedro (Equipo B)
  Entonces el marcador suma uno a cada equipo

Escenario: F7 entra en pantalla
  Dado un partido de Fútbol 7 con 7 jugadores por equipo en un celular de 640 px de alto
  Entonces los 14 botones se ven sin scroll y cada uno mide al menos 1/7 del alto

Escenario: modo solo mirar
  Dado que el partido lo marca otro celular
  Cuando toco el botón de un jugador
  Entonces no se registra ningún gol
```

### Fuera de alcance
Gol en contra (R2); sonido al hacer gol; editar el minuto de un gol.

---

## US-05 (#5) Corregir un toque equivocado

### Pantalla (barra inferior del Juego)
- Botón "Deshacer" ancho completo, ≥ 1/10 del alto. Si hay goles vivos dice "Deshacer gol
  de Pedro" (el último gol vivo); si no hay, "Deshacer" deshabilitado.
- Un toque anula ese gol **sin confirmación**. Aviso breve (2 s): "Gol de Pedro anulado".
- Se puede tocar varias veces: cada toque anula el gol vivo anterior.
- Si el panel de asistencia está abierto, "Deshacer" anula el gol recién hecho y cierra el
  panel.
- En modo solo mirar no aparece.

### Datos
Escribe `Evento { tipo: 'deshacer', jugadorId: null, eventoRef: <id del gol>, minutoMs }`.
La asistencia de ese gol deja de contar. No se borra nada.

### Criterios de aceptación
```gherkin
Escenario: se tocó a Pedro en vez de a Juan
  Dado que el último gol se registró a nombre de Pedro por error
  Cuando toco "Deshacer gol de Pedro"
  Entonces se resta el gol de Pedro y el marcador vuelve al valor anterior, sin pedir confirmación

Escenario: deshacer anula también la asistencia
  Dado que el último gol fue de Juan con asistencia de Pedro
  Cuando toco "Deshacer"
  Entonces Juan pierde el gol y Pedro la asistencia

Escenario: deshacer dos veces
  Dado que van goles de Juan y después de Pedro
  Cuando toco "Deshacer" dos veces
  Entonces se anulan los dos y el marcador vuelve al de antes de ambos

Escenario: nada para deshacer
  Dado que el partido va 0–0
  Entonces el botón "Deshacer" está deshabilitado
```

### Fuera de alcance
Rehacer; deshacer un gol que no sea el último vivo; deshacer solo la asistencia.

---

## US-06 (#6) Ver el marcador desde la cancha

### Pantalla (Juego)
- Dígitos del marcador de al menos 20% del alto de pantalla, en negrita, fondo negro;
  contraste ≥ 7:1. Si algún equipo llega a dos dígitos, los números se achican lo justo para
  entrar a lo ancho (≈15–17% del alto con "10 – 10"). "Equipo A" / "Equipo B" van chicos en
  las esquinas de abajo del marcador, sin robarle alto a los números.
- Cronómetro: cuenta regresiva "Faltan MM:SS" desde 60:00, calculada siempre como
  `duracionMin·60000 − (ahora − empezadoEn)`; dígitos ≥ 5% del alto. Al llegar a cero muestra
  "¡Tiempo!" y se queda así; el partido sigue abierto hasta "Terminar partido". Al llegar a
  cero suena y vibra una vez (mismo sonido que US-10, vibración más larga
  `[600, 200, 600, 200, 600]` para distinguirla) con el texto "¡Tiempo!". Si la app se abre
  más de 60 s después del final, muestra "¡Tiempo!" sin sonar ni vibrar.
- Wake Lock: se pide al entrar al Juego (marcar o mirar), se vuelve a pedir en cada
  `visibilitychange` a visible y se suelta al salir o terminar. Si el navegador no lo
  soporta o lo rechaza, aviso chico una sola vez por entrada al Juego, abajo del área del
  marcador: "Tu celular puede apagar la pantalla. Subí el tiempo de bloqueo." Se va solo a
  los 15 s o al tocarlo.

### Criterios de aceptación
```gherkin
Escenario: consulta desde el medio de la cancha
  Dado que el dispositivo está al costado, a mitad de cancha, y el partido está en curso
  Cuando miro la pantalla desde unos 15 metros
  Entonces leo el resultado (números grandes, alto contraste) y la pantalla no se apagó durante el partido

Escenario: Wake Lock se recupera
  Dado que estoy en el Juego y salgo a otra app y vuelvo
  Entonces se vuelve a pedir el Wake Lock

Escenario: cronómetro tras cerrar la app
  Dado que empecé el partido a las 20:00 y cerré la app
  Cuando la vuelvo a abrir a las 20:25
  Entonces entro directo al Juego y el cronómetro dice "Faltan 35:00"

Escenario: fin del tiempo
  Cuando se cumplen 60 minutos de juego
  Entonces el cronómetro muestra "¡Tiempo!", suena una alerta y puedo seguir registrando goles
```

### Fuera de alcance
Pausar el cronómetro; modo de bajo consumo y aviso de batería baja.

---

## US-09 (#9) Sumar la asistencia sin frenar

### Panel de asistencia (en el Juego, tras cada gol)
- Reemplaza el área de botones de jugadores (marcador, cronómetro y "Deshacer" siguen
  visibles). Título "¿Quién asistió a Juan?".
- Botones grandes con los compañeros de equipo del goleador (mismo color, con su contador
  de asistencias), y un botón "Sin asistencia" con borde. Con más de 4 compañeros, en dos
  columnas (mismo criterio que US-04).
- Barra de cuenta regresiva de 5 s. Al llegar a 0 se cierra solo: gol sin asistencia.
- Tocar un compañero registra la asistencia y vuelve a los botones de jugadores.
- Si el goleador es el único de su equipo, no se abre el panel.

### Datos
Escribe `Evento { tipo: 'asistencia', jugadorId: <asistidor>, eventoRef: <id del gol> }`.
No sumar asistencia = no se escribe nada.

### Criterios de aceptación
```gherkin
Escenario: Pedro asiste a Juan
  Dado que acabo de tocar el botón de Juan y el gol ya se registró
  Y aparecen los compañeros de equipo de Juan y un botón "Sin asistencia"
  Cuando toco a Pedro
  Entonces Pedro suma una asistencia y la pantalla vuelve al marcador

Escenario: nadie elige asistidor
  Dado que acabo de registrar un gol
  Cuando pasan 5 segundos sin tocar nada
  Entonces el gol queda sin asistencia y la pantalla vuelve al marcador

Escenario: "Sin asistencia"
  Dado que acabo de registrar un gol
  Cuando toco "Sin asistencia"
  Entonces el gol queda sin asistencia y la pantalla vuelve al marcador

Escenario: solo compañeros de equipo
  Dado que Juan es del Equipo A
  Cuando se abre el panel de asistencia
  Entonces no aparece ningún jugador del Equipo B ni el propio Juan
```

### Fuera de alcance
Asistencia de un rival; cambiar la asistencia después.

---

## US-10 (#10) Saber cuándo rotar al arquero

### Pantalla (Juego)
- En la barra superior, "Arquero M:SS": tiempo hasta el próximo cambio, calculado desde
  `empezadoEn` y `cambioArqueroMin` (no con temporizadores acumulados). Después del último
  cambio antes del final, el contador desaparece.
- Cambios en los minutos N, 2N, 3N… menores que `duracionMin`. Si un cambio cae justo en el
  minuto 60, no hay alerta de arquero: solo la de "¡Tiempo!" (US-06).
- Alerta: cartel "Cambio de arquero" en letras grandes que tapa el área del marcador
  (nunca los botones de jugadores ni "Deshacer"), parpadeando en blanco; sonido de tres pitidos (Web
  Audio) y vibración `[300, 150, 300]`. Se va solo a los 10 s o al tocarlo.
- El audio se desbloquea con el toque de "Iniciar partido" (y con el primer toque en el
  Juego al retomar), por la restricción de iOS.
- Si la app estaba cerrada o en segundo plano cuando tocaba el cambio: al volver se muestra
  la alerta solo si el cambio fue hace menos de 60 s; si no, se omite.
- En modo solo mirar se ve el contador pero no suena ni vibra.

### Criterios de aceptación
```gherkin
Escenario: alerta por defecto
  Dado que empezó un partido de 60 minutos sin cambiar el intervalo de arquero (6 min)
  Cuando se cumplen 6 minutos de juego
  Entonces suena una alerta y la pantalla muestra "Cambio de arquero"
  Y se repite cada 6 minutos hasta el final

Escenario: intervalo configurado
  Dado que al armar el partido configuré el cambio de arquero cada 10 minutos
  Cuando se cumplen 10 minutos de juego
  Entonces suena la alerta de cambio de arquero

Escenario: alerta justo al terminar
  Dado un intervalo de 6 minutos
  Cuando se cumplen 60 minutos
  Entonces no aparece "Cambio de arquero", solo "¡Tiempo!"

Escenario: cronómetro calculado desde el inicio
  Dado que el partido empezó hace 13 minutos y reabro la app
  Entonces "Arquero" muestra 5:00 y la próxima alerta suena al minuto 18
```

### Fuera de alcance
Elegir quién es el arquero; cambiar el intervalo con el partido empezado.

---

## US-07 (#7) Cerrar y guardar el partido

### Pantallas
- **Botón "Terminar partido"**: solo en el celular que marca (en modo solo mirar no está),
  arriba a la izquierda del marcador.
- **Diálogo** al tocar "Terminar partido": "¿Terminar el partido?", texto "Va 7 – 5.",
  botones "Terminar" / "Seguir jugando" (el foco arranca en "Seguir jugando"). Si falla el
  guardado local: "No se pudo terminar el partido. Probá de nuevo."
- **Resumen `/g/:grupoId/partido/:partidoId/resumen`**:
  - Fecha "mar 1/12 · 20:05" y marcador grande "7 – 5" con "Equipo A" / "Equipo B".
  - Dos listas (una por equipo, con su color) con todos los que jugaron: nombre, goles
    ("2 goles") y asistencias ("1 asist."); los que no hicieron nada, sin números.
    Ordenados por goles. Invitados con "(inv.)".
  - Estado de guardado: "Guardado en este celular. Se sube cuando vuelva la señal." o
    "Guardado en la nube".
  - Botones: "Puntuar compañeros" (si no pasaron 24 h, US-11), "Ver estadísticas", "Volver
    al grupo".
  - Si el partido sigue en curso, la ruta redirige al Juego.
  - Si el partido no está en el celular: "No encontramos este partido en el celular." y
    "Volver al grupo".
- **Juego de un partido terminado**: abrir `/g/:grupoId/partido/:partidoId` lleva al
  Resumen (así el celular que mira pasa solo al Resumen cuando llega el cierre).

### Flujo
"Terminar partido" → "Terminar" → se fija `terminadoEn`, se suelta Wake Lock, se borra
`golappzo:marcador:<id>` y se navega al Resumen.

### Datos
Actualiza `Partido.terminadoEn = ahora` → IndexedDB + `pendientes` (el servidor hace
`DO UPDATE` de `terminado_en`). Resumen lee partido, `PartidoJugador` y eventos.

### Criterios de aceptación
```gherkin
Escenario: fin del partido con un corte de señal
  Dado que el partido terminó 7–5 y el dispositivo no tiene internet
  Cuando toco "Terminar partido" y confirmo
  Entonces el partido queda guardado con fecha, equipos, resultado y goles por jugador
  Y se sube a la nube apenas vuelve la señal, así que cualquiera del grupo lo ve en el historial

Escenario: me arrepiento
  Cuando toco "Terminar partido" y después "Seguir jugando"
  Entonces el partido sigue en curso sin cambios

Escenario: partido sin goles
  Dado que el partido va 0–0
  Cuando lo termino
  Entonces el resumen muestra "0 – 0" y cuenta como partido jugado para todos

Escenario: otro celular ve el cierre
  Dado que otro celular está mirando el partido
  Cuando el marcador lo termina y sincroniza
  Entonces el otro celular pasa al resumen en su próximo refresco
```

### Fuera de alcance
Editar o borrar un partido guardado (R2); descartar un partido empezado por error;
ganados/perdidos por jugador (R2); compartir resumen como imagen (R2).

---

## US-11 (#12) Puntuar a los compañeros (1 a 5 estrellas)

### Entradas
- Hub: aviso "Puntuá a tus compañeros del partido del mar 1/12" con botón "Puntuar",
  visible mientras haya un partido terminado hace menos de 24 h (el más reciente).
- Resumen: botón "Puntuar compañeros" (mismo plazo).

### Pantalla Puntuar `/g/:grupoId/puntuar/:partidoId`
1. **¿Quién sos?** (si no hay `golappzo:soy:<grupoId>`, o si ese jugador no jugó este
   partido): título "¿Quién sos?", texto "Elegí tu nombre. Lo recordamos en este celular.",
   botones con los nombres de los que jugaron ese partido. Al tocar uno se guarda.
2. **Puntuar**: arriba "Sos Juan · Cambiar" ("Cambiar" vuelve al paso 1). Texto "Puntuá a
   tus compañeros de equipo. Es anónimo: solo se ve el promedio." Bloque "Tu equipo · A"
   con los compañeros de Juan en ese partido (nunca los rivales; ver "Solo a tu equipo" en
   `docs/decisiones.md`); cada fila: nombre y 5 estrellas grandes (≥ 44 px). Si no tuvo
   compañeros: "No tuviste compañeros en este partido."
   - Tocar una estrella guarda al instante la puntuación (1 a 5) y muestra "Guardado". Si
     no se pudo guardar en el celular, vuelve al valor anterior y muestra "No se pudo
     guardar. Probá de nuevo."
   - Tocar otra estrella la cambia. No se puede borrar; dejar sin tocar = saltear.
   - Se precargan las puntuaciones que este celular ya dio para este partido como Juan.
   - Botón "Listo" → hub.
3. **Cerrado**: pasadas 24 h desde `terminadoEn`, "La puntuación de este partido ya
   cerró." y botón "Volver al grupo". Si el partido sigue en curso, redirige al Juego.

### Datos
- Tabla nueva `puntuaciones` (migración `0002_puntuaciones.sql`): `partido_id`,
  `de_jugador_id`, `a_jugador_id`, `estrellas` (1–5), `actualizado_en`; PK (`partido_id`,
  `de_jugador_id`, `a_jugador_id`). Tipo `Puntuacion` en `shared/tipos.ts`; `LoteSync` suma
  `puntuaciones`.
- Escribe en IndexedDB + `pendientes`. El servidor hace upsert y gana el `actualizado_en`
  mayor. Rechaza (sin cortar el resto del lote) si: estrellas fuera de 1–5, `de` = `a`,
  alguno no está en `partido_jugadores` de ese partido, el partido no terminó, o
  `actualizado_en` > `terminado_en` + 24 h.
- Anonimato: `GET /api/grupos/:grupoId` no devuelve puntuaciones individuales, solo por
  jugador `{ jugadorId, cantidad, suma }`. Las propias quedan en el IndexedDB de ese celular.

### Criterios de aceptación
```gherkin
Escenario: Juan puntúa desde su celular
  Dado que el partido terminó hace 1 hora y abro el link del grupo en mi celular
  Cuando toco "Puntuar", elijo "Juan" y le pongo 4 estrellas a Pedro
  Entonces la puntuación queda guardada y Pedro no ve que fue Juan

Escenario: se recuerda quién soy
  Dado que ya elegí "Juan" en este celular
  Cuando vuelvo a abrir "Puntuar"
  Entonces veo "Sos Juan · Cambiar" sin elegir de nuevo

Escenario: no me puedo puntuar
  Cuando estoy puntuando como Juan
  Entonces Juan no aparece en la lista

Escenario: cambiar una puntuación
  Dado que le puse 4 estrellas a Pedro
  Cuando toco la tercera estrella
  Entonces queda en 3 y hay una sola puntuación de Juan a Pedro para ese partido

Escenario: saltear
  Cuando toco "Listo" sin puntuar a nadie
  Entonces vuelvo al grupo y no se guarda nada

Escenario: plazo vencido
  Dado que el partido terminó hace 25 horas
  Cuando abro su pantalla de puntuar
  Entonces veo "La puntuación de este partido ya cerró."

Escenario: puntuar sin señal
  Dado que no tengo internet y el partido está en mi celular
  Cuando puntúo a 3 compañeros
  Entonces se suben cuando vuelve la señal
```

### Fuera de alcance
Verificar la identidad de quien puntúa sin cuenta (se confía; con jugador vinculado lo valida
la nube desde US-14); puntuar a rivales (se decidió que nunca, solo a tu equipo); comentarios; MVP del partido; usar las estrellas para armar equipos (R2).

---

## US-08 (#8) Ver quién es el goleador del grupo

### Pantalla Estadísticas `/g/:grupoId/estadisticas`
- **"Último partido"**: tarjeta con fecha, marcador "7 – 5" y "Goles: Juan 3, Pedro 2…"
  (tocar abre el Resumen).
- **"Tabla"**: columnas "Jugador", "PJ", "G", "A", "Prom.", "★". Leyenda debajo: "PJ:
  partidos jugados · G: goles · A: asistencias · Prom.: goles por partido · ★: promedio de
  estrellas".
  - Solo jugadores con al menos 1 partido terminado jugado. Invitados con "(inv.)".
  - Orden: goles desc; empate → asistencias desc → Prom. desc → nombre.
  - Prom. con un decimal ("0,8"); ★ con un decimal o "—" si no tiene puntuaciones.
  - Entra en 360 px de ancho sin scroll horizontal (nombre se corta con "…").
- **"Ganados y perdidos"** (agregado 2026-12-01, pedido de Pablo): zócalo "Más ganador" con
  el % enorme, el nombre y "4 ganados de 6"; debajo, tabla con "Jugador", "V", "E", "D", "%"
  y una barra verde / gris / roja por fila con la proporción de resultados. Leyenda: "V:
  ganados · E: empatados · D: perdidos · %: partidos ganados sobre jugados".
  - Mismos jugadores que la "Tabla". Orden: V desc → % desc → D asc → nombre.
  - % redondeado sin decimales ("67%"). El zócalo no aparece si nadie ganó un partido.
- **"Historial"**: partidos terminados, el más reciente primero: "mar 1/12 · 7 – 5"; tocar
  abre el Resumen.
- Vacío: "Todavía no hay partidos terminados." con botón "Armar partido".

### Datos (funciones puras sobre lo local)
- Solo cuentan partidos con `terminadoEn` no nulo.
- PJ = partidos terminados donde el jugador está en `PartidoJugador`.
- G / A = eventos `gol` / `asistencia` vivos (su gol no fue deshecho) del jugador.
- Prom. = G / PJ.
- V / E / D = resultado de cada partido terminado (marcador con goles vivos) visto desde el
  equipo del jugador en ese partido (`PartidoJugador.equipo`). V + E + D = PJ. % = V / PJ.
- ★ = suma / cantidad de todas las puntuaciones recibidas (agregado del GET, más las del
  propio celular aún no subidas).

### Criterios de aceptación
```gherkin
Escenario: tabla después de 4 fechas
  Dado que el grupo tiene 4 partidos guardados
  Cuando abro "Estadísticas"
  Entonces veo a cada jugador con partidos jugados, goles, asistencias, promedio de goles por partido
  y promedio de estrellas, ordenados por goles

Escenario: goles deshechos no cuentan
  Dado que a Pedro se le anuló un gol con "Deshacer"
  Entonces ese gol no suma en su total

Escenario: partido en curso no cuenta
  Dado que hay un partido en curso
  Entonces sus goles y presencias no aparecen en la tabla ni en el historial

Escenario: jugador sin estrellas
  Dado que nadie puntuó a Juan
  Entonces su columna ★ muestra "—"

Escenario: nombres repetidos no se mezclan
  Dado dos jugadores distintos llamados "Juan" y "Juan G."
  Entonces cada uno tiene su propia fila

Escenario: resumen del último partido e historial
  Dado que hay partidos terminados
  Entonces veo la tarjeta "Último partido" y el "Historial" del más reciente al más viejo

Escenario: ganados, empatados y perdidos
  Dado que el grupo tiene partidos terminados
  Cuando abro "Estadísticas"
  Entonces en "Ganados y perdidos" veo para cada jugador sus partidos ganados, empatados y
  perdidos y su porcentaje de victorias

Escenario: un gol deshecho cambia el resultado
  Dado un partido que terminó 1–1 porque se deshizo el segundo gol de Juan
  Entonces cuenta como empate para los dos equipos
```

### Fuera de alcance
Rachas, ranking por temporada y compartir como imagen (R2);
filtros por fecha.

---

## US-12 (#19) Cuenta de Google opcional y grupos públicos

La cuenta es **opcional** y no da ni quita permisos: el link del grupo sigue siendo la
llave. Sirve para vincularte con tu jugador (uno por grupo) y ver todos tus grupos y tus
estadísticas juntas. No se usa para las estrellas.

### Pantallas

**Inicio `/` (y `/?nuevo`), arriba a la derecha**
- Sin sesión, con señal y con client ID de Google configurado: botón oficial de Google
  Identity Services ("Sign in with Google", tema oscuro, texto "Acceder con Google" que pone
  Google según el idioma). En este documento se lo llama "Entrar con Google".
- Sin señal o sin client ID: no aparece nada; el resto del Inicio igual que en US-01.
- Con sesión: avatar redondo (foto de Google; si no hay o no carga, la inicial del nombre
  sobre el color del tema) y el nombre de pila al lado. Tocarlo abre `/yo`. Se ve también
  sin señal (desde `golappzo:sesion` y `golappzo:yo`).
- Debajo de "Tus grupos" (o del formulario si no hay grupos), link de texto
  "Grupos públicos" → `/explorar`. Se muestra siempre; sin señal, `/explorar` lo avisa.
- Error al entrar (token rechazado, red caída en el medio): "No pudimos entrar. Probá de
  nuevo." debajo del botón, se va solo a los 5 s.

**Hub `/g/:grupoId`**
- Sin sesión: nada nuevo de cuentas (ni tarjeta ni avisos).
- Con sesión y sin vínculo en este grupo: tarjeta debajo de los avisos y antes de los
  botones grandes: "¿Sos uno de este grupo?" y botón "Vincular mi jugador" →
  `/g/:grupoId/vincular`. Se puede cerrar con "Ahora no" (se oculta en este celular para
  este grupo hasta volver a entrar con Google).
- Con sesión y vinculado: línea chica en el mismo lugar: "Vinculado como Juan · Cambiar"
  ("Cambiar" → `/g/:grupoId/vincular`).
- Al pie, sección "Ajustes del grupo" (antes del link "Crear otro grupo"/"Cambiar de grupo"):
  - Interruptor "Grupo público" (apagado por defecto). Texto debajo: apagado → "Solo entra
    quien tiene el link."; prendido → "Aparece en Grupos públicos. Cualquiera ve la tabla,
    pero no el link."
  - Sin señal: interruptor deshabilitado con el estado conocido y el texto "Necesita
    conexión".
  - Al tocarlo se manda a la nube; mientras tanto el interruptor queda deshabilitado. Si
    falla: vuelve al estado anterior y "No se pudo cambiar. Probá de nuevo."
  - Lo puede cambiar cualquiera que tenga el link, con o sin sesión. Sin confirmación.

**Vincular mi jugador `/g/:grupoId/vincular`** (sin sesión redirige al hub)
- Título "¿Cuál sos vos?", texto "Elegí tu jugador. Así ves tus estadísticas desde
  cualquier celular."
- Botones grandes con los habituales en orden alfabético (los invitados no aparecen). Si ya
  hay vínculo, el jugador actual se marca con "(vos)".
- Tocar un jugador: se manda a la nube; al confirmar, se fija `elegirSoy(grupoId, jugadorId)`,
  se actualiza `golappzo:sesion` y `golappzo:yo` y vuelve al hub. Si ya tenía otro jugador en este grupo, se
  reemplaza (un jugador por cuenta por grupo).
- Si el jugador está vinculado a otra cuenta: "Juan ya está vinculado a otra cuenta" y no
  cambia nada (ni el vínculo ni "Soy").
- Si hay vínculo: link de texto al pie "Desvincular" (sin confirmación) → borra el vínculo y
  vuelve al hub. "Soy Juan" local queda como está.
- Sin señal: botones deshabilitados y "Necesita conexión".

**Mi perfil `/yo`** (sin sesión redirige a `/`)
- Arriba: "‹ Volver" (al Inicio), foto grande y nombre.
- "Total": PJ, G, A y ★ (promedio de todas las estrellas recibidas en todos los grupos
  vinculados, ponderado por cantidad; "—" si no hay).
- "Tus grupos vinculados": una fila por grupo: nombre del grupo, "como Juan", PJ, G, A, ★.
  Orden por último uso en este celular, después alfabético. Tocar la fila abre el hub.
  Sin vínculos: "Todavía no vinculaste tu jugador en ningún grupo. Entrá a un grupo y tocá
  Vincular mi jugador."
- Cada fila tiene "Desvincular" (link de texto, sin confirmación; requiere señal).
- Al pie, botón "Salir". Sin señal: deshabilitado con "Necesita conexión".

**Grupos públicos `/explorar`**
- Barra con "‹ Volver" (al Inicio) y título "Grupos públicos".
- Campo de búsqueda "Buscar por nombre" (ignora mayúsculas, acentos y espacios de más;
  filtra mientras se escribe, con pausa de 300 ms).
- Lista: nombre del grupo y "23 partidos". Orden: último partido terminado más reciente
  primero. Hasta 50 resultados.
- Vacío: "Todavía no hay grupos públicos." Búsqueda sin resultados: "No hay grupos públicos
  con ese nombre."
- Sin señal o error: "Necesitás conexión para ver los grupos públicos." y "Reintentar".

**Grupo público `/publico/:idPublico`** (solo lectura)
- Barra con "‹ Volver" (a `/explorar`) y el nombre del grupo.
- Tarjeta "Último partido" (como US-08, sin tocar para abrir el Resumen) y "Tabla" con las
  mismas columnas, orden y leyenda que US-08.
- Texto al pie: "Para sumarte, pedile el link a alguien del grupo."
- Nada de botones de acción (marcar, armar, jugadores, puntuar, compartir) ni el link/id
  secreto del grupo.
- Si el grupo dejó de ser público o el id no existe: "Este grupo no es público." y botón
  "Ver grupos públicos".
- Si este celular ya tiene ese grupo, igual se ve en solo lectura (no se cruza con lo local).

### Flujo
1. Inicio con señal → "Entrar con Google" → elige cuenta → la nube verifica el ID token,
   crea la sesión y devuelve el perfil y los vínculos → se ve avatar y nombre.
2. Los grupos vinculados se suman a `golappzo:grupos` y se descargan (0.3). En el Inicio no
   se redirige tras entrar: se queda mostrando "Tus grupos".
3. Hub → "Vincular mi jugador" → elige "Juan" → vuelve al hub con "Vinculado como Juan ·
   Cambiar"; "Puntuar" ya entra como Juan.
4. Al abrir la app con sesión y señal se refresca perfil y vínculos (y se suman grupos
   nuevos). Si la nube dice que la sesión no vale (401), se borra `golappzo:sesion` y `golappzo:yo` y se ve
   el botón de entrar.
5. Hub → "Grupo público" prendido → el grupo aparece en `/explorar` → `/publico/:idPublico`.
6. `/yo` → "Salir" → la nube borra la sesión y la cookie → se borra `golappzo:sesion` y `golappzo:yo` →
   Inicio sin sesión. Los grupos de "Tus grupos" y sus datos locales quedan.

### Datos
- **Google**: solo `sub`, nombre y foto (URL). Nunca el email. Se actualizan nombre y foto en
  cada entrada.
- **D1** (migraciones nuevas `0003_cuentas.sql` y `0004_puntuaciones_anonimas.sql`, nunca
  editar las aplicadas):
  - `usuarios` (`id` = `sub` PK, `nombre`, `foto`, `creado_en`, `actualizado_en`).
  - `sesiones` (`token_hash` PK, `usuario_id`, `creada_en`, `vence_en`). La cookie lleva el
    token aleatorio, la base solo su hash.
  - `vinculos` (`usuario_id`, `grupo_id`, `jugador_id`, `creado_en`); únicos (`usuario_id`,
    `grupo_id`) y (`jugador_id`). El jugador tiene que ser del grupo y no invitado.
  - `grupos` suma `publico` (0 por defecto), `id_publico` (22 base62, distinto del id
    secreto; se genera la primera vez que se hace público y se conserva) y `nombre_busqueda`.
  - `puntuaciones` se reemplaza por `puntuaciones_anonimas` (`id` PK, `partido_id`,
    `a_jugador_id`, `estrellas`, `actualizado_en`), sin quién puntuó. Las existentes reciben
    un `id` aleatorio y pierden el `de_jugador_id`.
- **Puntuaciones anónimas**: el celular genera un `id` aleatorio por (partido, de, a) y lo
  guarda en IndexedDB junto con su `deJugadorId` (solo local). Al subir manda `id`,
  `partidoId`, `deJugadorId`, `aJugadorId`, `estrellas`, `actualizadoEn`; la nube usa
  `deJugadorId` solo para validar (que jugó ese partido y que no es el mismo que `a`) y lo
  descarta. Upsert por `id` (gana `actualizado_en` mayor); si el `id` ya existe con otro
  partido o `a`, se descarta. Las reglas de US-11 siguen igual.
- **Sesión**: cookie HttpOnly, Secure, SameSite=Lax, 30 días; "Salir" la borra en la nube
  y en el celular.
- **API nueva** (detalle técnico lo define `datos-sync` en `docs/arquitectura.md`):
  entrar (recibe el ID token), salir, perfil con vínculos (`grupoId`, nombre del grupo,
  `jugadorId`), vincular/desvincular jugador en un grupo (409 si el jugador ya está tomado),
  prender/apagar "público" de un grupo, lista de públicos con búsqueda y detalle de un
  público por `idPublico`. `GET /api/grupos/:grupoId` suma `publico`.
- **Detalle público**: la nube calcula tabla y último partido con las mismas funciones puras
  de US-08 (en `shared/`) y devuelve solo nombres y números: nunca el id del grupo ni ids de
  partidos/eventos.
- **Estadísticas de Mi perfil**: las calcula la nube con las funciones de US-08 y vienen en
  el perfil (`GET /api/yo`: PJ, G, A y estrellas por grupo vinculado); el celular suma el
  total. Se guarda la última respuesta en `golappzo:yo`, así sin señal se ve lo último.

### Criterios de aceptación
```gherkin
Escenario: (1) la app sigue andando sin cuenta
  Dado que nunca entré con Google
  Cuando abro el link del grupo
  Entonces puedo cargar jugadores, marcar goles, puntuar y ver estadísticas como siempre

Escenario: (2) entrar con Google
  Dado que estoy en el inicio con señal
  Cuando toco "Entrar con Google" y elijo mi cuenta
  Entonces veo mi nombre y mi foto arriba
  Y la sesión queda abierta en ese celular hasta que toco "Salir"

Escenario: (3) vincular mi cuenta con mi jugador
  Dado que entré con Google y abro el grupo "Los del jueves"
  Cuando toco "Vincular mi jugador" y elijo "Juan"
  Entonces "Juan" queda vinculado a mi cuenta
  Y el celular queda como "Soy Juan" para puntuar

Escenario: (4) un jugador tiene una sola cuenta
  Dado que "Juan" ya está vinculado a la cuenta de otra persona
  Cuando intento vincular "Juan" a mi cuenta
  Entonces veo "Juan ya está vinculado a otra cuenta" y no cambia nada

Escenario: (5) ver todos mis grupos en otro celular
  Dado que vinculé mi jugador en "Los del jueves" y en "Fútbol de la oficina"
  Cuando entro con Google en un celular nuevo
  Entonces los dos grupos aparecen en "Tus grupos"
  Y en "Mi perfil" veo mis partidos, goles, asistencias y estrellas de cada grupo y el total

Escenario: (6) el grupo es privado por defecto
  Dado que creo un grupo nuevo
  Entonces es privado: solo se entra con el link
  Y no aparece en "Grupos públicos"

Escenario: (7) hacer público el grupo
  Dado que estoy en el grupo con señal
  Cuando activo "Grupo público"
  Entonces el grupo aparece en "Grupos públicos" con su tabla de goleadores
  Y quien lo ve desde ahí solo puede mirar: no ve el link ni puede marcar goles

Escenario: (8) las estrellas siguen siendo anónimas
  Dado que entré con Google y vinculé mi jugador
  Cuando puntúo a mis compañeros
  Entonces la nube guarda las estrellas sin guardar quién las dio
```

Casos borde:
9. Sin señal o sin client ID configurado, el Inicio no muestra el botón de Google y todo lo
   demás anda igual.
10. Sin sesión, el hub no muestra nada de cuentas ("Vincular mi jugador", "Vinculado como").
11. Con sesión y vinculado, el hub muestra "Vinculado como Juan · Cambiar" y no la tarjeta.
12. Los invitados no aparecen en "¿Cuál sos vos?".
13. Elegir otro jugador en el mismo grupo reemplaza el vínculo anterior (nunca dos jugadores
    de una cuenta en un grupo).
14. "Desvincular" (en Vincular o en Mi perfil) libera al jugador: otra cuenta lo puede
    vincular.
15. Sin señal, vincular, desvincular, "Grupo público" y "Salir" se ven deshabilitados con
    "Necesita conexión".
16. Apagar "Grupo público" lo saca de `/explorar` y `/publico/:idPublico` muestra "Este
    grupo no es público."
17. Ninguna respuesta de la API pública contiene el id secreto del grupo; `idPublico` ≠
    `grupoId`.
18. Buscar "futbol" encuentra "Fútbol de los martes".
19. La base no tiene columna con quién puntuó; cambiar una estrella sigue dejando una sola
    puntuación (mismo `id`) y una puntuación a uno mismo o de alguien que no jugó se descarta.
20. Después de la migración, las puntuaciones viejas siguen sumando en los promedios ★.
21. "Salir" borra la cookie y `golappzo:sesion` y `golappzo:yo`, pero deja los grupos y datos locales.
22. Con la sesión vencida (401), la app vuelve a mostrar "Entrar con Google" sin errores.
23. La base no guarda el email de Google.

### Fuera de alcance
Que la cuenta dé permisos (moderar, echar gente, grupos con contraseña); borrar la cuenta
desde la app; email o notificaciones; otros proveedores (Apple, etc.); unirse a un grupo
público sin el link; vincular invitados; elegir qué datos se ven en público; reportar
grupos públicos; impedir volver a puntuar si se borran los datos del celular (riesgo
aceptado).

---

## US-13 (#21) Pantalla de inicio y lista de todos los grupos

Reemplaza el Inicio de US-01 (ya no redirige al hub ni muestra el formulario de una) y las
pantallas `/explorar` y `/publico/:idPublico` de US-12. Cambia lo que significa público y
privado: **privado** (por defecto) aparece en la lista con candado y se entra con el código
o con el link; **público** se entra directo desde la lista, con acceso completo. La vista
de solo lectura se quita. El link del grupo sigue funcionando igual.

### Pantallas

**Inicio `/`** (estilo "Transmisión": apertura de una transmisión de fútbol de noche)
- Fondo con el foco de estadio del tema (`body`), sin tarjetas blancas ni listas planas.
- Arriba: a la izquierda el indicador de conexión (0.4); a la derecha "Entrar con Google" o
  avatar y nombre (US-12, sin cambios).
- Cabecera: logo "Placa" (`Logo`) grande, a lo ancho con margen (alto mínimo 1/6 de la
  pantalla). Al abrir entra con un barrido en diagonal de izquierda a derecha (≤ 400 ms,
  sin bloquear toques); con "reducir movimiento" aparece quieto. Debajo, bajada en
  `titular` color `--color-niebla`: "Fútbol 5 y 7 · Cada uno toca su nombre cuando hace un
  gol".
- Sección "Mis grupos": título con `tituloSeccion` y una franja verde corta (`franja-a`) a
  la izquierda, como cartel de TV. Una fila por grupo de `golappzo:grupos`, por último uso
  (más reciente arriba). Cada fila es un botón `.tercio` (`data-equipo='ninguno'`, ≥ 64 px):
  nombre del grupo en `titular` grande y, debajo, en `--color-niebla`, "Último uso mar 1/12"
  (fecha corta de 0.7). Tocar abre el hub `/g/:grupoId`.
  - Si un grupo tiene un partido en curso en IndexedDB, su fila va primera y destacada:
    `.tercio` con `data-equipo='A'`, punto rojo latiendo (`animar-latido`, `--color-vivo`)
    con "EN VIVO" y el marcador "2 – 1" en números grandes (bloques verde/ámbar de los
    equipos). Tocarla abre el Juego (marcar o solo mirar, 0.6).
  - Vacío: "Todavía no tenés grupos en este celular. Buscá el tuyo o creá uno."
- Acciones al pie (zona fija abajo, al alcance del pulgar, siempre visibles aunque la lista
  sea larga): botón principal "Buscar grupos" (`botonPrincipal`, `boton-tv`, con lupa a la
  izquierda) → `/grupos`; botón secundario "Crear grupo" (`botonSecundario`) → `/crear`.
- Todo se ve sin señal (sale de `localStorage` e IndexedDB).

**Crear grupo `/crear`**
- `BarraVolver` "‹ Volver" (al Inicio) y título "Crear grupo".
- El formulario de US-01 (`FormularioGrupo`): campo "Nombre del grupo" (placeholder "Ej:
  Fútbol de los martes") y botón "Crear grupo" (deshabilitado vacío). Funciona sin señal.
  Al crear → `/g/:grupoId/jugadores` (igual que US-01).

**Buscar grupos `/grupos`** (reemplaza `/explorar`)
- `BarraVolver` "‹ Volver" (al Inicio) y título "Buscar grupos".
- Campo "Buscar por nombre" con lupa (ignora mayúsculas, acentos y espacios de más; filtra
  al escribir con pausa de 300 ms). Hasta 50 resultados; orden: último partido más reciente,
  después creado más reciente.
- Lista estilo tabla de posiciones de TV: fila de cabecera chica en `--color-niebla`
  ("Grupo", "Jug.", "PJ", "Último"); filas con `corte`, fondo `--color-panel` alternado
  con uno apenas más claro, ≥ 64 px. Columnas: candado (ícono SVG en `--color-niebla`,
  `aria-label="Privado"`) solo en los privados, nombre en `titular`, jugadores, partidos y
  fecha corta del último partido ("—" si nunca jugaron). Un grupo que ya está en "Mis
  grupos" muestra un tilde verde y "Tuyo" en vez de la fecha.
- Tocar un grupo público, o uno que ya está en "Mis grupos": entra directo al hub.
- Tocar un privado que no es de este celular: abre la hoja "Código del grupo".
- Vacío: "Todavía no hay grupos." Búsqueda sin resultados: "No hay grupos con ese nombre."
- Sin señal o error: "Necesitás conexión para buscar grupos." y botón "Reintentar".
- Mientras entra (descarga del grupo): la fila tocada muestra "Entrando…" y la lista no
  responde.

**Hoja "Código del grupo"** (panel que sube desde abajo sobre la lista oscurecida)
- Título "Código del grupo", debajo el nombre del grupo con el candado.
- Texto: "Pedíselo a alguien del grupo. Lo ve en Ajustes del grupo."
- Un campo grande (números del estilo marcador, `titular` ≥ 3rem, letras espaciadas,
  `autocapitalize="characters"`, sin autocompletar): pasa a mayúsculas y saca espacios
  mientras se escribe; hasta 6 caracteres. Toma el foco al abrirse.
- Botón "Entrar" (`botonPrincipal`), habilitado con 6 caracteres. Link "Cancelar" (cierra la
  hoja; tocar fuera o "atrás" también).
- Errores debajo del campo, en `--color-vivo`: "Código incorrecto" (el campo se vacía y
  conserva el foco); "Demasiados intentos. Probá de nuevo en N min" (N redondeado para
  arriba, se actualiza solo; campo y "Entrar" deshabilitados hasta que pase); sin señal:
  "Necesita conexión".
- Código correcto: entra al hub del grupo.

**Hub `/g/:grupoId`, "Ajustes del grupo"** (cambios sobre US-12)
- Bloque "Código del grupo": el código grande en `titular` con letras espaciadas
  (ej. "K7P2QX"), botón "Compartir código" y link "Cambiar código".
  - "Compartir código": Web Share con "Código de <grupo> en GolAPPzo: K7P2QX"; sin Web
    Share copia ese texto y muestra "Código copiado".
  - "Cambiar código": sin confirmación; pide uno nuevo a la nube y lo muestra. El viejo deja
    de servir. Si falla: "No se pudo cambiar. Probá de nuevo."
  - Sin señal: se ve el último código conocido ("—" si nunca se descargó); "Cambiar código"
    deshabilitado con "Necesita conexión". "Compartir código" anda si hay código conocido.
- Interruptor "Grupo público" (mismas reglas de US-12), textos nuevos: apagado → "Privado:
  aparece en la lista con candado. Se entra con el código o con el link."; prendido →
  "Público: cualquiera lo encuentra en Buscar grupos y entra."
- Link del pie: "Crear otro grupo" → `/crear`; "Cambiar de grupo" → `/`.

### Flujo
1. Abrir la app sin partido que marque este celular → Inicio. Con partido → Juego (0.5).
2. Inicio → "Buscar grupos" → busca "jueves" → toca "Los del jueves" (privado) → escribe el
   código → "Entrar" → la nube devuelve el `grupoId` → se descarga el grupo (0.3), se
   registra en `golappzo:grupos` → hub. Desde ahí es igual que haber abierto el link.
3. Público: tocar → misma descarga y registro, sin código → hub.
4. Hub → "Ajustes del grupo" → "Compartir código" → lo manda por WhatsApp.
5. Inicio → "Crear grupo" → `/crear` → US-01.

### Datos
- **D1** (`migrations/0005_codigo_grupo.sql`): `grupos.codigo` (6 caracteres de
  `23456789ABCDEFGHJKMNPQRSTUVWXYZ`, lo genera el Worker al crear el grupo por sync o, si
  falta, al primer GET); `id_publico` para todos los grupos; tabla `intentos_codigo`
  (5 fallos en 15 min por IP y grupo → bloqueo; un acierto la borra). Detalle en
  `docs/arquitectura.md` y `docs/arquitectura.md`.
- **API**: `GET /api/grupos/:grupoId` suma `codigo` e `idPublico`;
  `POST /api/grupos/:grupoId/codigo` → `{ codigo }`; `GET /api/grupos-lista?q=` →
  `{ idPublico, nombre, publico, jugadores, partidos, ultimoPartidoEn }` (nunca id secreto
  ni código); `POST /api/grupos-lista/:idPublico/entrar` `{ codigo? }` → 200 `{ grupoId }`,
  403 `codigo_incorrecto`, 429 `demasiados_intentos` + `reintentarEn`, 404. Se quitan
  `/api/publicos/:idPublico` y su pantalla.
- **Local**: Mis grupos lee `golappzo:grupos`; "EN VIVO" y su marcador salen de IndexedDB.
  El código y el `idPublico` vienen con la info del grupo (`useInfoGrupo`), así "Tuyo" se
  calcula comparando `idPublico` con los grupos de este celular.
- Entrar, buscar y cambiar código necesitan señal; no se encolan.

### Criterios de aceptación
```gherkin
Escenario: (1) la app abre en la pantalla de inicio
  Dado que abro la app
  Y no hay un partido en curso que marque este celular
  Entonces veo la pantalla de inicio con el logo, "Mis grupos", "Buscar grupos" y "Crear grupo"
  Y no me lleva directo a un formulario ni a un grupo

Escenario: (2) retomar el partido sigue igual
  Dado que este celular está marcando un partido en curso
  Cuando abro la app
  Entonces entro directo al partido

Escenario: (3) ver todos los grupos
  Dado que estoy en "Buscar grupos" con señal
  Entonces veo todos los grupos, públicos y privados, con su nombre y un candado en los privados
  Y puedo buscar por nombre

Escenario: (4) entrar a un grupo público
  Cuando toco un grupo público
  Entonces entro al grupo y queda en "Mis grupos"

Escenario: (5) entrar a un grupo privado con el código
  Dado que el grupo "Los del jueves" es privado
  Cuando lo toco
  Entonces me pide el código del grupo
  Y si pongo el código correcto entro y queda en "Mis grupos"

Escenario: (6) código incorrecto
  Cuando pongo un código incorrecto
  Entonces veo "Código incorrecto" y no entro
  Y después de varios intentos fallidos tengo que esperar antes de volver a probar

Escenario: (7) ver y compartir el código
  Dado que estoy en un grupo
  Cuando abro "Ajustes del grupo"
  Entonces veo el código del grupo, lo puedo compartir y lo puedo cambiar
```

Casos borde:
8. Con un solo grupo en el celular y sin partido, `/` muestra el Inicio (no el hub).
9. Desde el Juego, "atrás" hasta el Inicio no vuelve a redirigir al Juego; la fila del grupo
   se ve "EN VIVO" y lleva al Juego.
10. "Mis grupos" vacío muestra "Todavía no tenés grupos en este celular. Buscá el tuyo o
    creá uno." y los dos botones.
11. El código se acepta en minúsculas y con espacios ("k7p 2qx" entra).
12. El sexto intento fallido en 15 min (misma IP y grupo) responde "Demasiados intentos.
    Probá de nuevo en N min" y no entra aunque el código sea correcto; un acierto antes de
    eso reinicia la cuenta.
13. Después de "Cambiar código", el código viejo da "Código incorrecto" y el nuevo entra.
14. Un privado que ya está en "Mis grupos" entra directo desde la lista, sin código.
15. Ninguna respuesta de `/api/grupos-lista` contiene el id secreto ni el código.
16. Buscar "futbol" encuentra "Fútbol de los martes".
17. Sin señal: "Buscar grupos" muestra "Necesitás conexión para buscar grupos." con
    "Reintentar"; Inicio, Mis grupos y Crear grupo andan igual.
18. `/explorar`, `/publico/<id>` y `/?nuevo` no rompen: redirigen a `/grupos`, `/grupos` y
    `/`.
19. El link `/g/:grupoId` sigue entrando sin código, sea público o privado.
20. Un grupo creado sin señal aparece en "Mis grupos" enseguida y en la lista de todos
    después de sincronizar.
21. Los grupos que ya eran públicos siguen públicos (ahora se entran directo); los privados
    pasan a aparecer en la lista con candado.

### Fuera de alcance
Ocultar un grupo de la lista; echar a alguien o revocar el acceso de quien ya entró (cambiar
el código solo frena a los nuevos); unirse por QR; elegir el código a mano; paginar más de
50 resultados; ver estadísticas de un grupo sin entrar; moderar o reportar grupos.

---

## US-14 (#25) Tu jugador es uno solo para todos los grupos

Reemplaza el vínculo elegido grupo por grupo de US-12. Elegís tu **nombre de jugador** una
vez (queda en tu cuenta) y la app te vincula sola en cada grupo donde haya un jugador con
ese nombre. Sin sesión, nada cambia. Las estrellas siguen anónimas. Detalle técnico:
`docs/arquitectura.md`.

### Pantallas

**¿Cómo te dicen en la cancha? `/yo/nombre`** (sin sesión redirige a `/`)
- Se abre sola después de entrar con Google si la cuenta no tiene nombre de jugador. Si ya
  lo tiene, no aparece nunca más (en ningún celular).
- Título "¿Cómo te dicen en la cancha?", texto "Así te encontramos en todos tus grupos."
- Campo con el nombre de pila de Google precargado (hasta 24 caracteres, se recortan
  espacios). Botón "Listo" (`botonPrincipal`), deshabilitado si el campo queda vacío.
- "Listo" guarda en la nube y vuelve a donde estaba (Inicio por defecto). Sin señal o si
  falla: "No se pudo guardar. Probá de nuevo." y queda en la pantalla.
- Si se sale sin tocar "Listo", se vuelve a preguntar en la próxima entrada.
- Desde Mi perfil ("Cambiar") abre la misma pantalla con el nombre actual y "‹ Volver".

**Hub `/g/:grupoId`** (con sesión; reemplaza la tarjeta y la línea de US-12)
- Al abrir el grupo con señal, la app pregunta a la nube quién sos en este grupo:
  - **Vinculado** (ya estaba o la app te vinculó sola): línea chica "Jugás como Valentino ·
    No soy yo". "No soy yo" → `/g/:grupoId/vincular`.
  - **Varios candidatos** con tu nombre: tarjeta "¿Cuál sos vos?" con un botón por
    candidato y link "Soy otro de la lista" → `/g/:grupoId/vincular`.
  - **No estás**: tarjeta "No estás en este grupo" con botón "Sumarme como Valentino", link
    "Soy otro de la lista" → `/g/:grupoId/vincular` y "Ahora no" (oculta la tarjeta en este
    celular para este grupo hasta volver a entrar con Google). No te agrega solo.
- "Sumarme como Valentino": crea un jugador habitual con tu nombre de jugador, te vincula y
  la tarjeta pasa a "Jugás como Valentino · No soy yo". Si ya hay un jugador con ese nombre
  (vinculado a otra cuenta): "Ya hay un Valentino en este grupo." y link "Cambiar mi nombre de
  jugador" → `/yo/nombre`.
- Al quedar vinculado se fija `elegirSoy(grupoId, jugadorId)`.
- Sin señal: se muestra el último estado conocido (vínculo de `golappzo:yo`); las tarjetas
  de "No estás" y "¿Cuál sos vos?" no aparecen y "Sumarme" no se encola.

**Elegir mi jugador `/g/:grupoId/vincular`** (lo de US-12, con estos cambios)
- Título "¿Cuál sos vos?". No muestra jugadores vinculados a otras cuentas (si igual pasa
  por carrera: "Juan ya está vinculado a otra cuenta").
- Suma arriba el botón "Sumarme como Valentino" (si no hay en el grupo un jugador con ese
  nombre).
- Elegir otro reemplaza el vínculo. "Desvincular" sigue al pie; después de desvincular, la
  app no te vuelve a vincular sola en ese grupo desde ese celular: el hub muestra la
  tarjeta "No estás en este grupo".

**Puntuar `/g/:grupoId/puntuar/:partidoId`**
- "¿Quién sos?" no muestra jugadores vinculados a una cuenta, salvo el tuyo si tenés sesión.
- Con sesión y vínculo en el grupo (y si jugaste ese partido): entra directo como tu jugador
  y la línea es "Sos Valentino", sin "Cambiar".
- Si el "Soy" guardado en el celular es un jugador vinculado a otra cuenta, se ignora y se
  pregunta "¿Quién sos?".

**Mi perfil `/yo`**
- Arriba, después de foto y nombre: "Tus números en todos los grupos" con PJ, G, A, ★ (y
  V · E · D, "% ganados" como hoy), en números grandes.
- Debajo: "Nombre de jugador: Valentino · Cambiar" → `/yo/nombre`.
- Después, el detalle por grupo como en US-12 ("como Valentino", PJ, G, A, ★).
- Sin grupos vinculados: "Todavía no estás en ningún grupo. Entrá a tu grupo y la app te
  encuentra sola."

**Inicio con sesión y sin grupos**: el texto de US-13 pasa a "Hola, Valentino. Buscá tu grupo
y la app te encuentra sola." con el mismo botón "Buscar mi grupo".

### Flujo
1. Entrar con Google por primera vez → `/yo/nombre` con "Valentino" precargado → "Listo".
2. Para cada grupo de este celular, la app pregunta a la nube quién sos; donde hay un
   "Valentino" libre queda vinculado solo. Los grupos vinculados se suman a "Mis grupos".
3. Entrar a un grupo nuevo → si hay "Valentino" libre: "Jugás como Valentino"; si no:
   "Sumarme como Valentino".
4. "No soy yo" → Elegir mi jugador → otro jugador o "Sumarme como Valentino".
5. Mi perfil muestra el total de todos los grupos arriba.

### Datos
- D1: `usuarios.nombre_jugador` (migración `0007_jugador_global.sql`). `vinculos` sigue igual
  (una fila por grupo), ahora lo crea la app sola.
- Coincidencia: nombre normalizado igual (minúsculas, sin acentos ni espacios de más), solo
  habituales sin vínculo. Nada de parecidos: "Valen" no coincide con "Valentino".
- API (ver plan): `POST /api/grupos/:grupoId/yo` (vinculado / auto / elegir / nuevo),
  `POST /api/grupos/:grupoId/yo/sumarme`, `PUT`/`DELETE /api/grupos/:grupoId/vinculo`,
  guardar el nombre de jugador. `GET /api/yo` suma `nombreJugador`.
- `/sync`: puntuación con `deJugadorId` vinculado a una cuenta solo vale con la cookie de
  esa cuenta; si no, se descarta en silencio. El `de` se sigue sin guardar.
- Cambiar el nombre de jugador no renombra jugadores ni toca vínculos existentes: solo vale
  para las próximas coincidencias.

### Criterios de aceptación
```gherkin
Escenario: (1) elijo mi nombre de jugador una sola vez
  Dado que entro con Google por primera vez
  Entonces la app me pregunta "¿Cómo te dicen en la cancha?" con mi nombre precargado
  Y no me lo vuelve a preguntar

Escenario: (2) entro a un grupo donde ya estoy cargado
  Dado que mi nombre de jugador es "Valentino"
  Y el grupo "Futbol" tiene un jugador "Valentino" sin cuenta
  Cuando entro al grupo
  Entonces quedo como "Valentino" sin elegir nada
  Y veo "Jugás como Valentino"

Escenario: (3) no soy ese
  Dado que la app me vinculó con un jugador que no soy yo
  Cuando toco "No soy yo"
  Entonces puedo elegir otro jugador o sumarme como nuevo

Escenario: (4) entro a un grupo donde no estoy
  Dado que el grupo no tiene ningún jugador con mi nombre
  Cuando entro al grupo
  Entonces veo "Sumarme como Valentino"
  Y no me agrega solo

Escenario: (5) nadie se hace pasar por mí
  Dado que "Valentino" está vinculado a mi cuenta
  Cuando otro celular quiere elegir "Soy Valentino" para puntuar
  Entonces Valentino no aparece en la lista
  Y la nube descarta puntuaciones a nombre de Valentino que no vengan de mi cuenta

Escenario: (6) estadísticas globales
  Cuando abro "Mi perfil"
  Entonces veo mis partidos, goles, asistencias y estrellas sumando todos mis grupos
```

Casos borde:
7. La coincidencia ignora mayúsculas, acentos y espacios: "valentino " vincula con
   "Valentino"; "Valen" no.
8. Los invitados y los jugadores ya vinculados a otra cuenta nunca se vinculan solos.
9. Si hay varios candidatos, no se vincula solo: aparece "¿Cuál sos vos?" con ellos.
10. "Sumarme como Valentino" crea un habitual (no invitado) y queda vinculado; aparece en
    Jugadores y en el armado. Con el nombre ya tomado: "Ya hay un Valentino en este grupo."
11. Abrir un grupo (público o con código) sin tocar "Sumarme" no crea jugadores.
12. Con sesión y vínculo, Puntuar entra como tu jugador sin "Cambiar"; sin sesión, los
    jugadores vinculados no aparecen en "¿Quién sos?".
13. Una puntuación de un jugador vinculado subida sin la cookie de su cuenta (o con la de
    otra) se descarta; la de un jugador sin cuenta se acepta como siempre.
14. Después de "Desvincular", ese grupo no se vuelve a vincular solo en ese celular.
15. Cambiar el nombre de jugador no cambia vínculos ya hechos.
16. Sin sesión, el hub, Puntuar y Jugadores se ven y andan igual que antes de US-14.
17. Sin señal, el hub muestra el último vínculo conocido y no aparecen "Sumarme" ni "¿Cuál
    sos vos?".
18. La nube sigue sin guardar quién dio cada estrella.

### Fuera de alcance
Unir dos jugadores duplicados del mismo grupo (R2); coincidencias por parecido o apodos
alternativos; renombrar jugadores al cambiar el nombre de jugador; vincular invitados; que
la cuenta dé permisos sobre el grupo.

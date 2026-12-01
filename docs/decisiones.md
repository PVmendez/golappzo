# Decisiones tomadas durante el desarrollo

Decisiones de producto y técnicas que no estaban en `docs/producto.md` ni en los issues,
tomadas por el equipo de agentes para no frenar el desarrollo. Pablo las revisa al final.

## Ya decididas por Pablo
- Nube en Cloudflare (Worker + D1), no Firebase.
- Deshacer sin confirmación (US-05).
- Puntuación con estrellas (US-11): cada uno desde su celular, después del partido.
- [US-03] Armado en dos pasos en la misma ruta (pedido de Pablo, 2026-11-30): "Armar partido" (formato, arquero, invitados, presentes; "Armar equipos" pide al menos 2) y después "Equipos" (A/B solo de presentes, "‹ Volver" conserva todo, "Iniciar partido" reemplaza a "Empezar partido"). Reemplaza la decisión de un solo paso.

## Tomadas durante el desarrollo
- [Global] Rutas SPA: `/`, `/g/:grupoId` (link del grupo y hub), `/jugadores`, `/armar`, `/partido/:id`, `/partido/:id/resumen`, `/estadisticas`, `/puntuar/:partidoId`. Un link corto y una pantalla por tarea.
- [Global] La app recuerda en el celular los grupos abiertos; con uno solo, al abrirla entra directo a su hub. Menos toques para el organizador.
- [Global] Un solo partido en curso por grupo: mientras haya uno, "Armar partido" se reemplaza por "Volver al partido"/"Ver partido". Evita partidos duplicados.
- [Global] Si el celular que marca tiene un partido en curso, al abrir la app va directo al Juego. Retomar sin buscar nada.
- [Global] Otros celulares ven el partido en modo "solo mirar" (refresco cada 15 s). Tienen "Tomar el marcador" con confirmación por si el celular que marca se queda sin batería. Es traspaso, no marcado simultáneo; los eventos con id propio no se pisan.
- [Global] Indicador de sincronización solo cuando hay pendientes ("Sin señal · N sin subir"). Tranquiliza sin ensuciar la pantalla.
- [Global] Pantalla en vertical fija. El celular va en trípode y el diseño de dos columnas lo asume.
- [US-01] No se permiten dos jugadores con el mismo nombre en un grupo (sin distinguir mayúsculas, acentos ni espacios); se pide otro apodo. Dos botones iguales en el Juego llevan a goles mal cargados.
- [US-01] El grupo y los jugadores no se renombran ni se borran en el MVP. Está en R2 (editar/fusionar) y el modelo solo agrega datos.
- [US-01] "Compartir link" usa el menú de compartir del celular y, si no hay, copia el link. Es lo más rápido para pasarlo a WhatsApp.
- [US-01] El hub tiene al pie un link chico "Crear otro grupo" (con un solo grupo) o "Cambiar de grupo" (con varios) que lleva a `/?nuevo`: ahí no se redirige y se ven "Tus grupos" y el formulario. Con un grupo, `/` entra directo al hub y si no no habría forma de crear un segundo grupo ni de cambiar de grupo.
- [US-01] El contador "N jugadores" cuenta solo los habituales; los invitados se listan aparte en "Invitados" y no suman. Es el plantel fijo del grupo; los invitados van y vienen.
- [US-03] Presente y equipo en la misma lista: casilla de presente y botones A/B; para empezar todos los presentes deben tener equipo y cada equipo al menos uno. Un solo paso de armado.
- [US-03] Formato e intervalo de arquero arrancan con los del último partido del grupo (o Fútbol 5 y 6 min). El armado tarda menos.
- [US-03] Intervalo de arquero configurable de 1 a 30 min; la duración queda fija en 60 min. Es lo que pidió Pablo y evita una opción más.
- [US-03] El formato es informativo: no se avisa si la cantidad de presentes no coincide con 10/14, solo si los equipos son desparejos (como dice el Gherkin).
- [US-02] El invitado nuevo aparece primero en la lista, presente y sin equipo; los invitados de partidos anteriores aparecen al final como "Invitados anteriores".
- [US-03] El Juego sincroniza cada 10 s (el resto de la app cada 30 s), además de en cada escritura. Si un envío falla con señal débil (el evento `online` no salta), el gol se reintenta antes y los que miran desde otro celular lo ven antes. Se implementa con US-04, cuando el Juego empieza a escribir.
- [US-03] Entrar directo al Juego al abrir la app (spec 0.5) va con US-06, que tiene ese escenario ("cronómetro tras cerrar la app"). En US-03 se vuelve al partido con "Volver al partido" del hub.
- [US-04] Equipo A verde y Equipo B ámbar (los colores ya definidos en el tema), botones en orden alfabético con el contador de goles del partido.
- [US-04] Si un equipo tiene más de 4 jugadores, sus botones se reparten en dos subcolumnas. Así en F7 se respeta el mínimo de 1/7 del alto sin scroll y el marcador no queda chico (con 5 en una columna, en 640 px quedaba de unos 60 px).
- [US-04] Confirmación de gol: destello del botón, "+1" grande sobre el número del equipo en el marcador y vibración de 100 ms; sin sonido. Se ve de lejos y no molesta.
- [US-05] El botón dice "Deshacer gol de <nombre>" y muestra "Gol de <nombre> anulado". Compensa la falta de confirmación mostrando qué se anula.
- [US-05] Se puede deshacer varias veces seguidas, del último gol hacia atrás; no hay rehacer.
- [US-06] El cronómetro es cuenta regresiva ("Faltan MM:SS"), no se pausa, y al llegar a 0 muestra "¡Tiempo!" con alerta pero no cierra el partido. En la cancha importa cuánto falta; cerrar es decisión del grupo.
- [US-06] Si no hay Wake Lock, aviso único: "Tu celular puede apagar la pantalla. Subí el tiempo de bloqueo."
- [US-09] El panel de asistencia reemplaza los botones de jugadores (el marcador y "Deshacer" siguen visibles) y no aparece si el goleador es el único de su equipo.
- [US-10] Si un cambio de arquero cae en el minuto 60 solo suena "¡Tiempo!". Si tocó un cambio con la app cerrada, se muestra al volver solo si fue hace menos de 60 s. El cartel dura 10 s y no tapa los botones.
- [US-07] Resumen del partido en pantalla propia con estado "Guardado en este celular…"/"Guardado en la nube". Un partido terminado no se edita ni se descarta en el MVP (R2).
- [US-11] "Soy X" solo ofrece a los que jugaron ese partido; se puede cambiar con "Cambiar". No se verifica la identidad (sin cuentas, se confía en el grupo).
- [US-11] Cada estrella se guarda al tocarla (sin botón "Enviar"); se puede cambiar pero no borrar. Puntúa a los dos equipos.
- [US-11] El plazo de 24 h se cuenta desde `terminadoEn` y el servidor rechaza puntuaciones con `actualizado_en` posterior; gana la más reciente.
- [US-11] Anonimato: la API no devuelve quién puntuó a quién, solo cantidad y suma por jugador.
- [US-11] El aviso "Puntuá a tus compañeros" aparece en el hub mientras el último partido terminó hace menos de 24 h.
- [US-08] Tabla con PJ, G, A, Prom., ★; solo jugadores con al menos un partido terminado; desempate por asistencias, luego promedio, luego nombre. Solo cuentan partidos terminados.
- [US-08] Promedio de estrellas = promedio de todas las puntuaciones recibidas en todos los partidos; "—" si no tiene.
- [Técnica] Si la nube rechaza un cambio (4xx), se aparta a la tabla local `rechazados` y el resto sigue subiendo. En el MVP no se muestra en pantalla. Motivo: que un dato inválido no frene la sincronización del grupo.
- [Técnica] El Worker detecta ids repetidos entre grupos dentro de la misma transacción y responde 409. Hay que verificar ese comportamiento contra el D1 real de Cloudflare cuando exista la base.
- [US-04] Si el celular no puede guardar en localStorage que es el que marca, lo recuerda en memoria mientras la app está abierta. Motivo: que el que tocó "Iniciar partido" pueda marcar igual.
- [US-09] Un gol tiene a lo sumo una asistencia; si llegan dos, cuenta la primera. Motivo: coherencia de estadísticas.
- [Técnica] El Juego acelera la sincronización a cada 10 s registrando un "intervalo preferido" para el grupo, en vez de detectar la ruta. Motivo: no atar la capa de datos al router.
- [Técnica] El orden de los eventos usa el reloj del celular que marca. Si después de "Tomar el marcador" marcan dos celulares con relojes desfasados, "Deshacer" podría anular el gol del otro. Aceptado en el MVP porque marca un solo celular.
- [US-04] El mismo jugador no puede sumar dos goles en menos de 400 ms. Motivo: evitar goles dobles por un doble toque al festejar.
- [US-11] Si la nube recibe una puntuación inválida (fuera de plazo, a uno mismo, de alguien que no jugó), la descarta y sigue con el resto del lote. Motivo: que una puntuación vieja no frene la subida de goles.
- [US-06] "Equipo A" / "Equipo B" van chicos en las esquinas de abajo del marcador, no en una fila debajo. Motivo: no robarle alto a los números.
- [US-06] Si un equipo llega a dos dígitos, los números del marcador se achican lo justo para entrar a lo ancho (≈15–17% del alto con "10 – 10", en vez de 20%). Motivo: que nunca se corten; siguen siendo los más grandes de la pantalla.
- [US-06] El aviso de Wake Lock aparece una vez por entrada al Juego y se va solo a los 15 s o al tocarlo. Motivo: avisar sin tapar el marcador todo el partido.
- [US-06] "¡Tiempo!" suena igual que el arquero pero vibra más largo (`[600, 200, 600, 200, 600]`); si la app se abre más de 60 s después del final, muestra "¡Tiempo!" sin sonar. Motivo: distinguirlas en el bolsillo y no sonar tarde, igual que el arquero.
- [US-10] Después del último cambio de arquero antes del final, el contador "Arquero" desaparece. Motivo: no mostrar una cuenta que no termina en nada.
- [US-10] El cartel "Cambio de arquero" tapa el marcador (no los botones ni "Deshacer") hasta 10 s o hasta tocarlo. Motivo: verse de lejos sin frenar el registro de goles.
- [US-06] Retomar el partido al abrir (spec 0.5) solo pasa en la primera pantalla de la app; navegando adentro se ve el hub con "Volver al partido" y "atrás" desde el Juego no redirige. Motivo: no atrapar al usuario en el Juego.
- [US-10] En modo solo mirar se ve el cartel "Cambio de arquero" pero no suena ni vibra. Motivo: el que mira también se entera, sin duplicar el sonido.
- [US-07] "Terminar partido" solo aparece en el celular que marca, chico arriba a la izquierda del marcador; el que mira no puede cerrar. Motivo: un solo celular manda sobre el partido y el botón no le quita lugar a los de gol.
- [US-07] Abrir el Juego de un partido terminado lleva a su Resumen. Motivo: un partido terminado no se edita y así el celular que mira pasa solo al Resumen.
- [US-07] La fecha del Resumen y del aviso para puntuar es la de inicio del partido. Motivo: es el día y la hora en que se jugó.
- [US-11] El aviso del hub mira el último partido por hora de cierre y aparece aunque este celular no haya jugado ese partido. Motivo: cualquiera que abra el link puede ser uno de los que jugó.
- [US-08] El "Historial" y la tarjeta "Último partido" ordenan por hora de cierre, pero muestran la fecha de inicio. Motivo: igual que el Resumen y el aviso de puntuar (US-07/US-11).
- [US-08] En la tarjeta "Último partido" los goleadores van de más a menos goles y sin cortar la lista; si nadie hizo goles, solo se ve fecha y "0 – 0". Motivo: en F5/F7 la lista entra y no hace falta "…".

- [US-08, técnica] La subida de la cola (`POST /sync`) se corta a los 20 s y se trata como "sin red" (se reintenta en el próximo ciclo). Así un POST colgado con señal débil no deja trabada la bajada de datos que lo espera. Sugerencia del reviewer.

- [Revisión final, técnica] Un 408 o 429 al subir la cola se trata como error pasajero y se reintenta, en vez de mandar los goles a `rechazados`.
- [Revisión final, técnica] El CI aplica las migraciones al D1 local antes de los e2e. Se sacó de la API documentada el `GET /estadisticas`: las estadísticas se calculan en el celular.
- [Revisión final, riesgo aceptado] Sin cuentas, quien tiene el link puede mandar puntuaciones a nombre de otro jugador del partido. Mitigado: solo puntúan quienes jugaron, plazo de 24 h y el GET solo devuelve promedios. Tampoco hay rate limit en la API; para después del MVP, una regla de Rate Limiting de Cloudflare sobre `/api/*`.
- [US-03] En el armado en dos pasos, el "atrás" del celular en "Equipos" vuelve a "Armar partido" como "‹ Volver"; el armado a medias no se guarda y el diálogo de desparejos sigue diciendo "¿Empezar igual?" / "Empezar igual". Motivo: no perder lo armado por un gesto y no cambiar textos que no pidió Pablo.

- [US-03, armado en dos pasos] El resumen del paso 1 cuenta contra lo que pide el formato ("Presentes: 8 de 10" en F5, "de 14" en F7) y no contra el total de la lista. Motivo: lo que importa al armar es cuántos faltan para completar el partido.

- [Rediseño "Transmisión"] Pablo eligió el estilo de gráficos de TV entre tres prototipos. La cortina "GOL" queda solo sobre el marcador (no a pantalla completa) para no tapar la asistencia ni Deshacer; con "reducir movimiento" no aparece. Los números del marcador van en azul noche sobre el color del equipo para llegar a contraste 7:1. Las fuentes (Barlow Condensed, Inter) se sirven desde la app y entran al precache, por la regla de offline primero.

- [Técnica, actualizaciones] Los archivos con hash (`/assets/*`) pasan por el Worker: si no existen devuelven 404 en vez del index.html del fallback de SPA. `index.html` trae un script chico que, si un bundle de `/assets/` no carga (un index.html viejo de caché después de un deploy), borra el service worker y sus cachés y recarga una sola vez. Los datos están en IndexedDB y no se tocan. Se agregó el binding `ASSETS` en `wrangler.jsonc`, que faltaba.

- [Logo] Pablo eligió el logo "Placa" entre seis propuestas: GOL, la cinta verde con APP, ZO y el punto rojo de EN VIVO. El ícono es la misma pieza apilada. Las letras son Barlow Condensed pasadas a trazo, así no dependen de que cargue la fuente. Hay ícono `any` con esquinas redondeadas, uno `maskable` a sangre con margen de seguridad, PNG de 192/512 y `apple-touch-icon` para iOS (Safari no usa íconos SVG del manifest).

- [US-12] El interruptor "Grupo público" va en el hub, en una sección "Ajustes del grupo" al pie, y lo puede cambiar cualquiera con el link, sin confirmación. Motivo: es un ajuste del grupo (no de la tabla) y sin cuentas el link es la llave.
- [US-12] El botón de Google y el avatar van arriba a la derecha del Inicio (también en `/?nuevo`); con un solo grupo el Inicio redirige al hub, así que se llega desde "Crear otro grupo"/"Cambiar de grupo". Motivo: no ensuciar el hub para quien no usa cuenta.
- [US-12] Después de entrar con Google no se redirige: el Inicio queda mostrando "Tus grupos" con los grupos vinculados sumados. Motivo: que se vea que llegaron los grupos.
- [US-12] La tarjeta "Vincular mi jugador" se puede ocultar con "Ahora no" (por grupo, en ese celular). Motivo: no insistir a quien no quiere vincularse.
- [US-12] Vincular otro jugador en el mismo grupo reemplaza el anterior sin confirmar; "Desvincular" tampoco confirma y deja "Soy Juan" local como estaba. Motivo: es reversible y no frena.
- [US-12] Vincular, desvincular, "Grupo público" y "Salir" requieren señal; sin señal se ven deshabilitados con "Necesita conexión". "Salir" también, porque la cookie HttpOnly solo la borra la nube. Motivo: son cambios en la nube que no tienen sentido encolar.
- [US-12] La sesión se copia en `localStorage` (`golappzo:sesion` con nombre y foto, `golappzo:yo` con vínculos y estadísticas) para mostrar avatar y "Vinculado como" sin señal; un 401 la borra. Motivo: offline primero.
- [US-12] El id público se genera la primera vez que el grupo se hace público y se conserva si se apaga y se vuelve a prender. Motivo: que un link a la vista pública no cambie sin razón.
- [US-12] La vista pública muestra "Último partido" y la "Tabla" de US-08, sin historial, sin Resumen y sin acciones; la calcula la nube con las funciones de US-08 y no devuelve ningún id interno. Motivo: solo mirar, sin filtrar el link.
- [US-12] "Grupos públicos" lista hasta 50, por último partido más reciente, con búsqueda que ignora mayúsculas y acentos. Motivo: suficiente para el volumen esperado.
- [US-12] Las estadísticas de "Mi perfil" las calcula la nube (con las funciones de US-08) y vienen en `GET /api/yo`; el celular guarda la última respuesta en `golappzo:yo` y suma el total (★ ponderado por cantidad). Motivo: no depende de haber descargado cada grupo y sin señal se ve lo último.
- [US-12] Puntuaciones: si llega un `id` existente con otro partido o jugador puntuado, se descarta. Motivo: que un `id` no pueda pisar otra puntuación.
- [US-12] Puntuaciones: un jugador recibe como mucho (jugadores del partido − 1) puntuaciones por partido; las nuevas (id que no existe) que pasen ese tope se descartan en silencio y las de un id existente siempre pasan. Motivo: sin quién puntuó en la nube, un celular reinstalado o alguien con el link podría mandar ids nuevos sin límite.
- [US-12, deploy] La migración 0004 y el deploy del Worker tienen que ir juntos. Workers Builds aplica las migraciones remotas en el build y despliega enseguida, así que la ventana con esquema nuevo y Worker viejo (o al revés) es de segundos, y la cola offline reintenta lo que falle. Motivo: no hace falta compatibilidad entre versiones.
- [US-12, riesgo aceptado] Una puntuación ya subida antes del deploy recibe un id nuevo en el celular (upgrade de Dexie) y otro distinto en D1 (migración). Si se cambia dentro de sus 24 h, la nube la toma como nueva y puede quedar contada dos veces, acotado por el tope de (jugadores − 1). Motivo: es una ventana chica y única; no vale la pena la complejidad de reconciliar ids.
- [US-12] Las tablas nuevas se llaman `usuarios` (no `cuentas`) y `puntuaciones_anonimas`, esta última en una migración aparte (`0004`). Motivo: decisión técnica de nombres; no cambia nada visible.

- [US-13] **Cambia lo decidido en US-12** (pedido de Pablo del 2026-12-01): "privado" ahora aparece en la lista con candado y se entra con código o con el link (antes no aparecía); "público" se entra directo con acceso completo (antes era solo mirar). Se quitan la vista de solo lectura `/publico/:idPublico` y `/explorar`, que redirigen a `/grupos`. Motivo: encontrar el grupo sin depender del link.
- [US-13] Los grupos que ya eran públicos siguen públicos y ahora se entran directo; los privados pasan a listarse con candado. Privado sigue siendo el valor por defecto. Motivo: no cambiar en silencio lo que eligió cada grupo.
- [US-13] `/` ya no redirige al hub con un solo grupo: siempre muestra el Inicio, salvo la regla de retomar el partido (0.5). `/?nuevo` redirige a `/`; "Crear otro grupo" va a `/crear` y "Cambiar de grupo" a `/`. Motivo: el Inicio es la puerta de entrada que pidió Pablo.
- [US-13] "Mis grupos" va dentro del Inicio (no en otra pantalla); un grupo con partido en curso va primero, "EN VIVO" con el marcador, y tocarlo abre el Juego. Motivo: un toque menos y se ve de lejos que hay partido.
- [US-13] "Buscar grupos" y "Crear grupo" quedan fijos al pie del Inicio, al alcance del pulgar. Motivo: siempre visibles aunque haya muchos grupos.
- [US-13] Un privado que ya está en este celular entra directo desde la lista, sin pedir código, y se marca "Tuyo". Motivo: ya tiene el link; pedir el código sería fricción.
- [US-13] El código se escribe en un solo campo que pasa a mayúsculas y saca espacios; "Entrar" se habilita con 6 caracteres; tras "Código incorrecto" el campo se vacía. Motivo: dictado rápido sin errores de formato.
- [US-13] Durante el bloqueo (5 fallos en 15 min) no se entra ni con el código correcto y se muestra "Demasiados intentos. Probá de nuevo en N min" con campo y botón deshabilitados. Motivo: si no, el bloqueo no frena a quien prueba códigos.
- [US-13] Doble límite de intentos de código: 5 por IP y grupo (en IPv6 se cuenta el prefijo /64, no la IP) y 50 por grupo sumando todas las IPs, en 15 min; superar cualquiera da "Demasiados intentos". Un acierto reinicia el de la IP, no el del grupo. Costo aceptado: con un ataque masivo un privado puede quedar sin entrada por código hasta 15 min, pero el link sigue entrando. Motivo: una /64 o muchas IPs rotadas permitían probar códigos sin tope (revisión de US-13).
- [US-13] "Cambiar código" no pide confirmación, requiere señal y no saca a quien ya entró. Motivo: igual que "Grupo público" en US-12; sin cuentas no hay a quién echar.
- [US-13] Sin señal, Ajustes muestra el último código conocido ("—" si nunca se bajó) y "Compartir código" anda; buscar, entrar y cambiar código necesitan señal y no se encolan. Motivo: offline primero en lo que se puede, y entrar depende de la nube.
- [US-13] Textos nuevos del interruptor: apagado "Privado: aparece en la lista con candado. Se entra con el código o con el link."; prendido "Público: cualquiera lo encuentra en Buscar grupos y entra." Motivo: reflejar el nuevo significado.
- [US-13] El logo del Inicio entra con un barrido en diagonal de menos de 400 ms que no bloquea toques; con "reducir movimiento" aparece quieto. Motivo: apertura de transmisión sin frenar.
- [US-13] La lista de "Buscar grupos" numera las filas (1, 2, 3…) a la izquierda, como tabla de posiciones de TV; la bajada del Inicio va en un cartel con franja verde. Motivo: estilo Transmisión pedido por Pablo, sin sumar datos.

- [US-13, arreglo] La migración 0006 les da código a todos los grupos que no tenían. Antes se generaba recién al abrir el grupo, y desde un celular sin el grupo guardado no había forma de entrar a un privado viejo. Motivo: que ningún grupo quede trabado.

- [Ganados y perdidos, 2026-12-01] Pedido de Pablo: V / E / D y % de victorias por jugador. No hace falta migración: `partido_jugadores.equipo` ya guarda en qué equipo jugó cada uno y el resultado sale del marcador (goles vivos), así que también vale para todos los partidos viejos. Motivo: no duplicar datos que se pueden calcular.
- [Ganados y perdidos] Va en una sección propia debajo de la "Tabla" (no como columnas nuevas), porque la tabla de goleadores ya no tiene lugar en 360 px. Orden por victorias y después %, para que un 100 % en un solo partido no quede arriba de quien ganó muchos. % = V / PJ (el empate no suma), redondeado sin decimales. Motivo: lectura de un vistazo, como tabla de posiciones de TV.
- [Ganados y perdidos] Colores: V verde (el de equipo A), E gris, D rojo "vivo". Se eligió rojo y no el naranja del equipo B para no confundir derrota con equipo. Motivo: semáforo que se entiende sin leyenda.
- [Ganados y perdidos] "Mi perfil" también muestra V · E · D y "% ganados" por grupo y en el total. `GET /api/yo` suma `victorias`, `empates` y `derrotas` (opcionales en el tipo para tolerar el caché viejo de `golappzo:yo`). Para calcularlos el Worker ahora lee todos los armados de los partidos terminados del grupo, no solo los del jugador. Motivo: el resultado necesita el equipo de cada goleador.

- [US-13, ajuste] (2026-12-01) Pablo entró con Google en un celular nuevo y "Mis grupos" vacío no le decía cómo vincular su jugador. Con sesión y sin grupos, el Inicio muestra "Hola, <nombre de pila>. Buscá tu grupo y elegí tu jugador para ver tus estadísticas." con el botón "Buscar mi grupo" → `/grupos`. Sin sesión queda el texto de siempre; con grupos no cambia nada. Motivo: guiar el primer uso con cuenta.
- [US-13, arreglo] La tarjeta "¿Sos uno de este grupo?" quedaba escondida si `GET /api/yo` fallaba en un celular sin perfil guardado. Ahora, si la nube no contesta, se toma la sesión sin vínculos y la tarjeta aparece. Costo aceptado: sin señal y sin perfil guardado puede aparecer aunque ya estés vinculado; Vincular muestra "(vos)" en el actual.

- [US-14] El vínculo deja de elegirse a mano grupo por grupo (US-12): la cuenta guarda un nombre de jugador global y, al entrar a cada grupo, la app te vincula sola con el habitual libre de nombre igual (sin mayúsculas, acentos ni espacios de más). Motivo: pedido de Pablo, vincularse una sola vez.
- [US-14] El nombre de jugador se pregunta en `/yo/nombre` tras el primer ingreso con Google, precargado con el nombre de pila, hasta 24 caracteres; se cambia desde Mi perfil y no renombra jugadores ni toca vínculos ya hechos. Motivo: mismo límite que los jugadores; no romper grupos por un cambio de apodo.
- [US-14] Solo coincidencia exacta normalizada, nada de parecidos ("Valen" ≠ "Valentino"); con varios candidatos no se vincula solo y se muestra "¿Cuál sos vos?". Motivo: un vínculo mal hecho bloquea al jugador real.
- [US-14] La tarjeta "¿Sos uno de este grupo? · Vincular mi jugador" y la línea "Vinculado como Juan · Cambiar" se reemplazan por "Jugás como X · No soy yo" y "No estás en este grupo · Sumarme como X / Soy otro de la lista / Ahora no". Motivo: el vínculo ahora es automático.
- [US-14] "Sumarme como X" con el nombre ya tomado por un jugador de otra cuenta no crea un duplicado: muestra "Ya hay un X en este grupo." y ofrece cambiar el nombre de jugador. Motivo: los nombres son únicos por grupo (US-01).
- [US-14] Después de "Desvincular" en un grupo, la app no te vuelve a vincular sola ahí desde ese celular. Motivo: si no, el auto-vínculo deshace la decisión del usuario.
- [US-14] Los jugadores vinculados a una cuenta no aparecen en "¿Quién sos?" de Puntuar ni en Elegir mi jugador para otros celulares/cuentas; con sesión y vínculo, Puntuar queda fijo en tu jugador sin "Cambiar"; la nube descarta en silencio puntuaciones de un jugador vinculado sin su cookie. Motivo: nadie se hace pasar por vos.
- [US-14] Mi perfil pone arriba "Tus números en todos los grupos" y el Inicio con sesión y sin grupos dice "Hola, X. Buscá tu grupo y la app te encuentra sola." Motivo: reflejar el vínculo automático.
- [US-14] Sin señal no se consulta ni se crea el vínculo (no se encola): el hub muestra el último vínculo conocido. Motivo: el vínculo depende de la nube; el partido sigue offline igual.

- [US-14, riesgo aceptado] Si alguien con jugador vinculado puntúa y la subida sale sin su sesión (tocó "Salir" con cosas sin subir o se le venció), la nube descarta esas estrellas sin avisar. Motivo: es la regla que impide puntuar a nombre de otro; el caso es raro.
- [US-14, riesgo aceptado] Si dos cuentas tocan "Sumarme" con el mismo nombre en el mismo instante pueden quedar dos jugadores con ese nombre. Unir duplicados queda para R2.

- [Estrellas solo a tu equipo] Pedido de Pablo (2026-12-01): solo se puede puntuar a compañeros del propio equipo en ese partido, nunca al rival. La pantalla muestra solo "Tu equipo · A/B"; `puntuar()` tira `PuntuacionInvalidaError` y la nube descarta en silencio (200, sin cortar el lote) toda puntuación entre equipos distintos, con los equipos de D1 o del mismo lote. El tope de US-12 pasa a (jugadores de su equipo − 1). Las estrellas siguen anónimas: el `deJugadorId` solo se usa para validar y no se guarda.
- [Estrellas solo a tu equipo] Quién puntúa: con jugador vinculado a Google, la nube ya exige su cookie (US-14), así que su equipo es el real. Sin cuenta se sigue confiando en el "Soy X" del celular (no hay otra forma de identificar sin cuentas).
- [Estrellas solo a tu equipo] Las puntuaciones a rivales que ya estaban guardadas no se borran: la tabla no guarda quién puntuó, así que no se puede saber cuáles eran. Solo afecta los partidos ya jugados con la regla vieja.

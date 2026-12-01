<!-- Copia de la definición de producto v0.1 (Claude Doc: https://claude.ai/artifact/LNVwxzZfE1GrrVandq8Fv3), exportada el 2026-11-30. -->


# GolAPPzo — Definición de producto v0.1

·

GolAPPzo es un marcador para fútbol 5/7 que queda al costado de la cancha: en vez de sumar goles por equipo, se toca el nombre de quien la metió, y así quedan estadísticas de goles y partidos por jugador. Esta v0.1 es una primera versión hecha a partir de la idea original; lo marcado como supuesto hay que validarlo.


### Preguntas clave para Pablo

- Resuelta: si el que lleva el celular cambia de semana a semana, las estadísticas se guardan en la nube desde el MVP, con el grupo compartido por link y sin cuentas (decidido por Pablo).
- Quién toca el botón. Respuesta de Pablo: lo tocan los propios jugadores; al principio alguien va a tener que estar encima.
- Qué dispositivo. Respuesta de Pablo: un celular en el MVP, en un trípode plegable barato (no en el piso); tablets o pantallas portátiles si escala.
- Deshacer o confirmar. Respuesta de Pablo: botón de deshacer, sin confirmación, para que registrar sea dinámico.
- Grupo o negocio. Respuesta de Pablo: primero su grupo como caso de prueba; escalar después si funciona.
- Plataforma. Respuesta de Pablo: web instalable (PWA).
- Competencia. Pablo no conocía ninguna; relevamiento en la sección 7: ninguna combina las tres cosas.
- Partido. Respuesta de Pablo: fútbol 5 con 10 jugadores o fútbol 7 con 14, 1 hora, de 20 a 22 h; equipos armados en el momento; buena señal en la cancha.
- Estadísticas. Respuesta de Pablo: por ahora solo goles y, opcional, quién dio la asistencia; más datos matan el dinamismo.
- Ideas nuevas de Pablo: cronómetro con alerta de cambio de arquero (cada 6 min por defecto, configurable) y armar equipos parejos según el promedio de cada uno.


## 1. Problem Statement

En los partidos de fútbol 5/7 entre amigos nadie registra quién hizo los goles, así que las estadísticas se pierden y las discusiones se resuelven "de memoria". Todo lo marcado como [Supuesto] sale de la idea original y hay que validarlo hablando con jugadores.


### Narrativa

Soy: quien organiza el partido de esta semana en un grupo fijo de amigos (suele ser Pablo, pero puede ser cualquiera). Jugamos de noche, entre las 20 y las 22, en una cancha alquilada por 1 hora: 10 jugadores en fútbol 5 o 14 en fútbol 7. Los equipos se arman en el momento. [Confirmado por Pablo]

Intento: saber, sin esfuerzo, cómo va el partido y quién viene metiendo más goles a lo largo de la temporada.

Pero:

- Durante el partido nadie quiere frenar para anotar; el marcador se lleva de cabeza y se discute ("¿íbamos 7–5 o 7–6?").
- Las apps que existen o son marcadores, o son gestores de grupo completos; ninguna junta marcador al costado, toque al jugador y estadísticas acumuladas (ver sección 7).
- Después del partido no queda ningún registro: ni goles por jugador ni quién fue.

Porque: registrar un gol hoy exige que alguien deje de jugar, saque el celular y escriba; el costo de anotar es mayor que el valor inmediato, entonces nadie lo hace.

Lo que me hace sentir: frustración cuando se discute el resultado, y ganas de tener "cargadas con datos" (quién es el goleador, quién nunca la mete) que hoy no puedo tener. [Supuesto: emociones no validadas]


### Contexto y restricciones

- Partidos de 1 hora, de 20 a 22 h, con 10 jugadores (fútbol 5) o 14 (fútbol 7). [Confirmado]
- El celular queda en un trípode al costado de la cancha y lo tocan los propios jugadores, sin planillero. [Confirmado]
- Hay buena señal en la cancha, así que la app puede guardar en internet; igual no debería perder goles si se corta. [Confirmado]
- Los equipos se arman en el momento y el arquero rota cada pocos minutos (6 por defecto). [Confirmado]
- Grupo estable con algún invitado ocasional ("el amigo de Juan"). [Supuesto]


### Problem statement final

> Los organizadores de partidos amateurs de fútbol 5/7 necesitan una forma de registrar quién hizo cada gol en menos de 3 segundos y sin frenar el juego, porque anotar hoy requiere que alguien deje de jugar, lo que hace que el marcador se discuta y que no exista ningún historial de goles ni de partidos jugados por persona.


## 2. Proto Persona

La persona principal es el organizador del partido fijo, porque es quien instala la app, carga a los jugadores y decide si se usa. El jugador común es persona secundaria: consume las estadísticas y toca su botón. Es una hipótesis de trabajo, no investigación validada.


### Persona principal: "Organizador Nico"

Contexto

- Organiza el partido semanal; en el grupo de Pablo suele ser él, pero puede ser cualquiera. [CONFIRMADO]
- Reserva la cancha, junta la plata y arma los equipos por WhatsApp. [SUPUESTO — VALIDAR]
- El marcador del MVP es un celular en un trípode al costado de la cancha; tablets o pantallas portátiles solo si el producto escala. [CONFIRMADO]
- También juega: no puede dedicarse a manejar la app durante el partido.

Citas

- [PLACEHOLDER — NECESITA INVESTIGACIÓN: cómo describe hoy las discusiones por el resultado]
- [PLACEHOLDER — NECESITA INVESTIGACIÓN: qué dice cuando se habla de quién es el goleador del grupo]

Dolores

- El resultado se pierde o se discute en mitad del partido.
- No hay registro de quién vino, quién falta siempre, quién hizo goles.
- Cualquier herramienta que exija escribir durante el juego se abandona al segundo partido. [SUPUESTO — VALIDAR]

Qué intenta lograr (observable)

- Que el partido termine con un resultado que nadie discute.
- Poder mandar al grupo, después del partido, un resumen con goles por jugador.
- Tener una tabla de goleadores acumulada de la temporada.

Objetivos

- Que el partido semanal sea más divertido y tenga "historia".
- Que organizar no le sume trabajo.

Actitudes e influencias

- Autoridad de decisión: Sí, pero no siempre es la misma persona. En el grupo de Pablo suele organizar él, aunque puede hacerlo cualquiera (confirmado por Pablo). Por eso cualquiera del grupo tiene que poder abrir el partido y llevar el celular.
- Influencias: el grupo de WhatsApp, los "cargadores" del grupo, la cancha si ofrece algo parecido.
- Creencias: paga poco o nada por apps; desconfía de crear cuentas para 14 personas. [SUPUESTO — VALIDAR]


### Persona secundaria: "Jugador Juan"

- Juega todas las semanas, no organiza. Quiere ver sus goles y compararse con los demás.
- No va a instalar nada solo para esto: quiere ver un link o una imagen en el grupo. [SUPUESTO — VALIDAR]


### Supuestos a validar

| Supuesto | Estado | Cómo validarlo |
|---|---|---|
| Los jugadores se acuerdan de tocar el botón tras cada gol | Pablo espera que al principio haya que estar encima | Contar goles reales contra goles cargados en los primeros 3 partidos |
| Dejar el celular en un trípode al costado es aceptable | Pablo no ve problema | Probarlo en partidos reales y ver si pasa algo (pelotazos, robo, batería) |
| No hacen falta cuentas por jugador, alcanza con nombres | Sin validar | Ver si alguien del grupo pide su perfil |
| La gracia está en compartir las estadísticas en WhatsApp | Sin validar | Ver si el resumen se comparte después de cada partido |


## 3. Jobs to be Done

El trabajo central por el que "contratan" GolAPPzo es llevar la cuenta del partido sin dejar de jugar; las estadísticas son la ganancia que hace que lo sigan usando. Todo es hipótesis hasta hacer entrevistas de cambio ("switch interviews") con organizadores.

Situación: grupo fijo de amigos, partido semanal de 5 o 7, cancha alquilada de 1 hora, sin árbitro ni planillero.


### Trabajos funcionales

- Saber el resultado del partido en cualquier momento sin discutirlo.
- Registrar quién hizo cada gol, y opcionalmente quién dio la asistencia, sin cortar el juego más de 3 segundos.
- Saber cuánto falta y cuándo toca cambiar de arquero.
- Saber quiénes jugaron cada fecha y en qué equipo.
- Ver el acumulado de goles, asistencias y partidos por jugador.
- Armar equipos parejos en el momento.
- Corregir un gol mal cargado (se tocó el botón equivocado).


### Trabajos sociales

- Tener argumentos con datos para las cargadas del grupo ("sos el goleador", "hace 6 fechas que no la metés").
- Que el organizador quede como el que hace el fútbol "más pro".


### Trabajos emocionales

- Evitar la bronca de terminar el partido discutiendo el resultado.
- Sentir que lo que pasa en la cancha queda registrado y "cuenta".


### Dolores

- Desafíos: nadie está libre para anotar; se juega de noche, de 20 a 22 h.
- Costo: escribir en una nota o planilla corta el juego; pasar los datos después es trabajo extra que nadie hace.
- Errores comunes: se olvida un gol, se anota al equipo equivocado, se pierde la cuenta, nadie se acuerda de rotar al arquero.
- Sin resolver: ninguna app revisada junta marcador al costado, toque al jugador y estadísticas acumuladas (sección 7).
- Ojo con el dinamismo: registrar muchas estadísticas mata el ritmo; por eso solo goles y asistencias (decidido por Pablo).


### Ganancias

- Expectativas: un toque sobre el nombre de quien la metió y listo; el marcador se actualiza solo.
- Ahorro: cero minutos de carga después del partido.
- Factores de adopción: gratis o muy barato, sin cuentas para cada jugador, funciona sin señal, setup en menos de 2 minutos antes de empezar.
- Mejora de vida: el resumen llega solo al grupo de WhatsApp y genera conversación toda la semana.


### Alternativas que "contratan" hoy

- Memoria colectiva ("¿cómo íbamos?").
- App de marcador genérica o el reloj, solo por equipo.
- Notas del celular o planillas llenadas por el más obsesivo del grupo.
- Apps de gestión de grupo como Footsapp u Our League (ver sección 7).


### Top 3

- Dolor más agudo: anotar requiere frenar a alguien que está jugando.
- Dolor: el resultado se discute o se pierde.
- Ganancia más valorada: tabla de goleadores acumulada para cargar al grupo.


## 4. User Story Map

El MVP cubre un partido completo de punta a punta en un solo dispositivo: cargar jugadores, armar equipos, tocar al goleador, cerrar el partido y ver estadísticas acumuladas. Todo lo social y multi-dispositivo queda para después.

Segmento: grupos fijos de amigos que juegan fútbol 5/7 semanal en cancha alquilada. Persona: Organizador Nico (secundaria: Jugador Juan). Narrativa: "Jugar el partido de la semana y que quede registrado quién hizo cada gol, sin que nadie tenga que dejar de jugar."


### Backbone (actividades) y pasos

- Preparar el grupo: crear el grupo, agregar jugadores habituales, sumar invitados.
- Armar el partido: elegir quiénes vinieron, dividir en dos equipos en el momento, elegir 5 o 7.
- Jugar y registrar: ver marcador y tiempo, tocar al goleador (y al asistidor), deshacer un error, rotar al arquero cuando avisa.
- Cerrar el partido: terminar, confirmar resultado, guardar.
- Mirar estadísticas: resumen del partido, tabla de goleadores y asistencias, partidos jugados, compartir.


### Mapa por release

| Release | 1. Preparar el grupo | 2. Armar el partido | 3. Jugar y registrar | 4. Cerrar el partido | 5. Mirar estadísticas |
|---|---|---|---|---|---|
| MVP | Crear grupo con nombre y compartirlo por link (sin cuentas); agregar jugadores por nombre (y apodo); agregar invitado rápido | Marcar presentes; asignar a Equipo A / B (con colores); elegir 5 (10 jugadores) o 7 (14) | Marcador grande A–B visible de lejos; un botón grande por jugador agrupado por equipo; tocar = gol al equipo del jugador; después del gol, elegir asistidor u omitir; deshacer último gol; cronómetro de 60 min; alerta de cambio de arquero cada 6 min (configurable); pantalla siempre encendida | Botón terminar con confirmación; guardar partido con fecha, equipos, goles y asistencias por jugador | Resumen del partido (resultado, goleadores, asistencias); tabla acumulada: partidos jugados, goles, asistencias, promedio de goles por partido |
| Release 2 | Foto o emoji por jugador; editar/fusionar jugadores | Armar equipos parejos automáticamente según el promedio de cada jugador, una vez que haya suficientes partidos; cambiar jugador de equipo a mitad de partido | Gol en contra | Partidos ganados/perdidos/empatados por jugador; editar un partido guardado | Compartir resumen como imagen a WhatsApp; ranking por temporada; rachas |
| Futuro | Cuentas de jugador; varios grupos | Reservas de cancha / confirmación de asistencia | Tablet o pantalla portátil como marcador; segundo dispositivo (reloj, celular del jugador) para marcar; control por voz | Varios dispositivos marcando el mismo partido | Perfil público del jugador; premios del mes; modo liga/torneo; más estadísticas solo si no frenan el juego |


### Huecos y oportunidades

- Toque equivocado: con 10 a 14 botones el error es probable. Se resuelve con deshacer, sin confirmar cada gol, para que sea dinámico (decidido).
- Asistencia sin frenar: el paso de elegir asistidor tiene que poder saltearse y desaparecer solo a los pocos segundos.
- Equipos parejos: necesitan historial; el promedio de cada jugador se vuelve confiable recién después de varios partidos, por eso va en Release 2.
- Dispositivo al aire libre de noche: brillo, batería, pelotazos al trípode. Afecta el diseño (contraste alto, botones enormes).
- Momento de deleite: el resumen automático para WhatsApp puede ser el motor de crecimiento (cada partido llega a 10 a 14 personas).


## 5. Historias del MVP

Diez historias cubren la fila MVP del mapa, en el orden en que se usan durante un partido. Cada una tiene un solo "Cuando" y un solo "Entonces"; donde hace falta, hay un segundo escenario.


### US-01: Tener al grupo cargado una sola vez

- Como Organizador Nico
- quiero crear mi grupo y cargar a los jugadores habituales por nombre o apodo
- para no tener que escribirlos de nuevo cada semana

Escenario: el organizador carga su grupo por primera vez

- Dado que abro la app por primera vez
- y dado que no tengo cuenta creada
- Cuando creo el grupo "Fútbol de los martes" y agrego 12 nombres
- Entonces el grupo queda guardado en la nube con los 12 jugadores, y cualquiera que abra el link del grupo desde otro celular los ve sin volver a cargarlos


### US-02: Sumar a un invitado en segundos

- Como Organizador Nico
- quiero agregar un invitado solo con su nombre desde la pantalla de armado
- para que sus goles también cuenten aunque venga una sola vez

Escenario: viene "el primo de Juan"

- Dado que estoy armando el partido
- Cuando toco "+ Invitado" y escribo "Primo de Juan"
- Entonces aparece en la lista de presentes, marcado como invitado, sin salir de la pantalla de armado


### US-03: Armar los dos equipos de hoy

- Como Organizador Nico
- quiero marcar quiénes vinieron y repartirlos en Equipo A y Equipo B
- para que la app sepa a qué equipo suma cada gol

Escenario: partido de 5 con 10 presentes

- Dado que tengo 12 jugadores en el grupo
- y dado que vinieron 10
- Cuando marco los 10 presentes, elijo "Fútbol 5" y asigno 5 a cada equipo
- Entonces puedo tocar "Empezar partido" y la pantalla de juego muestra los 10 botones agrupados por color de equipo

Escenario: equipos desparejos

- Dado que asigné 6 jugadores al Equipo A y 4 al B
- Cuando toco "Empezar partido"
- Entonces la app me avisa que los equipos tienen distinta cantidad pero me deja empezar igual


### US-04: Registrar un gol tocando a quien lo hizo

- Como jugador que acaba de meter un gol
- quiero tocar mi nombre en el dispositivo al costado de la cancha
- para que el gol quede a mi nombre y el marcador se actualice sin frenar el partido

Escenario: Juan (Equipo A) mete un gol

- Dado que el partido está en curso y va 2–1 a favor del Equipo A
- y dado que el botón de Juan está en la columna del Equipo A
- Cuando toco el botón de Juan
- Entonces en menos de 1 segundo el marcador pasa a 3–1, el contador de Juan muestra un gol más y hay una confirmación visual y vibración


### US-05: Corregir un toque equivocado

- Como cualquier jugador cerca del dispositivo
- quiero deshacer el último gol cargado
- para que el marcador y las estadísticas no queden mal por un error

Escenario: se tocó a Pedro en vez de a Juan

- Dado que el último gol se registró a nombre de Pedro por error
- Cuando toco "Deshacer" y confirmo
- Entonces se resta el gol de Pedro y el marcador vuelve al valor anterior


### US-06: Ver el marcador desde la cancha

- Como jugador en la cancha
- quiero ver el resultado desde lejos
- para saber cómo vamos sin acercarme ni preguntar

Escenario: consulta desde el medio de la cancha

- Dado que el dispositivo está apoyado al costado, a mitad de cancha
- y dado que el partido está en curso
- Cuando miro la pantalla desde unos 15 metros
- Entonces leo el resultado (números grandes, alto contraste) y la pantalla no se apagó durante el partido


### US-07: Cerrar y guardar el partido

- Como Organizador Nico
- quiero terminar el partido y guardarlo
- para que el resultado y los goles de cada uno queden en el historial

Escenario: fin del partido con un corte de señal

- Dado que el partido terminó 7–5
- y dado que el dispositivo no tiene internet
- Cuando toco "Terminar partido" y confirmo
- Entonces el partido queda guardado con fecha, equipos, resultado y goles por jugador, y se sube a la nube apenas vuelve la señal, así que cualquiera del grupo lo ve en el historial


### US-08: Ver quién es el goleador del grupo

- Como Jugador Juan
- quiero ver la tabla de goleadores del grupo
- para saber cuántos goles y partidos llevo comparado con los demás

Escenario: tabla después de 4 fechas

- Dado que el grupo tiene 4 partidos guardados
- Cuando abro "Estadísticas"
- Entonces veo a cada jugador con partidos jugados, goles totales y promedio por partido, ordenados por goles


### US-09: Sumar la asistencia sin frenar

- Como jugador que acaba de meter un gol
- quiero marcar, si quiero, quién me dio el pase
- para que las asistencias también cuenten en las estadísticas

Escenario: Pedro asiste a Juan

- Dado que acabo de tocar el botón de Juan y el gol ya se registró
- y dado que aparecen los compañeros de equipo de Juan y un botón "Sin asistencia"
- Cuando toco a Pedro
- Entonces Pedro suma una asistencia y la pantalla vuelve al marcador

Escenario: nadie elige asistidor

- Dado que acabo de registrar un gol
- Cuando pasan 5 segundos sin tocar nada 🔶
- Entonces el gol queda sin asistencia y la pantalla vuelve al marcador


### US-10: Saber cuándo rotar al arquero

- Como jugador del partido
- quiero que la app avise cada cierto tiempo que toca cambiar de arquero
- para que la rotación sea justa sin que nadie tenga que mirar el reloj

Escenario: alerta por defecto

- Dado que empezó un partido de 60 minutos
- y dado que no cambié el intervalo de arquero (6 minutos por defecto)
- Cuando se cumplen 6 minutos de juego
- Entonces suena una alerta y la pantalla muestra "Cambio de arquero", y se repite cada 6 minutos hasta el final

Escenario: intervalo configurado

- Dado que al armar el partido configuré el cambio de arquero cada 10 minutos
- Cuando se cumplen 10 minutos de juego
- Entonces suena la alerta de cambio de arquero


### US-12: Entrar con Google (opcional) y grupos públicos

Post-MVP (issue #19). Depende de US-08 y US-11.

- Como jugador de un grupo
- quiero entrar con mi cuenta de Google (si quiero) y vincularla con mi jugador
- para ver todos mis grupos y mis estadísticas juntas desde cualquier celular
- Y como organizador quiero elegir si mi grupo es público o privado.

Definición: la cuenta es opcional y no da permisos (el link sigue siendo la llave); sirve para vincularte con tu jugador (uno por grupo) y ver tus stats juntas. Las estrellas son anónimas: nunca se guarda quién puntuó (pedido de Pablo, 2026-11-30). Público = aparece en "Grupos públicos" en solo lectura; privado (por defecto) = solo con el link 🔶. De Google se guarda solo el id, el nombre y la foto, nunca el email.

Escenario: la app sigue andando sin cuenta

- Dado que nunca entré con Google
- Cuando abro el link del grupo
- Entonces puedo cargar jugadores, marcar goles, puntuar y ver estadísticas como siempre

Escenario: entrar con Google

- Dado que estoy en el inicio con señal
- Cuando toco "Entrar con Google" y elijo mi cuenta
- Entonces veo mi nombre y mi foto arriba, y la sesión queda abierta en ese celular hasta que toco "Salir"

Escenario: vincular mi cuenta con mi jugador

- Dado que entré con Google y abro el grupo "Los del jueves"
- Cuando toco "Vincular mi jugador" y elijo "Juan"
- Entonces "Juan" queda vinculado a mi cuenta y el celular queda como "Soy Juan" para puntuar

Escenario: un jugador tiene una sola cuenta

- Dado que "Juan" ya está vinculado a la cuenta de otra persona
- Cuando intento vincular "Juan" a mi cuenta
- Entonces veo "Juan ya está vinculado a otra cuenta" y no cambia nada

Escenario: ver todos mis grupos en otro celular

- Dado que vinculé mi jugador en "Los del jueves" y en "Fútbol de la oficina"
- Cuando entro con Google en un celular nuevo
- Entonces los dos grupos aparecen en "Tus grupos", y en "Mi perfil" veo mis partidos, goles, asistencias y estrellas de cada grupo y el total

Escenario: el grupo es privado por defecto

- Dado que creo un grupo nuevo
- Entonces es privado: solo se entra con el link, y no aparece en "Grupos públicos"

Escenario: hacer público el grupo

- Dado que estoy en el grupo con señal
- Cuando activo "Grupo público"
- Entonces el grupo aparece en "Grupos públicos" con su tabla de goleadores, y quien lo ve desde ahí solo puede mirar: no ve el link ni puede marcar goles

Escenario: las estrellas siguen siendo anónimas

- Dado que entré con Google y vinculé mi jugador
- Cuando puntúo a mis compañeros
- Entonces la nube guarda las estrellas sin guardar quién las dio


### US-13: Pantalla de inicio y lista de todos los grupos

Post-MVP (issue #21). Depende de US-12.

- Como jugador
- quiero una pantalla de inicio propia y una lista con todos los grupos
- para encontrar mi grupo desde cualquier lado y entrar a uno privado con su código, sin depender del link

Definición: pedido de Pablo (2026-12-01), estilo "Transmisión" y logo "Placa", nada de pantallas simplonas. El link del grupo sigue funcionando como siempre. Cambia lo de US-12: **privado** (por defecto) aparece en la lista con candado y se entra con código; **público** se entra directo con acceso completo; la vista de solo lectura se quita 🔶. El código lo genera la nube (6 caracteres fáciles de dictar) y se puede cambiar desde Ajustes.

Escenario: la app abre en la pantalla de inicio

- Dado que abro la app y no hay un partido en curso que marque este celular
- Entonces veo la pantalla de inicio con el logo, "Mis grupos", "Buscar grupos" y "Crear grupo", y no me lleva directo a un formulario ni a un grupo

Escenario: retomar el partido sigue igual

- Dado que este celular está marcando un partido en curso
- Cuando abro la app
- Entonces entro directo al partido

Escenario: ver todos los grupos

- Dado que estoy en "Buscar grupos" con señal
- Entonces veo todos los grupos, públicos y privados, con su nombre y un candado en los privados, y puedo buscar por nombre

Escenario: entrar a un grupo público

- Cuando toco un grupo público
- Entonces entro al grupo y queda en "Mis grupos"

Escenario: entrar a un grupo privado con el código

- Dado que el grupo "Los del jueves" es privado
- Cuando lo toco
- Entonces me pide el código del grupo, y si pongo el código correcto entro y queda en "Mis grupos"

Escenario: código incorrecto

- Cuando pongo un código incorrecto
- Entonces veo "Código incorrecto" y no entro, y después de varios intentos fallidos tengo que esperar antes de volver a probar

Escenario: ver y compartir el código

- Dado que estoy en un grupo
- Cuando abro "Ajustes del grupo"
- Entonces veo el código del grupo, lo puedo compartir y lo puedo cambiar


### US-14: Tu jugador es uno solo para todos los grupos

Post-MVP (issue #25). Depende de US-12 y US-13.

- Como jugador con cuenta de Google
- quiero vincularme una sola vez y quedar como mi jugador en todos los grupos
- para ver mis estadísticas globales y que nadie se haga pasar por mí en ningún grupo

Definición: pedido de Pablo (2026-12-01). Reemplaza el vínculo elegido grupo por grupo de US-12: elegís tu nombre de jugador una vez y la app te vincula sola donde haya un jugador con ese nombre. Las estrellas siguen anónimas. Jugadores sin cuenta siguen igual.

Escenario: elijo mi nombre de jugador una sola vez

- Dado que entro con Google por primera vez
- Entonces la app me pregunta "¿Cómo te dicen en la cancha?" con mi nombre precargado, y no me lo vuelve a preguntar

Escenario: entro a un grupo donde ya estoy cargado

- Dado que mi nombre de jugador es "Valentino" y el grupo tiene un jugador "Valentino" sin cuenta
- Cuando entro al grupo
- Entonces quedo como "Valentino" sin elegir nada y veo "Jugás como Valentino"

Escenario: no soy ese

- Dado que la app me vinculó con un jugador que no soy yo
- Cuando toco "No soy yo"
- Entonces puedo elegir otro jugador o sumarme como nuevo

Escenario: entro a un grupo donde no estoy

- Dado que el grupo no tiene ningún jugador con mi nombre
- Cuando entro al grupo
- Entonces veo "Sumarme como Valentino" y no me agrega solo

Escenario: nadie se hace pasar por mí

- Dado que "Valentino" está vinculado a mi cuenta
- Cuando otro celular quiere elegir "Soy Valentino" para puntuar
- Entonces Valentino no aparece en la lista, y la nube descarta puntuaciones a nombre de Valentino que no vengan de mi cuenta

Escenario: estadísticas globales

- Cuando abro "Mi perfil"
- Entonces veo mis partidos, goles, asistencias y estrellas sumando todos mis grupos


## 6. PRD: GolAPPzo MVP

Modo usado al empezar: mejor suposición. Cada hueco está marcado como 🔶 Suposición (plausible, sin validar) o 🔵 Pregunta abierta (hay que averiguarlo). Las secciones 1 a 5 de este doc son el detalle de problema, usuarios, mapa e historias.


### 6.1 Resumen ejecutivo

Vamos a construir un marcador de fútbol 5/7 que se deja al costado de la cancha, con un botón por jugador, para que los grupos de amigos registren quién hizo cada gol sin frenar el juego. El resultado: un marcador que nadie discute y estadísticas acumuladas de goles y partidos por jugador.


### 6.2 Problema

Ver sección 1. En corto: anotar hoy requiere que alguien deje de jugar, así que nadie lo hace, el resultado se discute y no hay historial. Evidencia: solo la experiencia de Pablo. 🔵 Falta evidencia externa (entrevistas, encuesta en grupos de fútbol).


### 6.3 Usuarios

Ver secciones 2 y 3. Principal: Organizador Nico. Secundario: Jugador Juan. Trabajo central: llevar la cuenta del partido sin dejar de jugar.


### 6.4 Contexto estratégico

- Objetivo: usarlo primero en el grupo de Pablo como caso de prueba; si funciona semana tras semana, escalar a otros grupos (decidido).
- Oportunidad: el fútbol 5/7 amateur es masivo en el Río de la Plata; cada partido reúne 10–14 personas que podrían ver el resumen. 🔶
- Competencia: ver sección 7. Hay apps que registran goles por jugador (My Match, Footsapp, Our League), pero ninguna junta marcador al costado, toque sobre el jugador y estadísticas acumuladas.
- Por qué ahora: arranca como proyecto para el propio grupo; el potencial de negocio se evalúa después de la prueba.


### 6.5 Solución

App en un solo celular, apoyado al costado de la cancha, que funciona sin internet. Los jugadores tocan su propio botón después de cada gol. Tablets o pantallas portátiles quedan para si escala, así que el diseño tiene que adaptarse a pantallas más grandes sin rehacerse. Tres pantallas principales:

- Armado: lista del grupo, marcar presentes, sumar invitados, repartir en Equipo A / B en el momento, elegir 5 (10 jugadores) o 7 (14), intervalo de cambio de arquero (6 min por defecto).
- Juego: marcador gigante y cronómetro de 60 min arriba, dos columnas de botones grandes (una por equipo, con su color), botón "Deshacer". Después de cada gol aparece, opcional, "¿quién asistió?". Alerta sonora y visual de cambio de arquero. Pantalla siempre encendida, alto contraste.
- Estadísticas: resumen del último partido e historial; tabla con partidos jugados, goles, asistencias y promedio de goles por partido.

- Plataforma: web instalable (PWA), decidido. Se prueba rápido en cualquier celular sin pasar por las tiendas. A verificar al desarrollar: mantener la pantalla encendida y funcionar sin conexión en iPhone y Android.
- Datos: como el organizador puede cambiar de una semana a otra, las estadísticas no pueden quedar atadas a un solo celular, y hay buena señal en la cancha (confirmado), así que guardar en la nube es viable. Decidido: el MVP guarda en la nube desde el día 1. El grupo se comparte por link, sin cuentas, y cualquiera con el link puede llevar el marcador.


### 6.6 Métricas de éxito

| Métrica | Tipo | Meta MVP |
|---|---|---|
| Grupos que usan la app 4 semanas seguidas | Principal (retención) | 40% de los grupos que la prueban 🔶 |
| Partidos guardados completos (empezados y terminados) | Secundaria | 80% 🔶 |
| Goles deshechos sobre goles cargados | Calidad (errores de toque) | menos del 10% 🔶 |
| Tiempo de armado del partido | Fricción | menos de 2 minutos 🔶 |

Línea base: no existe; se mide desde la primera prueba. La primera meta real es más modesta: que el grupo de Pablo lo use 4 martes seguidos.


### 6.7 Historias y requisitos

Hipótesis de la épica: creemos que un marcador donde se toca a quien hizo el gol, para organizadores de partidos fijos, va a lograr que cada partido quede registrado por jugador, porque registrar pasa a costar un toque en lugar de frenar el juego. 🔶

Historias US-01 a US-10 en la sección 5. Requisitos no funcionales:

- Registro de gol en menos de 1 segundo desde el toque; el paso de asistencia se puede saltear y no frena.
- Botones de al menos 1/7 del alto de pantalla; legible a 15 m de noche.
- Si se corta la señal o se cierra la app, no se pierden goles ni el cronómetro.
- Batería: aguantar el partido de 60 min más la previa con pantalla encendida.
- Solo goles y asistencias: no agregar más datos que frenen el juego (decidido).

Casos borde: gol en contra (R2), un jugador que cambia de equipo (R2), app cerrada a mitad del partido (debe retomarlo), partido sin goles, gol sin asistencia, dos jugadores con el mismo nombre, alerta de arquero justo al terminar el partido.


### 6.8 Fuera de alcance (MVP)

- Cuentas de usuario y login: suma fricción antes de probar el valor central.
- Varios dispositivos marcando el mismo partido: complejo y no necesario para validar.
- Otras estadísticas (tarjetas, atajadas, remates): restan dinamismo (decidido por Pablo).
- Armar equipos parejos automáticamente: necesita varios partidos de historial; va en Release 2.
- Reservas de cancha, pagos, torneos: otro producto.


### 6.9 Dependencias y riesgos

| Riesgo | Impacto | Mitigación |
|---|---|---|
| Nadie toca el botón después del gol (se olvidan) | Alto | Probar en partidos reales; feedback claro (sonido y vibración); al principio alguien está encima recordando (Pablo lo espera así); si no mejora, un responsable por equipo |
| Toques equivocados con 10–14 botones | Medio | Botones grandes por color de equipo, deshacer, feedback claro |
| Dispositivo al aire libre: sol, lluvia, robo | Medio | Alto contraste; trípode plegable barato (no en el piso); funda para lluvia |
| Batería insuficiente | Medio | Modo de bajo consumo; avisar con batería baja |
| Una app existente (My Match, Footsapp) suma lo que falta | Alto | Moverse rápido con el grupo de prueba; diferenciarse por simpleza y por funcionar en cualquier celular |


### 6.10 Autoevaluación

- Sección más fuerte: solución e historias, porque la idea central es concreta.
- Más débil: evidencia del problema y competencia; hoy todo sale de una sola experiencia.
- Top 3 supuestos a validar: (1) los jugadores tocan el botón sin que nadie los obligue, (2) dejar un celular al costado de la cancha es aceptable para el grupo, (3) el diferencial frente a My Match y Footsapp alcanza para que el grupo prefiera GolAPPzo.
- Próximo paso recomendado: prototipo mínimo (incluso una página web simple) y probarlo en 2–3 partidos del grupo de Pablo antes de diseñar en serio.


## 7. Competencia

Ninguna de las 12 apps revisadas combina las tres cosas de GolAPPzo: marcador en un solo dispositivo al costado, gol registrado tocando al jugador y estadísticas acumuladas por jugador. Varias hacen dos de las tres, así que la idea no es única, pero el hueco existe. Todas son chicas (de 0 a 65 calificaciones).

| App | Qué es | Gol por jugador en vivo | Estadísticas acumuladas | Marcador en un dispositivo | Precio |
|---|---|---|---|---|---|
| My Match | Marcador con timer, goles, tarjetas y cambios | Sí | No (solo historial de partidos) | Sí, sin internet | Gratis, iOS |
| Memo Soccer | Registro con Apple Watch o Huawei Watch | Sí (desde el reloj) | Sí: partidos, goles, asistencias, rankings | Depende del reloj | Gratis + suscripción (USD 0,99/mes), iOS |
| Footsapp | Gestión de grupo: asistencia, equipos, pagos, MVP | Sí (goles y asistencias en tiempo real) | Sí: tabla de goleadores | No dice | Gratis, iPhone; 65 calificaciones (4,8) |
| Our League App | Gestión de grupo fijo con "match centre" en vivo | Sí (implícito) | Sí: goles, asistencia, forma | No dice | Gratis + suscripción sin anuncios; iOS y web |
| Football Gather | Equipos, marcador en vivo, timer, sin internet | No dice | No (solo historial) | Sí (implícito) | Gratis, iOS 26 |
| Mejenga | Gestión de partidos semanales, en español | No dice | Sí: goles y asistencias por temporada | No dice | Gratis + premium (USD 4,99–14,99), iPhone |
| GOLÉ | Organizador de torneos, en español | No (se cargan después) | Sí: goleadores, partidos jugados | No | Gratis, iOS |
| Sivoy | Gestor de peñas: asistencia, equipos, tesorería | No dice | Sí: ranking por rendimiento | No dice | Gratis, iOS |
| ScoreLegends | Partidos, MVP, cartas de jugador, torneos | No dice | Sí | No dice | Gratis, iOS |
| FUTX | Estadísticas personales por partido | No | Sí | No | Gratis, iOS |
| Golazo!! | Cada jugador registra sus propios goles | No | Sí (propias) | No | Gratis, iOS |
| Who's Game | Buscar partidos, asistencia, equipos, cuotas | No dice | Parcial: presencias y rachas | No | Gratis, iOS |

Lo que esto significa para GolAPPzo

- Los competidores más cercanos son My Match (marcador con goles por jugador, sin estadísticas acumuladas) y Footsapp / Our League (goles en vivo y tabla de goleadores, pero son gestores de grupo completos, sin foco en el marcador al costado).
- El diferencial posible: un toque sobre el jugador, legible desde la cancha, sin cuentas, y una web instalable que anda en cualquier celular. Casi todas las revisadas son solo iOS.
- Ideas para robar más adelante: imagen de resumen para compartir (My Match), votación de MVP (Footsapp, Mejenga), equipos balanceados automáticos (Our League, Sivoy).

Alcance: solo se revisó el App Store de iOS, a partir de las descripciones de cada página, sin instalar las apps. Falta revisar Google Play. Relevado el 2026-11-30.


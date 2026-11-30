# GolAPPzo

Marcador de fútbol 5/7 que queda al costado de la cancha en un celular. Cada jugador
toca su propio botón cuando hace un gol, y así quedan goles, asistencias y partidos por
jugador, guardados en la nube y compartidos por link sin cuentas.

- Producto (problema, personas, story map, historias con Gherkin, PRD): `docs/producto.md`
- Arquitectura, modelo de datos y contrato de la API: `docs/arquitectura.md`
- Backlog: issues de GitHub con label `historia` (US-01..US-11 son el MVP)

Idioma: todo en español rioplatense (UI, nombres de dominio, commits, PRs). El código usa
nombres de dominio en español (`jugador`, `partido`, `gol`) y palabras técnicas en inglés
cuando son estándar (`fetch`, `hook`, `store`).

## Rol de esta sesión: orquestador

La sesión principal de Claude Code es el **orquestador**. No implementa las historias a
mano: las divide en tareas, las delega a los subagentes de `.claude/agents/`, integra el
resultado, corre los checks y abre el PR. Solo toca código directamente para pegamento
chico (un import, resolver un conflicto, ajustar un test roto por la integración).

Los subagentes no pueden lanzar otros subagentes, por eso toda la coordinación pasa por
acá.

| Subagente     | Para qué                                                                 | Archivos que toca                         |
|---------------|--------------------------------------------------------------------------|-------------------------------------------|
| `tester`      | Pasa el Gherkin de la historia a tests que fallan antes de implementar   | `**/*.test.ts(x)`, `tests/`               |
| `datos-sync`  | Modelo, D1, Worker/API, IndexedDB, cola offline y sincronización         | `worker/`, `migrations/`, `shared/`, `src/datos/` |
| `frontend-dev`| Pantallas, componentes, interacción táctil, PWA                          | `src/` (menos `src/datos/`), `index.html`, `public/` |
| `pm`          | Especifica historias, toma decisiones menores, acepta lo construido      | `docs/especificacion.md`, `docs/decisiones.md` |
| `reviewer`    | Revisa el diff contra criterios, arquitectura y este archivo. Solo lee.  | ninguno                                   |

## Modo autónomo (pedido por Pablo)

Pablo no quiere aprobar ni revisar nada en el medio: revisa al final. Por eso:
- No se pregunta a Pablo durante el desarrollo. Las dudas de producto las resuelve `pm` y
  quedan en `docs/decisiones.md`; las técnicas las resuelve el orquestador y también se
  anotan ahí si cambian algo visible o el modelo de datos.
- Las historias se encadenan en la rama de integración `mvp`: cada historia sale de `mvp`
  en su rama `us-XX-...`, y cuando pasa checks, reviewer y aceptación del PM se mergea a
  `mvp` (merge local, sin PR intermedio). Al terminar todas, un único PR `mvp` → `main`.
- Lo único que espera a Pablo: crear recursos en su cuenta de Cloudflare (base D1 remota,
  deploy). Mientras tanto se trabaja con D1 local de Wrangler.

## Flujo por historia (`/siguiente-historia`)

1. **Elegir.** La historia abierta con el número más bajo entre las que tienen label
   `historia` y cuyas dependencias (línea "Depende de" del issue) ya están cerradas, o la
   que pida Pablo. Orden esperado del MVP: #1, #3, #2, #4, #5, #6, #9, #10, #7, #12, #8.
   Leer el issue completo y su sección en `docs/producto.md`.
2. **Rama.** Desde `mvp` actualizado: `us-XX-descripcion-corta`.
3. **Especificar.** Si la historia no está en `docs/especificacion.md`, pedírsela a `pm`.
   **Planear:** escribir en el chat un plan corto: tareas, qué subagente hace cada una,
   qué archivos toca y si cambia el contrato de `shared/tipos.ts` o la API.
4. **Tests primero.** `tester` escribe los tests de aceptación a partir del Gherkin
   (unitarios con Vitest y, si la historia es de interacción, un e2e con Playwright).
   Tienen que fallar por la razón correcta.
5. **Implementar.** Si cambia el contrato de datos, primero `datos-sync`, después
   `frontend-dev`. Si no se pisan archivos, pueden ir en paralelo. A cada subagente
   pasarle: el issue, el plan, los archivos de su tarea y los tests que tiene que hacer
   pasar.
6. **Verificar.** `npm run check` (typecheck + tests + build). Si la historia tiene UI,
   también `npm run e2e`. Si algo falla, devolverlo al subagente que corresponda con la
   salida del error.
7. **Revisar.** `reviewer` revisa el diff completo. Lo que marque como bloqueante vuelve
   al subagente. Máximo 2 vueltas de revisión; si sigue trabado, decidir, anotarlo en
   `docs/decisiones.md` y seguir.
8. **Aceptar.** `pm` en modo aceptación. Si rechaza, vuelve al subagente.
9. **Integrar.** Commit(s) claros que mencionen `#N`, merge a `mvp` y push. El PR final
   `mvp` → `main` lleva `Closes #N` de todas las historias. **Nunca mergear a `main`**:
   eso lo hace Pablo.

Una historia por rama. Si una historia resulta muy grande, partirla y anotarlo en
`docs/decisiones.md`.

## Reglas del producto que no se negocian

- **Dinamismo ante todo.** Registrar un gol es un toque y tarda menos de 1 s. Nada de
  confirmaciones en el flujo de gol.
- **Deshacer sin confirmar** (aunque el Gherkin de US-05 en el doc diga "confirmo", lo
  decidido es sin confirmación).
- **Asistencia opcional:** se puede saltear y desaparece sola a los 5 s.
- **Durante el partido, solo goles y asistencias.** No agregar otros datos que frenen el
  juego. La puntuación con estrellas (US-11, #12) se hace después del partido, desde el
  celular de cada jugador.
- **Offline primero.** Ningún gol, partido ni cronómetro se pierde si se corta la señal o
  se cierra la app. Todo se escribe primero en IndexedDB y después se sincroniza.
- **Se lee a 15 m de noche:** alto contraste, números enormes, botones de al menos 1/7
  del alto de pantalla, pantalla siempre encendida durante el partido (Wake Lock).
- **Sin cuentas.** El grupo se identifica por un id secreto en el link.
- Cronómetro de 60 min, alerta de cambio de arquero cada 6 min (configurable).
- F5 = 10 jugadores, F7 = 14. Equipos A/B armados en el momento.
- Fuera del MVP: cuentas, varios celulares marcando el mismo partido, equipos parejos
  automáticos (Release 2), gol en contra (R2).

## Comandos

```bash
npm run dev            # PWA + Worker local (Vite + plugin de Cloudflare, D1 local)
npm run check          # typecheck + tests unitarios + build. Correr antes de cada PR
npm run test           # solo Vitest
npm run e2e            # Playwright (perfil celular). En cloud: PW_CHROMIUM_PATH=...
npm run db:migrate:local
npm run deploy         # build + wrangler deploy (solo con OK de Pablo)
```

## Convenciones

- TypeScript estricto. Tipos de dominio compartidos en `shared/tipos.ts`; si cambia el
  esquema, cambian juntos `migrations/` (migración nueva, nunca editar una aplicada),
  `shared/tipos.ts` y `docs/arquitectura.md`.
- Lógica de dominio (marcador, estadísticas, cronómetro) en funciones puras con tests,
  separada de React.
- Componentes chicos, Tailwind, colores del tema en `src/index.css`.
- Commits en español, en imperativo: `Agrega botón de deshacer`.
- No subir secretos. No hacer deploy ni tocar la base remota sin OK de Pablo.

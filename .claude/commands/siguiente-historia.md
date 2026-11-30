---
description: El orquestador toma la próxima historia del backlog y la lleva hasta un PR usando los subagentes
argument-hint: "[número de issue opcional]"
---

Actuá como orquestador según la sección "Flujo por historia" de `CLAUDE.md`.

Historia: si se pasó un número ($ARGUMENTS), usá ese issue. Si no, la historia abierta con
label `historia` de número más bajo cuyas dependencias ("Depende de" en el issue) ya
estén cerradas.

1. Leé el issue y su sección en `docs/producto.md`. Creá la rama `us-XX-...` desde `main`
   actualizado.
2. Mostrá el plan (tareas, subagente por tarea, archivos, cambios de contrato).
3. Delegá a `tester` los tests de aceptación y verificá que fallen por la razón correcta.
4. Delegá la implementación a `datos-sync` y/o `frontend-dev` (datos primero si cambia el
   contrato; en paralelo si no se pisan archivos).
5. Corré `npm run check` (y `npm run e2e` si hay UI). Devolvé los errores al subagente que
   corresponda.
6. Pedile a `reviewer` que revise el diff. Arreglá los bloqueantes (máximo 2 vueltas).
7. Commit, push y PR con `Closes #N`, escenarios cubiertos y cómo probarlo en el celular.
   No mergees.

Al final resumí en 3-5 líneas qué se hizo y el link al PR.

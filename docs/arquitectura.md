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

## Puesta en marcha en Cloudflare (una vez, con OK de Pablo)

```bash
npx wrangler login
npx wrangler d1 create golappzo        # copiar el database_id a wrangler.jsonc
npm run db:migrate:remote
npm run deploy
```

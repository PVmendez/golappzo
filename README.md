# GolAPPzo

Marcador de fútbol 5/7 para dejar al costado de la cancha: cada jugador toca su nombre
cuando hace un gol y quedan las estadísticas del grupo en la nube, compartidas por link.

PWA (React + Vite + Tailwind) servida por un Worker de Cloudflare con base D1.

```bash
npm install
npm run db:migrate:local
npm run dev
```

## Cómo se desarrolla

Con Claude Code y un esquema orquestador + subagentes:

- `CLAUDE.md`: reglas del proyecto y el flujo del **orquestador** (la sesión principal).
- `.claude/agents/`: `tester`, `datos-sync`, `frontend-dev`, `reviewer`.
- `/siguiente-historia [n]`: el orquestador toma la próxima historia (issues con label
  `historia`), delega tests e implementación, pasa por el reviewer y abre un PR.

Más detalle en `docs/producto.md` (definición de producto) y `docs/arquitectura.md`.

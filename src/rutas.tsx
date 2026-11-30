import { Navigate, type RouteObject } from 'react-router'
import { CargaGrupo } from './pantallas/CargaGrupo'
import { Hub } from './pantallas/Hub'
import { Inicio } from './pantallas/Inicio'
import { Jugadores } from './pantallas/Jugadores'
import { Proximamente } from './pantallas/Proximamente'
import { Raiz } from './pantallas/Raiz'

/** Rutas de la app (spec 0.1). */
export const rutas: RouteObject[] = [
  {
    element: <Raiz />,
    children: [
      { index: true, element: <Inicio /> },
      {
        path: 'g/:grupoId',
        element: <CargaGrupo />,
        children: [
          { index: true, element: <Hub /> },
          { path: 'jugadores', element: <Jugadores /> },
          { path: 'armar', element: <Proximamente titulo="Armar partido" /> },
          { path: 'estadisticas', element: <Proximamente titulo="Estadísticas" /> },
        ],
      },
      { path: '*', element: <Navigate to="/" replace /> },
    ],
  },
]

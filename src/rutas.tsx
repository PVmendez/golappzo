import { Navigate, type RouteObject } from 'react-router'
import { Armado } from './pantallas/Armado'
import { CargaGrupo } from './pantallas/CargaGrupo'
import { Estadisticas } from './pantallas/Estadisticas'
import { Hub } from './pantallas/Hub'
import { Inicio } from './pantallas/Inicio'
import { Juego } from './pantallas/Juego'
import { Jugadores } from './pantallas/Jugadores'
import { Puntuar } from './pantallas/Puntuar'
import { Resumen } from './pantallas/Resumen'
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
          { path: 'armar', element: <Armado /> },
          { path: 'partido/:partidoId', element: <Juego /> },
          { path: 'partido/:partidoId/resumen', element: <Resumen /> },
          { path: 'puntuar/:partidoId', element: <Puntuar /> },
          { path: 'estadisticas', element: <Estadisticas /> },
        ],
      },
      { path: '*', element: <Navigate to="/" replace /> },
    ],
  },
]

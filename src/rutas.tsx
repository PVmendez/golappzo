import { Navigate, type RouteObject } from 'react-router'
import { Armado } from './pantallas/Armado'
import { CargaGrupo } from './pantallas/CargaGrupo'
import { Estadisticas } from './pantallas/Estadisticas'
import { Explorar } from './pantallas/Explorar'
import { GrupoPublico } from './pantallas/GrupoPublico'
import { Hub } from './pantallas/Hub'
import { Inicio } from './pantallas/Inicio'
import { Juego } from './pantallas/Juego'
import { Jugadores } from './pantallas/Jugadores'
import { MiPerfil } from './pantallas/MiPerfil'
import { Puntuar } from './pantallas/Puntuar'
import { Resumen } from './pantallas/Resumen'
import { Raiz } from './pantallas/Raiz'
import { Vincular } from './pantallas/Vincular'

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
          { path: 'vincular', element: <Vincular /> },
        ],
      },
      { path: 'yo', element: <MiPerfil /> },
      { path: 'explorar', element: <Explorar /> },
      { path: 'publico/:idPublico', element: <GrupoPublico /> },
      { path: '*', element: <Navigate to="/" replace /> },
    ],
  },
]

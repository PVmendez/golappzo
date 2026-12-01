import { Navigate, type RouteObject } from 'react-router'
import { Armado } from './pantallas/Armado'
import { BuscarGrupos } from './pantallas/BuscarGrupos'
import { CargaGrupo } from './pantallas/CargaGrupo'
import { CrearGrupo } from './pantallas/CrearGrupo'
import { Estadisticas } from './pantallas/Estadisticas'
import { Hub } from './pantallas/Hub'
import { Inicio } from './pantallas/Inicio'
import { Juego } from './pantallas/Juego'
import { Jugadores } from './pantallas/Jugadores'
import { MiPerfil } from './pantallas/MiPerfil'
import { NombreJugador } from './pantallas/NombreJugador'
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
      { path: 'crear', element: <CrearGrupo /> },
      { path: 'grupos', element: <BuscarGrupos /> },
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
      { path: 'yo/nombre', element: <NombreJugador /> },
      // US-13: las pantallas de US-12 se reemplazan por "Buscar grupos".
      { path: 'explorar', element: <Navigate to="/grupos" replace /> },
      { path: 'publico/:idPublico', element: <Navigate to="/grupos" replace /> },
      { path: '*', element: <Navigate to="/" replace /> },
    ],
  },
]

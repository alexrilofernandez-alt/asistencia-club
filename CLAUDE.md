# Asistencia Club

App para llevar el recuento de quién asiste a los entrenamientos de un club.
Proyecto personal de Alejandro (no es del Grupo 22). **No tiene nada que ver con
Fut-Test: nunca se toca nada de Fut-Test desde aquí.**

## Quién hace qué
- **Cuerpo técnico (rol `tecnico`)**: crea sus equipos, mete a sus jugadores y pasa
  lista cada día (asiste / no asiste, con un motivo opcional). Solo ve sus equipos.
- **Director deportivo (rol `director`)**: elige equipo y día y ve quién fue y quién no,
  con el motivo si lo hay. No puede cambiar nada.
- **Jugadores**: no tienen cuenta; solo aparecen en las listas.

## Diseño
- Rojo con toques azules (✓ "va" en azul, ✗ "no va" en rojo). Colores al principio de `estilos.css`.
- Pensada sobre todo para el móvil: botones grandes y la barra de "Guardar lista" fija abajo.
- Muy simple: el técnico solo pasa lista (los jugadores se gestionan en un apartado plegado);
  el director solo mira la lista de cada equipo y día.

## Tecnología
- Página estática: `index.html`, `estilos.css`, `app.js`. Sin compilación.
- Base de datos: Supabase, proyecto **asistencia-club** (París, plan gratuito).
  - Project URL: `https://sxylkvxjaqmbkqnuvjfp.supabase.co`
  - Publishable key: `sb_publishable_m4p-cIO1xNRFnFGK6nlg3Q_QK0PxeRa` (pública por diseño)
  - La secret key no se usa nunca ni se apunta en el repositorio.
- Publicación: Vercel, conectado a este repositorio.
- Migraciones en `supabase/migraciones/` (000 aplicada el 03/12/2026; 001, código del club y nombre del club por el director, aplicada el 04/12/2026). Una migración
  aplicada no se edita: los cambios van en una nueva. Los cambios de la base de datos
  los aprueba Alejandro antes de aplicarse.

## Cuentas
- Los entrenadores se crean la cuenta solos ("Crear cuenta") y la primera vez escriben su
  nombre y el CÓDIGO DEL CLUB (lo ve y comparte el director en la app). Sin código no ven nada.
- En Supabase: registro activado y confirmación por email desactivada.
- El director pone y cambia el nombre del club desde la app.
- Para hacer a alguien director: Table Editor → tabla `usuario` → columna `rol` = `director`.

## Modelo de datos
| Tabla | Qué guarda |
|---|---|
| `club` | El club: nombre (lo pone el director) y código para que se den de alta los entrenadores |
| `usuario` | Personas con cuenta: nombre, email, rol (director o tecnico) |
| `equipo` | Equipos: nombre, categoría, temporada |
| `lleva` | Qué técnicos llevan cada equipo (N:M) |
| `jugador` | Jugadores de cada equipo: nombre y dorsal |
| `entrenamiento` | Cada día de entreno de un equipo |
| `asistencia` | Por jugador y entrenamiento: si asistió y motivo opcional |

## Reglas para Claude
1. Explica cada cambio pensando en principiantes.
2. Cambios de la base de datos: proponer el SQL y esperar el visto bueno de Alejandro.
3. Cambios de la página: rama nueva, Pull Request, esperar la vista previa de Vercel,
   fusionar y comprobar que se ha publicado.

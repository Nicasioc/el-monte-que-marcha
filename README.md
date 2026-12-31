# El Monte que marcha

Versión web de un juego de mesa: árboles nativos contra exóticos, de a 2 o de a 4.

Por ahora están las reglas (`src/reglas`), sin pantalla ni conexión.

## Desarrollo

Requiere Node 22.18 o más nuevo.

```sh
npm install
npm test            # pruebas de las reglas
npm run typecheck
npm run simular     # partidas automáticas para mirar el equilibrio
```

## Reglas que el reglamento original no definía

- **Incendio:** el árbol quemado vale 0, queda en su lugar y sigue conectando el monte. Se quema el de mayor fuerza
  actual de cada equipo, contando riego y plaga y salteando los ya quemados. Después se levanta otra carta y se juega.
- **Incendio en el reparto o sin árboles en la mesa:** vuelve al mazo, se mezcla y se saca otra carta.
- **De a 2:** hay un jugador de cada equipo.
- **Mano:** se elige entre las cuatro cartas. Si quien abre no tiene árboles, cambia la mano.
- **Colocación:** al lado de cualquier árbol, no en diagonal, sin límite de tablero.
- **Riego y plaga:** se acumulan, con mínimo 0, y viajan con el árbol si lo trasplantan. Sobre un árbol quemado no
  tienen efecto.
- **Sin jugada posible:** se descarta una carta.
- **Final:** cuenta el monte con más puntos de cada equipo. A igual puntaje gana el de más árboles; si también
  coinciden, es empate.

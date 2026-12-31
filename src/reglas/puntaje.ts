import { EQUIPOS } from './tipos.ts';
import type { Arbol, Equipo, Monte, Resultado } from './tipos.ts';

export function fuerza(a: Arbol): number {
  return a.quemado ? 0 : Math.max(0, a.carta.valor + a.riegos - a.plagas);
}

export const sonVecinos = (a: { x: number; y: number }, b: { x: number; y: number }): boolean =>
  Math.abs(a.x - b.x) + Math.abs(a.y - b.y) === 1;

/** Grupos de árboles del mismo equipo que se tocan por los lados. */
export function montes(mesa: Arbol[], equipo: Equipo): Monte[] {
  const sueltos = new Set(mesa.filter((a) => a.carta.equipo === equipo));
  const grupos: Monte[] = [];
  for (const inicio of sueltos) {
    sueltos.delete(inicio);
    const grupo = [inicio];
    for (const actual of grupo) {
      for (const otro of sueltos) {
        if (sonVecinos(actual, otro)) {
          sueltos.delete(otro);
          grupo.push(otro);
        }
      }
    }
    grupos.push({
      equipo,
      arboles: grupo.map((a) => a.carta.id),
      puntos: grupo.reduce((s, a) => s + fuerza(a), 0),
    });
  }
  return grupos;
}

/** Más puntos; a igual puntaje, más árboles. */
const comparar = (a: Monte, b: Monte): number =>
  b.puntos - a.puntos || b.arboles.length - a.arboles.length;

export function calcularResultado(mesa: Arbol[]): Resultado {
  const mejores = {} as Record<Equipo, Monte>;
  for (const equipo of EQUIPOS) {
    mejores[equipo] = montes(mesa, equipo).sort(comparar)[0] ?? { equipo, arboles: [], puntos: 0 };
  }
  const c = comparar(mejores.nativa, mejores.exotica);
  return { ganador: c < 0 ? 'nativa' : c > 0 ? 'exotica' : 'empate', montes: mejores };
}

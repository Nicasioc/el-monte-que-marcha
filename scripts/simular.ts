// Simula partidas para mirar el equilibrio: node scripts/simular.ts [partidas]
import { calcularResultado, crearPartida, jugadasPosibles, jugar } from '../src/reglas/index.ts';
import type { Jugada, Partida } from '../src/reglas/index.ts';

type Estrategia = (p: Partida) => Jugada;
const alAzar: Estrategia = (p) => {
  const o = jugadasPosibles(p);
  return o[Math.floor(Math.random() * o.length)]!;
};
/** Elige la jugada que más mejora la diferencia para su equipo, sin mirar más adelante. */
const golosa: Estrategia = (p) => {
  const { equipo } = p.jugadores[p.turno]!;
  const rival = equipo === 'nativa' ? 'exotica' : 'nativa';
  let mejor: Jugada[] = [];
  let max = -Infinity;
  for (const j of jugadasPosibles(p)) {
    // Con el mazo vacío la simulación no espía la próxima carta.
    const { montes } = calcularResultado(jugar({ ...p, mazo: [] }, p.turno, j).mesa);
    const dif = montes[equipo].puntos - montes[rival].puntos;
    if (dif > max) [max, mejor] = [dif, []];
    if (dif === max) mejor.push(j);
  }
  return mejor[Math.floor(Math.random() * mejor.length)]!;
};

const total = Number(process.argv[2] ?? 300);
for (const [nombre, estrategia] of [['al azar', alAzar], ['golosa', golosa]] as const) {
  for (const cantidad of [2, 4]) {
    const c = { nativa: 0, exotica: 0, empate: 0, primero: 0, descartes: 0, maxLado: 0, lado: 0 };
    for (let s = 0; s < total; s++) {
      let p = crearPartida(Array.from({ length: cantidad }, (_, i) => `J${i}`), s);
      const abre = p.jugadores[p.turno]!.equipo;
      while (p.fase !== 'fin') p = jugar(p, p.turno, estrategia(p));
      const g = p.resultado!.ganador;
      c[g]++;
      if (g === abre) c.primero++;
      c.descartes += p.eventos.filter((e) => e.tipo === 'descarto').length;
      const largo = (v: number[]) => Math.max(...v) - Math.min(...v) + 1;
      const lado = Math.max(largo(p.mesa.map((a) => a.x)), largo(p.mesa.map((a) => a.y)));
      c.lado += lado / total;
      c.maxLado = Math.max(c.maxLado, lado);
    }
    console.log(`${nombre}, de a ${cantidad} (${total} partidas):`, c);
  }
}

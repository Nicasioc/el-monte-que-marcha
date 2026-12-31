import { mezclar, siguiente } from './azar.ts';
import { calcularResultado, fuerza, sonVecinos } from './puntaje.ts';
import { EQUIPOS } from './tipos.ts';
import type {
  Arbol, Carta, CartaDeMano, Equipo, Jugada, OpcionesIncendio, Partida, Vista,
} from './tipos.ts';

export class JugadaInvalida extends Error {}

const CARTAS_INICIALES = 3;

export function crearMazo(): Carta[] {
  const mazo: Carta[] = [];
  for (const equipo of EQUIPOS) {
    for (let valor = 1; valor <= 5; valor++) {
      for (const copia of ['a', 'b']) {
        mazo.push({ id: `${equipo}-${valor}${copia}`, tipo: 'arbol', equipo, valor });
      }
    }
  }
  const acciones = { riego: 3, plaga: 3, trasplante: 4, incendio: 2 } as const;
  for (const tipo of ['riego', 'plaga', 'trasplante', 'incendio'] as const) {
    for (let n = 1; n <= acciones[tipo]; n++) mazo.push({ id: `${tipo}-${n}`, tipo });
  }
  return mazo;
}

export function crearPartida(nombres: string[], semilla: number): Partida {
  if (nombres.length !== 2 && nombres.length !== 4) {
    throw new JugadaInvalida('Se juega de a 2 o de a 4.');
  }
  const mazo = crearMazo();
  let azar = mezclar(mazo, semilla | 0);
  // De a 2 se usa una carta de cada equipo, para que nunca queden los dos en el mismo.
  const equipos: Equipo[] = nombres.length === 2 ? [...EQUIPOS] : [...EQUIPOS, ...EQUIPOS];
  azar = mezclar(equipos, azar);
  const r = siguiente(azar);

  const p: Partida = {
    fase: 'jugar',
    jugadores: nombres.map((nombre, i) => ({ nombre, equipo: equipos[i]!, mano: [] })),
    turno: Math.floor(r.valor * nombres.length),
    mazo,
    mesa: [],
    opcionesIncendio: null,
    eventos: [],
    resultado: null,
    azar: r.estado,
  };
  for (const j of p.jugadores) j.mano = sacarSinIncendio(p, CARTAS_INICIALES);
  empezarTurno(p);
  return p;
}

/** Saca cartas; los incendios que aparezcan vuelven al mazo, que se mezcla. */
function sacarSinIncendio(p: Partida, cantidad: number): CartaDeMano[] {
  const sacadas: CartaDeMano[] = [];
  const incendios: Carta[] = [];
  while (sacadas.length < cantidad && p.mazo.length > 0) {
    const c = p.mazo.pop()!;
    if (c.tipo === 'incendio') incendios.push(c);
    else sacadas.push(c);
  }
  if (incendios.length > 0) {
    p.mazo.push(...incendios);
    p.azar = mezclar(p.mazo, p.azar);
  }
  return sacadas;
}

function empezarTurno(p: Partida): void {
  const jugador = p.jugadores[p.turno]!;
  if (p.mesa.length === 0) {
    jugador.mano.push(...sacarSinIncendio(p, 1));
    // Quien abre necesita un árbol: si no tiene, cambia la mano.
    while (!jugador.mano.some((c) => c.tipo === 'arbol')) {
      const cantidad = jugador.mano.length;
      p.mazo.push(...jugador.mano);
      p.azar = mezclar(p.mazo, p.azar);
      jugador.mano = sacarSinIncendio(p, cantidad);
      p.eventos.push({ tipo: 'cambio-mano', jugador: p.turno });
    }
    return;
  }
  levantar(p);
}

/** Levanta una carta. Un incendio se resuelve en el momento y se levanta otra. */
function levantar(p: Partida): void {
  const jugador = p.jugadores[p.turno]!;
  for (let c = p.mazo.pop(); c; c = p.mazo.pop()) {
    if (c.tipo !== 'incendio') {
      jugador.mano.push(c);
      break;
    }
    const opciones = candidatosIncendio(p.mesa);
    if (Object.values(opciones).some((ids) => ids.length > 1)) {
      p.fase = 'elegir-incendio';
      p.opcionesIncendio = opciones;
      return;
    }
    quemar(p, Object.values(opciones).flat());
  }
  // Con el mazo vacío puede haber jugadores sin cartas: se los saltea.
  if (jugador.mano.length === 0) pasarTurno(p);
}

/** De cada equipo, los árboles sin quemar de mayor fuerza actual. */
export function candidatosIncendio(mesa: Arbol[]): OpcionesIncendio {
  const opciones: OpcionesIncendio = {};
  for (const equipo of EQUIPOS) {
    const vivos = mesa.filter((a) => a.carta.equipo === equipo && !a.quemado);
    if (vivos.length === 0) continue;
    const mayor = Math.max(...vivos.map(fuerza));
    opciones[equipo] = vivos.filter((a) => fuerza(a) === mayor).map((a) => a.carta.id);
  }
  return opciones;
}

function quemar(p: Partida, ids: string[]): void {
  for (const id of ids) buscarArbol(p, id).quemado = true;
  p.eventos.push({ tipo: 'incendio', jugador: p.turno, quemados: ids });
}

function pasarTurno(p: Partida): void {
  if (p.mazo.length === 0 && p.jugadores.every((j) => j.mano.length === 0)) {
    p.fase = 'fin';
    p.resultado = calcularResultado(p.mesa);
    p.eventos.push({ tipo: 'fin' });
    return;
  }
  p.turno = (p.turno + 1) % p.jugadores.length;
  empezarTurno(p);
}

function buscarArbol(p: { mesa: Arbol[] }, id: string): Arbol {
  const a = p.mesa.find((m) => m.carta.id === id);
  if (!a) throw new JugadaInvalida('Ese árbol no está en la mesa.');
  return a;
}

/** Lugares libres junto a algún árbol. Con la mesa vacía, solo el centro. */
export function lugaresLibres(mesa: Arbol[]): { x: number; y: number }[] {
  if (mesa.length === 0) return [{ x: 0, y: 0 }];
  const ocupados = new Set(mesa.map((a) => `${a.x},${a.y}`));
  const libres = new Map<string, { x: number; y: number }>();
  for (const a of mesa) {
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
      const l = { x: a.x + dx, y: a.y + dy };
      const clave = `${l.x},${l.y}`;
      if (!ocupados.has(clave)) libres.set(clave, l);
    }
  }
  return [...libres.values()];
}

/** Aplica una jugada y devuelve la partida nueva; la original no cambia. */
export function jugar(partida: Partida, jugador: number, jugada: Jugada): Partida {
  if (partida.fase === 'fin') throw new JugadaInvalida('La partida ya terminó.');
  if (jugador !== partida.turno) throw new JugadaInvalida('No es tu turno.');
  const p = structuredClone(partida);

  if (p.fase === 'elegir-incendio') {
    if (jugada.tipo !== 'incendio') throw new JugadaInvalida('Primero hay que elegir qué se quema.');
    const grupos = Object.values(p.opcionesIncendio!);
    const valida =
      jugada.arboles.length === grupos.length &&
      grupos.every((ids) => ids.filter((id) => jugada.arboles.includes(id)).length === 1);
    if (!valida) throw new JugadaInvalida('Hay que elegir un árbol de cada equipo entre los de mayor valor.');
    p.fase = 'jugar';
    p.opcionesIncendio = null;
    quemar(p, jugada.arboles);
    levantar(p);
    return p;
  }

  if (jugada.tipo === 'incendio') throw new JugadaInvalida('No hay ningún incendio.');
  const { mano } = p.jugadores[jugador]!;
  const carta = mano.find((c) => c.id === jugada.carta);
  if (!carta) throw new JugadaInvalida('No tenés esa carta.');
  if (jugada.tipo !== 'descartar' && carta.tipo !== jugada.tipo) {
    throw new JugadaInvalida('Esa carta no sirve para eso.');
  }

  switch (jugada.tipo) {
    case 'arbol': {
      const { x, y } = jugada;
      if (!lugaresLibres(p.mesa).some((l) => l.x === x && l.y === y)) {
        throw new JugadaInvalida('El árbol va en un lugar libre, al lado de otro.');
      }
      if (carta.tipo !== 'arbol') throw new JugadaInvalida('Esa carta no es un árbol.');
      p.mesa.push({ carta, x, y, riegos: 0, plagas: 0, quemado: false });
      p.eventos.push({ tipo: 'planto', jugador, carta: carta.id, x, y });
      break;
    }
    case 'riego':
    case 'plaga': {
      const arbol = buscarArbol(p, jugada.arbol);
      if (jugada.tipo === 'riego') arbol.riegos++;
      else arbol.plagas++;
      p.eventos.push({ tipo: jugada.tipo, jugador, arbol: jugada.arbol });
      break;
    }
    case 'trasplante': {
      const a = buscarArbol(p, jugada.a);
      const b = buscarArbol(p, jugada.b);
      if (!sonVecinos(a, b)) throw new JugadaInvalida('Los dos árboles tienen que estar pegados.');
      [a.x, b.x] = [b.x, a.x];
      [a.y, b.y] = [b.y, a.y];
      p.eventos.push({ tipo: 'trasplante', jugador, a: jugada.a, b: jugada.b });
      break;
    }
    case 'descartar':
      if (jugadasPosibles(partida).some((j) => j.tipo !== 'descartar')) {
        throw new JugadaInvalida('Todavía tenés cartas para jugar.');
      }
      p.eventos.push({ tipo: 'descarto', jugador });
      break;
  }
  mano.splice(mano.indexOf(carta), 1);
  pasarTurno(p);
  return p;
}

/** Jugadas válidas de quien tiene el turno. Acepta la partida o la vista de ese jugador. */
export function jugadasPosibles(p: Partida | Vista): Jugada[] {
  if (p.fase === 'fin') return [];
  if ('yo' in p && p.yo !== p.turno) return [];
  if (p.fase === 'elegir-incendio') {
    return Object.values(p.opcionesIncendio!)
      .reduce<string[][]>((acc, ids) => acc.flatMap((e) => ids.map((id) => [...e, id])), [[]])
      .map((arboles) => ({ tipo: 'incendio', arboles }));
  }
  const mano = 'yo' in p ? p.miMano : p.jugadores[p.turno]!.mano;
  const jugadas: Jugada[] = [];
  for (const { id: carta, tipo } of mano) {
    if (tipo === 'arbol') {
      for (const l of lugaresLibres(p.mesa)) jugadas.push({ tipo, carta, ...l });
    } else if (tipo === 'trasplante') {
      p.mesa.forEach((a, i) => {
        for (const b of p.mesa.slice(i + 1)) {
          if (sonVecinos(a, b)) jugadas.push({ tipo, carta, a: a.carta.id, b: b.carta.id });
        }
      });
    } else {
      for (const a of p.mesa) jugadas.push({ tipo, carta, arbol: a.carta.id });
    }
  }
  return jugadas.length > 0 ? jugadas : mano.map((c) => ({ tipo: 'descartar', carta: c.id }));
}

export function vistaDe(p: Partida, yo: number): Vista {
  const mio = p.jugadores[yo];
  if (!mio) throw new JugadaInvalida('Ese jugador no existe.');
  return structuredClone({
    yo,
    fase: p.fase,
    turno: p.turno,
    miEquipo: mio.equipo,
    miMano: mio.mano,
    jugadores: p.jugadores.map((j, i) => ({
      nombre: j.nombre,
      cartas: j.mano.length,
      equipo: i === yo || p.fase === 'fin' ? j.equipo : null,
    })),
    cartasEnMazo: p.mazo.length,
    mesa: p.mesa,
    opcionesIncendio: p.opcionesIncendio,
    eventos: p.eventos,
    resultado: p.resultado,
  });
}

import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  calcularResultado, candidatosIncendio, crearMazo, crearPartida, fuerza, jugadasPosibles, jugar,
  JugadaInvalida, lugaresLibres, montes, vistaDe,
} from '../src/reglas/index.ts';
import type { Arbol, Carta, CartaDeMano, Equipo, Partida } from '../src/reglas/index.ts';

let n = 0;
const arbol = (equipo: Equipo, valor: number, x: number, y: number, extra: Partial<Arbol> = {}): Arbol => ({
  carta: { id: `t${n++}`, tipo: 'arbol', equipo, valor }, x, y, riegos: 0, plagas: 0, quemado: false, ...extra,
});
const accion = (tipo: 'riego' | 'plaga' | 'trasplante'): CartaDeMano => ({ id: `${tipo}-t${n++}`, tipo });
const incendio = (): Carta => ({ id: `incendio-t${n++}`, tipo: 'incendio' });

/** Partida de a 2 armada a mano; le toca al jugador 0. La última carta del mazo es la de arriba. */
function armar(mesa: Arbol[], mano0: CartaDeMano[], mazo: Carta[] = [], mano1: CartaDeMano[] = [accion('riego')]): Partida {
  return {
    fase: 'jugar', turno: 0, mazo, mesa, opcionesIncendio: null, eventos: [], resultado: null, azar: 1,
    jugadores: [
      { nombre: 'Ana', equipo: 'nativa', mano: mano0 },
      { nombre: 'Beto', equipo: 'exotica', mano: mano1 },
    ],
  };
}

test('el mazo tiene las 32 cartas del reglamento', () => {
  const mazo = crearMazo();
  const contar = (f: (c: Carta) => boolean) => mazo.filter(f).length;
  assert.equal(mazo.length, 32);
  assert.equal(new Set(mazo.map((c) => c.id)).size, 32);
  assert.equal(contar((c) => c.tipo === 'arbol' && c.equipo === 'nativa'), 10);
  assert.equal(contar((c) => c.tipo === 'arbol' && c.equipo === 'exotica'), 10);
  assert.equal(contar((c) => c.tipo === 'riego'), 3);
  assert.equal(contar((c) => c.tipo === 'plaga'), 3);
  assert.equal(contar((c) => c.tipo === 'trasplante'), 4);
  assert.equal(contar((c) => c.tipo === 'incendio'), 2);
});

test('reparto: equipos parejos, nadie recibe incendio y quien abre puede plantar', () => {
  for (const cantidad of [2, 4]) {
    for (let semilla = 0; semilla < 500; semilla++) {
      const p = crearPartida(Array.from({ length: cantidad }, (_, i) => `J${i}`), semilla);
      assert.equal(p.jugadores.filter((j) => j.equipo === 'nativa').length, cantidad / 2);
      p.jugadores.forEach((j, i) => assert.equal(j.mano.length, i === p.turno ? 4 : 3));
      assert.equal(p.mazo.filter((c) => c.tipo === 'incendio').length, 2);
      assert.ok(p.jugadores[p.turno]!.mano.some((c) => c.tipo === 'arbol'));
      assert.ok(jugadasPosibles(p).every((j) => j.tipo === 'arbol'));
    }
  }
});

test('solo se juega de a 2 o de a 4', () => {
  assert.throws(() => crearPartida(['a', 'b', 'c'], 1), JugadaInvalida);
});

test('se planta al lado de otro árbol, nunca en diagonal ni encima', () => {
  const carta = arbol('nativa', 1, 0, 0).carta;
  const p = armar([arbol('exotica', 1, 0, 0)], [carta]);
  assert.equal(lugaresLibres(p.mesa).length, 4);
  for (const [x, y] of [[1, 1], [0, 0], [2, 0]] as const) {
    assert.throws(() => jugar(p, 0, { tipo: 'arbol', carta: carta.id, x, y }), JugadaInvalida);
  }
  const q = jugar(p, 0, { tipo: 'arbol', carta: carta.id, x: 0, y: -1 });
  assert.equal(q.mesa.length, 2);
  assert.equal(p.mesa.length, 1, 'la partida original no cambia');
  assert.equal(q.turno, 1);
});

test('no se puede jugar fuera de turno ni una carta ajena', () => {
  const p = armar([arbol('nativa', 1, 0, 0)], [accion('riego')], [], [accion('plaga')]);
  const ajena = p.jugadores[1]!.mano[0]!.id;
  const objetivo = p.mesa[0]!.carta.id;
  assert.throws(() => jugar(p, 1, { tipo: 'plaga', carta: ajena, arbol: objetivo }), /turno/);
  assert.throws(() => jugar(p, 0, { tipo: 'plaga', carta: ajena, arbol: objetivo }), /No tenés/);
});

test('riego y plaga se acumulan, con mínimo 0', () => {
  assert.equal(fuerza(arbol('nativa', 2, 0, 0, { riegos: 2 })), 4);
  assert.equal(fuerza(arbol('nativa', 1, 0, 0, { plagas: 3 })), 0);
  const riego = accion('riego');
  const p = armar([arbol('nativa', 2, 0, 0)], [riego]);
  assert.equal(fuerza(jugar(p, 0, { tipo: 'riego', carta: riego.id, arbol: p.mesa[0]!.carta.id }).mesa[0]!), 3);
});

test('el trasplante cambia dos vecinos y las fichas viajan con el árbol', () => {
  const t = accion('trasplante');
  const [a, b, c] = [arbol('nativa', 5, 0, 0, { riegos: 1 }), arbol('exotica', 1, 1, 0), arbol('nativa', 1, 2, 0)];
  const p = armar([a, b, c], [t]);
  assert.throws(() => jugar(p, 0, { tipo: 'trasplante', carta: t.id, a: a.carta.id, b: c.carta.id }), /pegados/);
  const q = jugar(p, 0, { tipo: 'trasplante', carta: t.id, a: a.carta.id, b: b.carta.id });
  assert.deepEqual([q.mesa[0]!.x, q.mesa[1]!.x], [1, 0]);
  assert.equal(fuerza(q.mesa[0]!), 6);
  assert.equal(montes(q.mesa, 'nativa').length, 1);
});

test('el incendio quema el mayor de cada equipo contando fichas y saltea quemados', () => {
  const quemado = arbol('nativa', 5, 0, 0, { quemado: true });
  const regado = arbol('nativa', 3, 1, 0, { riegos: 2 });
  const cuatro = arbol('nativa', 4, 2, 0);
  assert.deepEqual(candidatosIncendio([quemado, regado, cuatro]), { nativa: [regado.carta.id] });
});

test('al salir un incendio se quema, se levanta otra carta y el turno sigue', () => {
  const [a, b, c] = [arbol('nativa', 5, 0, 0), arbol('exotica', 4, 1, 0), arbol('nativa', 2, 2, 0)];
  const riego = accion('riego');
  const otra = accion('plaga');
  const p = armar([a, b, c], [riego], [otra, incendio()]);
  const q = jugar(p, 0, { tipo: 'riego', carta: riego.id, arbol: c.carta.id });
  assert.equal(q.turno, 1);
  assert.equal(q.fase, 'jugar');
  assert.deepEqual(q.mesa.map((m) => m.quemado), [true, true, false]);
  assert.deepEqual(q.jugadores[1]!.mano.at(-1), otra);
  const [monte] = montes([{ ...q.mesa[0]!, x: 1 }, q.mesa[2]!], 'nativa');
  assert.equal(monte!.arboles.length, 2, 'el quemado sigue conectando');
  assert.equal(monte!.puntos, 3);
});

test('si hay empate en el incendio, elige quien lo sacó', () => {
  const [a, b, c] = [arbol('nativa', 5, 0, 0), arbol('nativa', 5, 1, 0), arbol('exotica', 1, 2, 0)];
  const trasplante = accion('trasplante');
  const p = armar([a, b, c], [trasplante], [accion('riego'), incendio()]);
  const q = jugar(p, 0, { tipo: 'trasplante', carta: trasplante.id, a: a.carta.id, b: b.carta.id });
  assert.equal(q.fase, 'elegir-incendio');
  assert.equal(jugadasPosibles(vistaDe(q, 1)).length, 2);
  assert.equal(jugadasPosibles(vistaDe(q, 0)).length, 0);
  assert.throws(() => jugar(q, 1, { tipo: 'incendio', arboles: [a.carta.id, b.carta.id] }), JugadaInvalida);
  assert.throws(() => jugar(q, 1, { tipo: 'incendio', arboles: [a.carta.id] }), JugadaInvalida);
  const r = jugar(q, 1, { tipo: 'incendio', arboles: [b.carta.id, c.carta.id] });
  assert.deepEqual(r.mesa.map((m) => m.quemado), [false, true, true]);
  assert.equal(r.fase, 'jugar');
  assert.equal(r.turno, 1);
  assert.equal(r.jugadores[1]!.mano.length, 2);
});

test('un incendio como última carta del mazo no traba la partida', () => {
  const riego = accion('riego');
  const a = arbol('nativa', 5, 0, 0);
  const q = jugar(armar([a], [riego], [incendio()], []), 0, { tipo: 'riego', carta: riego.id, arbol: a.carta.id });
  assert.equal(q.fase, 'fin');
  assert.equal(q.mesa[0]!.quemado, true);
});

test('solo se descarta si no hay nada para jugar', () => {
  const [t, r] = [accion('trasplante'), accion('riego')];
  const mesa = [arbol('nativa', 1, 0, 0)];
  const p = armar(mesa, [t]);
  assert.deepEqual(jugadasPosibles(p), [{ tipo: 'descartar', carta: t.id }]);
  assert.equal(jugar(p, 0, { tipo: 'descartar', carta: t.id }).turno, 1);
  assert.throws(() => jugar(armar(mesa, [t, r]), 0, { tipo: 'descartar', carta: t.id }), JugadaInvalida);
});

test('un monte no se une en diagonal', () => {
  assert.equal(montes([arbol('nativa', 1, 0, 0), arbol('nativa', 1, 1, 1)], 'nativa').length, 2);
});

test('cuenta el monte con más puntos, no el que tiene más cartas', () => {
  const r = calcularResultado([
    arbol('nativa', 1, 0, 0), arbol('nativa', 1, 1, 0), arbol('nativa', 1, 2, 0), arbol('nativa', 5, 9, 9),
    arbol('exotica', 4, 5, 5),
  ]);
  assert.equal(r.montes.nativa.puntos, 5);
  assert.equal(r.ganador, 'nativa');
});

test('a igual puntaje gana el monte con más árboles; si no, es empate', () => {
  const dos = [arbol('exotica', 2, 5, 0), arbol('exotica', 2, 6, 0)];
  assert.equal(calcularResultado([arbol('nativa', 4, 0, 0), ...dos]).ganador, 'exotica');
  assert.equal(calcularResultado([arbol('nativa', 3, 0, 0), arbol('nativa', 1, 1, 0), ...dos]).ganador, 'empate');
});

test('la vista no filtra manos, equipos ajenos, mazo ni azar', () => {
  const p = crearPartida(['a', 'b', 'c', 'd'], 7);
  const v = vistaDe(p, 0);
  const texto = JSON.stringify(v);
  for (const j of p.jugadores.slice(1)) for (const c of j.mano) assert.ok(!texto.includes(c.id));
  for (const c of p.mazo) assert.ok(!texto.includes(c.id));
  assert.deepEqual(v.jugadores.map((j) => j.equipo), [p.jugadores[0]!.equipo, null, null, null]);
  assert.ok(!('azar' in v) && !('mazo' in v));
});

test('500 partidas al azar de a 2 y de a 4 terminan con todas las cartas jugadas', () => {
  for (const cantidad of [2, 4]) {
    for (let s = 0; s < 500; s++) {
      let p = crearPartida(Array.from({ length: cantidad }, (_, i) => `J${i}`), s);
      for (let paso = 0; p.fase !== 'fin'; paso++) {
        assert.ok(paso < 40, 'la partida no termina');
        const opciones = jugadasPosibles(p);
        assert.ok(opciones.length > 0);
        p = jugar(p, p.turno, opciones[(s * 31 + paso * 17) % opciones.length]!);
      }
      const jugadas = p.eventos.filter((e) => !['fin', 'incendio', 'cambio-mano'].includes(e.tipo));
      assert.equal(jugadas.length, 30);
      assert.equal(p.eventos.filter((e) => e.tipo === 'incendio').length, 2);
      assert.equal(p.mesa.length, 20);
      assert.equal(new Set(p.mesa.map((a) => `${a.x},${a.y}`)).size, 20);
      assert.ok(p.resultado);
      assert.ok(vistaDe(p, 0).jugadores.every((j) => j.equipo));
    }
  }
});

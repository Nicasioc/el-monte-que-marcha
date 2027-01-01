import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  computeResult, createDeck, createGame, strength, legalMoves, play,
  InvalidMove, freeSpots, forests, viewFor,
} from '../src/rules/index.ts';
import type { Tree, Card, Weather, Team, Game } from '../src/rules/index.ts';

let n = 0;
const tree = (team: Team, value: number, x: number, y: number, extra: Partial<Tree> = {}): Tree => ({
  card: { id: `t${n++}`, type: 'tree', team, value }, x, y, waterings: 0, pests: 0, burnt: false, ...extra,
});
const actionCard = (type: 'water' | 'pest' | 'transplant' | 'fire'): Card => ({ id: `${type}-t${n++}`, type });

/** Hand-made 2-player game; player 0 is in turn. The last card of the deck is the top one. */
function setUp(board: Tree[], hand0: Card[], deck: Card[] = [], hand1: Card[] = [actionCard('water')]): Game {
  return {
    phase: 'play', turn: 0, winter: false, weather: null, deck, board, events: [], result: null, rng: 1,
    players: [
      { name: 'Ana', team: 'native', hand: hand0 },
      { name: 'Beto', team: 'exotic', hand: hand1 },
    ],
  };
}

test('the deck has the 32 cards of the rulebook', () => {
  const deck = createDeck();
  const countCards = (f: (c: Card) => boolean) => deck.filter(f).length;
  assert.equal(deck.length, 32);
  assert.equal(new Set(deck.map((c) => c.id)).size, 32);
  assert.equal(countCards((c) => c.type === 'tree' && c.team === 'native'), 10);
  assert.equal(countCards((c) => c.type === 'tree' && c.team === 'exotic'), 10);
  assert.equal(countCards((c) => c.type === 'water'), 3);
  assert.equal(countCards((c) => c.type === 'pest'), 3);
  assert.equal(countCards((c) => c.type === 'transplant'), 4);
  assert.equal(countCards((c) => c.type === 'fire'), 2);
});

test('deal: even teams, and the opener can plant', () => {
  for (const count of [2, 4]) {
    for (let seed = 0; seed < 500; seed++) {
      const p = createGame(Array.from({ length: count }, (_, i) => `J${i}`), seed);
      assert.equal(p.players.filter((j) => j.team === 'native').length, count / 2);
      p.players.forEach((j, i) => assert.equal(j.hand.length, i === p.turn ? 4 : 3));
      assert.ok(p.players[p.turn]!.hand.some((c) => c.type === 'tree'));
      assert.ok(legalMoves(p).every((j) => j.type === 'tree'));
    }
  }
});

test('the game is only for 2 or 4 players', () => {
  assert.throws(() => createGame(['a', 'b', 'c'], 1), InvalidMove);
});

test('trees go next to another tree, never diagonally or on top', () => {
  const card = tree('native', 1, 0, 0).card;
  const p = setUp([tree('exotic', 1, 0, 0)], [card]);
  assert.equal(freeSpots(p.board).length, 4);
  for (const [x, y] of [[1, 1], [0, 0], [2, 0]] as const) {
    assert.throws(() => play(p, 0, { type: 'tree', card: card.id, x, y }), InvalidMove);
  }
  const q = play(p, 0, { type: 'tree', card: card.id, x: 0, y: -1 });
  assert.equal(q.board.length, 2);
  assert.equal(p.board.length, 1, 'the original game does not change');
  assert.equal(q.turn, 1);
});

test('you cannot play out of turn or play a card you do not hold', () => {
  const p = setUp([tree('native', 1, 0, 0)], [actionCard('water')], [], [actionCard('pest')]);
  const foreign = p.players[1]!.hand[0]!.id;
  const target = p.board[0]!.card.id;
  assert.throws(() => play(p, 1, { type: 'pest', card: foreign, tree: target }), /turn/);
  assert.throws(() => play(p, 0, { type: 'pest', card: foreign, tree: target }), /do not have/);
});

test('water and pest add up, never below 0', () => {
  assert.equal(strength(tree('native', 2, 0, 0, { waterings: 2 })), 4);
  assert.equal(strength(tree('native', 1, 0, 0, { pests: 3 })), 0);
  const water = actionCard('water');
  const p = setUp([tree('native', 2, 0, 0)], [water]);
  assert.equal(strength(play(p, 0, { type: 'water', card: water.id, tree: p.board[0]!.card.id }).board[0]!), 3);
});

test('a transplant swaps two neighbours and tokens travel with the tree', () => {
  const t = actionCard('transplant');
  const [a, b, c] = [tree('native', 5, 0, 0, { waterings: 1 }), tree('exotic', 1, 1, 0), tree('native', 1, 2, 0)];
  const p = setUp([a, b, c], [t]);
  assert.throws(() => play(p, 0, { type: 'transplant', card: t.id, a: a.card.id, b: c.card.id }), /adjacent/);
  const q = play(p, 0, { type: 'transplant', card: t.id, a: a.card.id, b: b.card.id });
  assert.deepEqual([q.board[0]!.x, q.board[1]!.x], [1, 0]);
  assert.equal(strength(q.board[0]!), 6);
  assert.equal(forests(q.board, 'native').length, 1);
});

test('fire burns the chosen tree, which is worth 0 and splits the forest', () => {
  const fireCard = actionCard('fire');
  const [a, b, c] = [tree('native', 4, 0, 0), tree('native', 1, 1, 0, { waterings: 1 }), tree('native', 5, 2, 0)];
  const p = setUp([a, b, c], [fireCard]);
  assert.equal(forests(p.board, 'native').length, 1);
  const q = play(p, 0, { type: 'fire', card: fireCard.id, tree: b.card.id });
  assert.equal(strength(q.board[1]!), 0);
  assert.deepEqual(forests(q.board, 'native').map((m) => m.points), [4, 5]);
  assert.equal(q.board.length, 3, 'the burnt tree keeps its spot');
  assert.equal(q.players[0]!.hand.length, 0);
  assert.equal(q.turn, 1);
});

test('fire is kept in hand and never burns the same tree twice', () => {
  const [water, fireCard] = [actionCard('water'), actionCard('fire')];
  const a = tree('native', 5, 0, 0);
  const q = play(setUp([a], [water], [fireCard], []), 0, { type: 'water', card: water.id, tree: a.card.id });
  assert.deepEqual(q.players[1]!.hand, [fireCard]);
  assert.equal(q.board[0]!.burnt, false);
  const burnt = setUp([{ ...a, burnt: true }], [fireCard]);
  assert.throws(() => play(burnt, 0, { type: 'fire', card: fireCard.id, tree: a.card.id }), /already burnt/);
  assert.deepEqual(legalMoves(burnt), [{ type: 'discard', card: fireCard.id }]);
});

test('Winter sits among the last 6 cards and ends the game when drawn', () => {
  const spots = new Set<number>();
  for (let s = 0; s < 600; s++) {
    // 4 players start with 2 cards; 2 players, with 3.
    const [names, hand] = s % 2 ? [['a', 'b'], 3] : [['a', 'b', 'c', 'd'], 2];
    let p = createGame(names, s, { winter: true });
    p.players.forEach((j, i) => assert.equal(j.hand.length, i === p.turn ? hand + 1 : hand));
    assert.equal(p.deck.length, 32 - names.length * hand);
    spots.add(p.deck.findIndex((c) => c.type === 'winter'));
    while (p.phase !== 'end') p = play(p, p.turn, legalMoves(p)[0]!);
    assert.deepEqual(p.events.slice(-2).map((e) => e.type), ['winter', 'end']);
    assert.ok(p.result);
    assert.ok(p.players.every((j) => j.hand.length === hand), 'nobody plays what they have left');
  }
  assert.deepEqual([...spots].sort(), [0, 1, 2, 3, 4, 5]);
  assert.ok(!createGame(['a', 'b'], 1).deck.some((c) => c.type === 'winter'));
});

const withWeather = (p: Game, card: Weather | null, deck: Weather[] = ['sun'], turnsLeft = 2): Game =>
  ({ ...p, weather: { deck, card, turnsLeft } });

test('rain, drought and heat change what water and pest are worth', () => {
  const cases = [['rain', 'water', 5], ['drought', 'water', 3], ['sun', 'water', 4], ['heat', 'pest', 1], ['sun', 'pest', 2]] as const;
  for (const [weather, type, expected] of cases) {
    const c = actionCard(type);
    const p = withWeather(setUp([tree('native', 3, 0, 0)], [c]), weather);
    assert.equal(strength(play(p, 0, { type, card: c.id, tree: p.board[0]!.card.id }).board[0]!), expected, weather);
  }
});

test('with wind, fire also burns a chosen neighbour', () => {
  const fireCard = actionCard('fire');
  const [a, b, c, farAway] = [tree('native', 4, 0, 0), tree('native', 1, 1, 0), tree('exotic', 5, 2, 0), tree('exotic', 2, 9, 9)];
  const p = withWeather(setUp([a, b, c, farAway], [fireCard]), 'wind');
  const move = { type: 'fire', card: fireCard.id, tree: b.card.id } as const;
  assert.throws(() => play(p, 0, move), /neighbour/);
  assert.throws(() => play(p, 0, { ...move, other: farAway.card.id }), InvalidMove);
  assert.deepEqual(play(p, 0, { ...move, other: c.card.id }).board.map((m) => m.burnt), [false, true, true, false]);
  // Without neighbours it burns alone, and without wind no other tree can be added.
  assert.equal(play(p, 0, { ...move, tree: farAway.card.id }).board[3]!.burnt, true);
  assert.throws(() => play(withWeather(p, 'sun'), 0, { ...move, other: c.card.id }), InvalidMove);
  assert.equal(legalMoves(p).length, 5);
});

test('mud blocks transplants, and with no other card you discard', () => {
  const t = actionCard('transplant');
  const [a, b] = [tree('native', 1, 0, 0), tree('exotic', 1, 1, 0)];
  const p = withWeather(setUp([a, b], [t]), 'mud');
  assert.throws(() => play(p, 0, { type: 'transplant', card: t.id, a: a.card.id, b: b.card.id }), /mud/);
  assert.deepEqual(legalMoves(p), [{ type: 'discard', card: t.id }]);
});

test('frost swaps the trees in hand for as many cards', () => {
  const r = actionCard('water');
  const [looseTree, pest] = [tree('native', 1, 0, 0).card, actionCard('pest')];
  const deck = Array.from({ length: 6 }, () => actionCard('transplant'));
  const p = withWeather(setUp([tree('native', 1, 0, 0)], [r], deck, [looseTree, pest]), 'sun', ['winter', 'frost'], 1);
  const q = play(p, 0, { type: 'water', card: r.id, tree: p.board[0]!.card.id });
  assert.equal(q.weather!.card, 'frost');
  assert.equal(q.turn, 1);
  // Beto keeps the pest, replaces the tree and draws the card for their turn.
  assert.deepEqual(q.players[1]!.hand.map((c) => c.type), ['pest', 'transplant', 'transplant']);
  assert.equal(q.deck.length, 4);
});

test('if the deck runs short, frost leaves the trees it cannot replace', () => {
  const r = actionCard('water');
  const trees = [tree('native', 1, 0, 0).card, tree('native', 2, 0, 0).card];
  const p = withWeather(setUp([tree('native', 1, 0, 0)], [r], [actionCard('pest')], trees), 'sun', ['winter', 'frost'], 1);
  const q = play(p, 0, { type: 'water', card: r.id, tree: p.board[0]!.card.id });
  assert.deepEqual(q.players[1]!.hand.map((c) => c.type), ['tree', 'pest']);
});

test('with the weather deck turns always alternate and the game never ends too early', () => {
  const [frostSpots, winterSpots] = [new Set<number>(), new Set<number>()];
  for (const count of [2, 4]) {
    let endedByWinter = 0;
    for (let s = 0; s < 300; s++) {
      let p = createGame(Array.from({ length: count }, (_, i) => `J${i}`), s, { weather: true });
      const order = [...p.weather!.deck].reverse();
      frostSpots.add(order.indexOf('frost') + 1);
      winterSpots.add(order.indexOf('winter') + 1);
      assert.equal(new Set(p.weather!.deck).size, 8);
      assert.ok(!('deck' in viewFor(p, 0).weather!), 'the weather order is secret');
      const opener = p.turn;
      const turns: number[] = [];
      for (let step = 0; p.phase !== 'end'; step++) {
        assert.ok(step < 40, 'the game does not end');
        turns.push(p.turn);
        const turnsLeftNow = viewFor(p, p.turn).weather!.turnsLeft;
        assert.ok(turnsLeftNow >= 1 && turnsLeftNow <= 5);
        const o = legalMoves(p);
        p = play(p, p.turn, o[(s * 31 + step * 17) % o.length]!);
      }
      assert.deepEqual(turns, turns.map((_, i) => (opener + i) % count), 'nobody is skipped or repeated');
      const weathers = p.events.flatMap((e) => (e.type === 'weather' ? [e.weather] : []));
      if (weathers.at(-1) === 'winter') {
        endedByWinter++;
        assert.ok(weathers.length >= 4);
      }
      assert.ok(turns.length >= 20, `${turns.length} moves`);
      assert.ok(p.result);
    }
    assert.ok(endedByWinter > 50);
  }
  assert.deepEqual([[...frostSpots].sort(), [...winterSpots].sort()], [[1, 2, 3], [4, 5, 6]]);
  assert.throws(() => createGame(['a', 'b'], 1, { weather: true, winter: true }), InvalidMove);
  assert.throws(() => createGame(['a', 'b'], 1, { weather: true, ownTrees: true }), InvalidMove);
});

test('with own trees, everyone gets only trees of their team, in equal shares', () => {
  for (const count of [2, 4]) {
    for (let s = 0; s < 300; s++) {
      let p = createGame(Array.from({ length: count }, (_, i) => `J${i}`), s, { ownTrees: true });
      const teams = p.players.map((j) => j.team);
      assert.ok(teams.every((team, i) => team !== teams[(i + 1) % count]), 'the two teams alternate');
      assert.deepEqual(viewFor(p, 0).players.map((j) => j.team), teams, 'teams are known');
      assert.equal(p.deck.length + p.players.flatMap((j) => j.hand).length, 24);
      p.players.forEach((j, i) => {
        assert.equal(j.hand.length, i === p.turn ? 4 : 3);
        assert.ok(j.hand.filter((c) => c.type === 'tree').length >= 2);
      });
      const planted = teams.map(() => 0);
      const turns = teams.map(() => 0);
      for (let step = 0; p.phase !== 'end'; step++) {
        for (const j of p.players) assert.ok(j.hand.every((c) => c.type !== 'tree' || c.team === j.team));
        turns[p.turn]!++;
        const o = legalMoves(p);
        const move = o[(s * 31 + step * 17) % o.length]!;
        if (move.type === 'tree') planted[p.turn]!++;
        p = play(p, p.turn, move);
      }
      assert.deepEqual(turns, teams.map(() => 24 / count));
      assert.deepEqual(planted, teams.map(() => 12 / count));
      for (const team of ['native', 'exotic'] as const) {
        const values = p.board.filter((a) => a.card.team === team).map((a) => a.card.value);
        assert.deepEqual(values.sort(), [1, 2, 3, 3, 4, 5]);
      }
      assert.ok(!p.events.some((e) => e.type === 'hand-swap'));
    }
  }
});

test('you can only discard when nothing is playable', () => {
  const [t, r] = [actionCard('transplant'), actionCard('water')];
  const board = [tree('native', 1, 0, 0)];
  const p = setUp(board, [t]);
  assert.deepEqual(legalMoves(p), [{ type: 'discard', card: t.id }]);
  assert.equal(play(p, 0, { type: 'discard', card: t.id }).turn, 1);
  assert.throws(() => play(setUp(board, [t, r]), 0, { type: 'discard', card: t.id }), InvalidMove);
});

test('a forest does not connect diagonally', () => {
  assert.equal(forests([tree('native', 1, 0, 0), tree('native', 1, 1, 1)], 'native').length, 2);
});

test('the forest with most points counts, not the one with most cards', () => {
  const r = computeResult([
    tree('native', 1, 0, 0), tree('native', 1, 1, 0), tree('native', 1, 2, 0), tree('native', 5, 9, 9),
    tree('exotic', 4, 5, 5),
  ]);
  assert.equal(r.forests.native.points, 5);
  assert.equal(r.winner, 'native');
});

test('on equal points the forest with more trees wins; otherwise it is a tie', () => {
  const two = [tree('exotic', 2, 5, 0), tree('exotic', 2, 6, 0)];
  assert.equal(computeResult([tree('native', 4, 0, 0), ...two]).winner, 'exotic');
  assert.equal(computeResult([tree('native', 3, 0, 0), tree('native', 1, 1, 0), ...two]).winner, 'tie');
});

test('the view does not leak hands, other teams, the deck or the rng', () => {
  const p = createGame(['a', 'b', 'c', 'd'], 7);
  const v = viewFor(p, 0);
  const text = JSON.stringify(v);
  for (const j of p.players.slice(1)) for (const c of j.hand) assert.ok(!text.includes(c.id));
  for (const c of p.deck) assert.ok(!text.includes(c.id));
  assert.deepEqual(v.players.map((j) => j.team), [p.players[0]!.team, null, null, null]);
  assert.ok(!('rng' in v) && !('deck' in v));
});

test('500 random games with 2 and 4 players end with every card played', () => {
  for (const count of [2, 4]) {
    for (let s = 0; s < 500; s++) {
      let p = createGame(Array.from({ length: count }, (_, i) => `J${i}`), s);
      for (let step = 0; p.phase !== 'end'; step++) {
        assert.ok(step < 40, 'the game does not end');
        const options = legalMoves(p);
        assert.ok(options.length > 0);
        p = play(p, p.turn, options[(s * 31 + step * 17) % options.length]!);
      }
      const moves = p.events.filter((e) => !['end', 'hand-swap'].includes(e.type));
      assert.equal(moves.length, 32);
      assert.equal(p.board.length, 20);
      assert.equal(new Set(p.board.map((a) => `${a.x},${a.y}`)).size, 20);
      assert.ok(p.result);
      assert.ok(viewFor(p, 0).players.every((j) => j.team));
    }
  }
});

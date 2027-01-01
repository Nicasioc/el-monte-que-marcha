import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  boardAfter, computeResult, createDeck, createGame, strength, legalMoves, play,
  InvalidMove, freeSpots, forests, viewFor,
} from '../src/rules/index.ts';
import type { ActionCard, Tree, Card, Weather, Team, Game } from '../src/rules/index.ts';
import { CONFIG } from '../src/rules/config.ts';

let n = 0;
const tree = (team: Team, value: number, x: number, y: number, extra: Partial<Tree> = {}): Tree => ({
  card: { id: `t${n++}`, type: 'tree', team, value }, x, y, waterings: 0, pests: 0, burnt: false, ...extra,
});
const actionCard = (type: 'water' | 'pest' | 'transplant' | 'fire'): Card => ({ id: `${type}-t${n++}`, type });

/** Hand-made 2-player game; player 0 is in turn. `deck` belongs to player 1, who draws next: its last card is the top one. */
function setUp(board: Tree[], hand0: Card[], deck: Card[] = [], hand1: Card[] = [actionCard('water')]): Game {
  return {
    phase: 'play', turn: 0, weather: null, board, events: [], result: null, rng: 1,
    players: [
      { name: 'Ana', team: 'native', hand: hand0, deck: [] },
      { name: 'Beto', team: 'exotic', hand: hand1, deck },
    ],
  };
}

test('there are 24 cards: 6 trees for each team and 12 actions', () => {
  const deck = createDeck();
  assert.equal(new Set(deck.map((c) => c.id)).size, 24);
  for (const team of ['native', 'exotic']) {
    assert.deepEqual(deck.flatMap((c) => (c.type === 'tree' && c.team === team ? [c.value] : [])), [1, 2, 3, 3, 4, 5]);
  }
  const actions = ['water', 'pest', 'transplant', 'fire'].map((type) => deck.filter((c) => c.type === type).length);
  assert.deepEqual(actions, [3, 3, 4, 2]);
});

test('deal: everyone gets only trees of their team, in equal shares, and teams alternate', () => {
  const openers = new Set<string>();
  const count = 4;
  for (let seed = 0; seed < 500; seed++) {
    const p = createGame(Array.from({ length: count }, (_, i) => `J${i}`), seed);
    p.players.forEach((j, i) => {
      assert.notEqual(j.team, p.players[(i + 1) % count]!.team);
      assert.equal(j.hand.length, i === p.turn ? 4 : 3);
      assert.ok(j.hand.filter((c) => c.type === 'tree').length >= 2);
      const all = [...j.hand, ...j.deck];
      assert.equal(all.length, 24 / count);
      assert.equal(all.filter((c) => c.type === 'tree' && c.team === j.team).length, 12 / count);
      assert.equal(all.filter((c) => c.type !== 'tree').length, 12 / count);
    });
    assert.equal(new Set(p.players.flatMap((j) => [...j.hand, ...j.deck]).map((c) => c.id)).size, 24);
    assert.ok(legalMoves(p).every((j) => j.type === 'tree'));
    openers.add(`${count}${p.turn}${p.players[p.turn]!.team}`);
  }
  assert.equal(openers.size, 4 * 2, 'any seat and team can open');
});

test('deal for 2: each one holds their 6 trees, and 3 of the 12 shared actions are face up', () => {
  const openers = new Set<string>();
  const rows = new Set<string>();
  for (let seed = 0; seed < 300; seed++) {
    const p = createGame(['Ana', 'Beto'], seed);
    for (const j of p.players) {
      assert.deepEqual(j.hand.map((c) => c.type === 'tree' && c.team === j.team && c.value), [1, 2, 3, 3, 4, 5]);
      assert.deepEqual(j.deck, []);
    }
    assert.notEqual(p.players[0]!.team, p.players[1]!.team);
    const { row, deck, actionsLeft, playsLeft } = p.duel!;
    assert.deepEqual([row.length, deck.length, actionsLeft, playsLeft], [3, 9, [6, 6], 1]);
    assert.equal(new Set([...row, ...deck].map((c) => c.id)).size, 12);
    assert.ok(legalMoves(p).every((j) => j.type === 'tree'));
    openers.add(`${p.turn}${p.players[p.turn]!.team}`);
    rows.add(row.map((c) => c.type).join());
  }
  assert.equal(openers.size, 4, 'any seat and team can open');
  assert.ok(rows.size > 20, 'the actions are shuffled');
});

test('with 2 players turns alternate with 1, 2, 2... and 1 cards, and each one plays 6 trees and 6 actions', () => {
  for (const weather of [false, true]) {
    for (let s = 0; s < 200; s++) {
      let p = createGame(['Ana', 'Beto'], s, { weather });
      const opener = p.turn;
      const turns: number[] = [];
      for (let step = 0; p.phase !== 'end'; step++) {
        assert.ok(step < 40, 'the game does not end');
        turns.push(p.turn);
        const o = legalMoves(p);
        p = play(p, p.turn, o[(s * 31 + step * 17) % o.length]!);
      }
      assert.deepEqual(turns, Array.from({ length: 24 }, (_, i) => (opener + Math.ceil(i / 2)) % 2));
      assert.deepEqual([p.duel!.actionsLeft, p.duel!.row, p.duel!.deck], [[0, 0], [], []]);
      assert.deepEqual(p.players.map((j) => j.hand.length), [0, 0]);
      assert.equal(p.events.filter((e) => e.type === 'weather').length, weather ? 6 : 0);
    }
  }
});

test('with 2 players a used action is replaced in its place, and only by whoever has actions left', () => {
  const [water, pest, fire, next] = [actionCard('water'), actionCard('pest'), actionCard('fire'), actionCard('transplant')] as ActionCard[];
  const [a, mine] = [tree('native', 3, 0, 0), tree('native', 1, 0, 0).card];
  const p: Game = { ...setUp([a], [mine]), duel: { row: [water!, pest!, fire!], deck: [next!], actionsLeft: [1, 3], playsLeft: 2 } };
  const q = play(p, 0, { type: 'pest', card: pest!.id, tree: a.card.id });
  assert.deepEqual(q.duel, { row: [water, next, fire], deck: [], actionsLeft: [0, 3], playsLeft: 1 });
  assert.equal(q.turn, 0, 'there is a second card to play');
  assert.ok(legalMoves(q).every((m) => m.card === mine.id), 'no actions left');
  assert.throws(() => play(q, 0, { type: 'water', card: water!.id, tree: a.card.id }), /do not have/);
  const r = play(q, 0, { type: 'tree', card: mine.id, x: 1, y: 0 });
  assert.deepEqual([r.turn, r.duel!.playsLeft], [1, 2]);
  assert.equal(p.duel!.row.length + p.duel!.deck.length, 4, 'the original game does not change');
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
  assert.equal(strength(play(p, 0, { type: 'water', card: water.id, tree: p.board[0]!.card.id }).board[0]!), 4);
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

const withWeather = (p: Game, card: Weather | null, deck: Weather[] = ['rain'], turnsLeft = 2): Game =>
  ({ ...p, weather: { deck, card, turnsLeft } });

test('rain, drought and heat change what water and pest are worth', () => {
  const cases = [['rain', 'water', 6], ['drought', 'water', 3], [null, 'water', 5], ['heat', 'pest', 0], [null, 'pest', 1]] as const;
  for (const [weather, type, expected] of cases) {
    const c = actionCard(type);
    const p = withWeather(setUp([tree('native', 3, 0, 0)], [c]), weather);
    assert.equal(strength(play(p, 0, { type, card: c.id, tree: p.board[0]!.card.id }).board[0]!), expected, `${weather}`);
  }
});

test('in a drought, fire also burns a chosen neighbour', () => {
  const fireCard = actionCard('fire');
  const [a, b, c, farAway] = [tree('native', 4, 0, 0), tree('native', 1, 1, 0), tree('exotic', 5, 2, 0), tree('exotic', 2, 9, 9)];
  const p = withWeather(setUp([a, b, c, farAway], [fireCard]), 'drought');
  const move = { type: 'fire', card: fireCard.id, tree: b.card.id } as const;
  assert.throws(() => play(p, 0, move), /neighbour/);
  assert.throws(() => play(p, 0, { ...move, other: farAway.card.id }), InvalidMove);
  assert.deepEqual(play(p, 0, { ...move, other: c.card.id }).board.map((m) => m.burnt), [false, true, true, false]);
  // Without neighbours it burns alone, and in other weathers no other tree can be added.
  assert.equal(play(p, 0, { ...move, tree: farAway.card.id }).board[3]!.burnt, true);
  assert.throws(() => play(withWeather(p, 'rain'), 0, { ...move, other: c.card.id }), InvalidMove);
  assert.equal(legalMoves(p).length, 5);
});

test('mud blocks transplants, and with no other card you discard', () => {
  const t = actionCard('transplant');
  const [a, b] = [tree('native', 1, 0, 0), tree('exotic', 1, 1, 0)];
  const p = withWeather(setUp([a, b], [t]), 'mud');
  assert.throws(() => play(p, 0, { type: 'transplant', card: t.id, a: a.card.id, b: b.card.id }), /mud/);
  assert.deepEqual(legalMoves(p), [{ type: 'discard', card: t.id }]);
});

test('spring and frost change what a tree is worth when it is planted', () => {
  for (const [weather, expected] of [['spring', 4], ['frost', 2], ['hail', 3], [null, 3]] as const) {
    const { card } = tree('native', 3, 0, 0);
    const old = tree('native', 3, 1, 0);
    const q = play(withWeather(setUp([old], [card]), weather), 0, { type: 'tree', card: card.id, x: 0, y: 0 });
    assert.deepEqual(q.board.map(strength), [3, expected], `${weather}`);
  }
});

test('hail, dew and regrowth act once on the board when they come up', () => {
  const board = () => [
    tree('native', 1, 0, 0), tree('exotic', 2, 1, 0), tree('native', 3, 2, 0), tree('exotic', 4, 3, 0), tree('native', 5, 4, 0),
    { ...tree('exotic', 5, 5, 0), burnt: true, waterings: 2 }, { ...tree('native', 1, 6, 0), burnt: true },
  ];
  const cases = { hail: [1, 2, 3, 3, 4, 0, 0], dew: [2, 3, 3, 4, 5, 0, 0], regrowth: [1, 2, 3, 4, 5, 1, 1] };
  for (const [weather, expected] of Object.entries(cases) as [Weather, number[]][]) {
    const swap = actionCard('transplant');
    const p = withWeather(setUp(board(), [swap, actionCard('pest')], [], [actionCard('pest'), actionCard('pest')]), null, ['rain', weather], 1);
    const [a, b] = [p.board[0]!.card.id, p.board[1]!.card.id];
    const q = play(p, 0, { type: 'transplant', card: swap.id, a, b });
    assert.deepEqual(q.board.map(strength), expected, weather);
    const event = q.events.at(-1)!;
    assert.ok(event.type === 'weather');
    const moved = boardAfter(viewFor(p, 0), { type: 'transplant', card: swap.id, a, b });
    assert.deepEqual(event.changed, moved.filter((_, i) => expected[i] !== strength(moved[i]!)), 'as they were after the move');
    // It does not act again while it lasts.
    const c = q.players[1]!.hand[0]!;
    const r = play(q, 1, { type: 'pest', card: c.id, tree: p.board[2]!.card.id });
    assert.deepEqual(r.board.map(strength), expected.with(2, 1), weather);
  }
});

test('with the weather deck turns always alternate and the game lasts as long as without it', () => {
  const first = new Set<Weather>();
  const count = 4;
  for (let s = 0; s < 300; s++) {
    let p = createGame(Array.from({ length: count }, (_, i) => `J${i}`), s, { weather: true });
    const order = [...p.weather!.deck].reverse();
    first.add(order[0]!);
    assert.deepEqual([...order].sort(), [...CONFIG.weather.cards].sort());
    assert.ok(!('deck' in viewFor(p, 0).weather!), 'the weather order is secret');
    const opener = p.turn;
    const turns: number[] = [];
    for (let step = 0; p.phase !== 'end'; step++) {
      assert.ok(step < 40, 'the game does not end');
      turns.push(p.turn);
      const turnsLeftNow = viewFor(p, p.turn).weather!.turnsLeft;
      assert.ok(turnsLeftNow >= 1 && turnsLeftNow <= 3);
      const o = legalMoves(p);
      p = play(p, p.turn, o[(s * 31 + step * 17) % o.length]!);
    }
    assert.deepEqual(turns, turns.map((_, i) => (opener + i) % count), 'nobody is skipped or repeated');
    const weathers = p.events.flatMap((e) => (e.type === 'weather' ? [e.weather] : []));
    assert.deepEqual(weathers, order.slice(0, 7));
    assert.equal(turns.length, 24);
    assert.ok(p.result);
  }
  assert.equal(first.size, 9, 'any weather can come first');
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

test('the view does not leak hands, decks or the rng', () => {
  const p = createGame(['a', 'b', 'c', 'd'], 7);
  const v = viewFor(p, 0);
  const text = JSON.stringify(v);
  for (const j of p.players.slice(1)) for (const c of j.hand) assert.ok(!text.includes(c.id));
  for (const c of p.players.flatMap((j) => j.deck)) assert.ok(!text.includes(c.id));
  assert.deepEqual(v.players.map((j) => j.team), p.players.map((j) => j.team));
  assert.ok(!('rng' in v) && v.players.every((j) => !('deck' in j)));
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
      const moves = p.events.filter((e) => e.type !== 'end');
      assert.equal(moves.length, 24);
      assert.equal(p.board.length, 12);
      assert.equal(new Set(p.board.map((a) => `${a.x},${a.y}`)).size, 12);
      assert.ok(p.result);
    }
  }
});

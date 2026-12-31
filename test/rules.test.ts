import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  computeResult, fireCandidates, createDeck, createGame, strength, legalMoves, play,
  InvalidMove, freeSpots, forests, viewFor,
} from '../src/rules/index.ts';
import type { Tree, Card, HandCard, Team, Game } from '../src/rules/index.ts';

let n = 0;
const tree = (team: Team, value: number, x: number, y: number, extra: Partial<Tree> = {}): Tree => ({
  card: { id: `t${n++}`, type: 'tree', team, value }, x, y, waterings: 0, pests: 0, burnt: false, ...extra,
});
const actionCard = (type: 'water' | 'pest' | 'transplant'): HandCard => ({ id: `${type}-t${n++}`, type });
const fire = (): Card => ({ id: `fire-t${n++}`, type: 'fire' });

/** Hand-made 2-player game; player 0 is in turn. The last card of the deck is the top one. */
function setUp(board: Tree[], hand0: HandCard[], deck: Card[] = [], hand1: HandCard[] = [actionCard('water')]): Game {
  return {
    phase: 'play', turn: 0, deck, board, fireOptions: null, events: [], result: null, rng: 1,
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

test('deal: even teams, nobody gets a fire, and the opener can plant', () => {
  for (const count of [2, 4]) {
    for (let seed = 0; seed < 500; seed++) {
      const p = createGame(Array.from({ length: count }, (_, i) => `J${i}`), seed);
      assert.equal(p.players.filter((j) => j.team === 'native').length, count / 2);
      p.players.forEach((j, i) => assert.equal(j.hand.length, i === p.turn ? 4 : 3));
      assert.equal(p.deck.filter((c) => c.type === 'fire').length, 2);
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

test('fire burns the strongest tree of each team counting tokens, skipping burnt ones', () => {
  const burnt = tree('native', 5, 0, 0, { burnt: true });
  const watered = tree('native', 3, 1, 0, { waterings: 2 });
  const four = tree('native', 4, 2, 0);
  assert.deepEqual(fireCandidates([burnt, watered, four]), { native: [watered.card.id] });
});

test('a drawn fire burns, another card is drawn and the turn goes on', () => {
  const [a, b, c] = [tree('native', 5, 0, 0), tree('exotic', 4, 1, 0), tree('native', 2, 2, 0)];
  const water = actionCard('water');
  const another = actionCard('pest');
  const p = setUp([a, b, c], [water], [another, fire()]);
  const q = play(p, 0, { type: 'water', card: water.id, tree: c.card.id });
  assert.equal(q.turn, 1);
  assert.equal(q.phase, 'play');
  assert.deepEqual(q.board.map((m) => m.burnt), [true, true, false]);
  assert.deepEqual(q.players[1]!.hand.at(-1), another);
  const [forest] = forests([{ ...q.board[0]!, x: 1 }, q.board[2]!], 'native');
  assert.equal(forest!.trees.length, 2, 'the burnt tree still connects');
  assert.equal(forest!.points, 3);
});

test('when a fire is tied, whoever drew it chooses', () => {
  const [a, b, c] = [tree('native', 5, 0, 0), tree('native', 5, 1, 0), tree('exotic', 1, 2, 0)];
  const transplant = actionCard('transplant');
  const p = setUp([a, b, c], [transplant], [actionCard('water'), fire()]);
  const q = play(p, 0, { type: 'transplant', card: transplant.id, a: a.card.id, b: b.card.id });
  assert.equal(q.phase, 'choose-fire');
  assert.equal(legalMoves(viewFor(q, 1)).length, 2);
  assert.equal(legalMoves(viewFor(q, 0)).length, 0);
  assert.throws(() => play(q, 1, { type: 'fire', trees: [a.card.id, b.card.id] }), InvalidMove);
  assert.throws(() => play(q, 1, { type: 'fire', trees: [a.card.id] }), InvalidMove);
  const r = play(q, 1, { type: 'fire', trees: [b.card.id, c.card.id] });
  assert.deepEqual(r.board.map((m) => m.burnt), [false, true, true]);
  assert.equal(r.phase, 'play');
  assert.equal(r.turn, 1);
  assert.equal(r.players[1]!.hand.length, 2);
});

test('a fire as the last card of the deck does not block the game', () => {
  const water = actionCard('water');
  const a = tree('native', 5, 0, 0);
  const q = play(setUp([a], [water], [fire()], []), 0, { type: 'water', card: water.id, tree: a.card.id });
  assert.equal(q.phase, 'end');
  assert.equal(q.board[0]!.burnt, true);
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
      const moves = p.events.filter((e) => !['end', 'fire', 'hand-swap'].includes(e.type));
      assert.equal(moves.length, 30);
      assert.equal(p.events.filter((e) => e.type === 'fire').length, 2);
      assert.equal(p.board.length, 20);
      assert.equal(new Set(p.board.map((a) => `${a.x},${a.y}`)).size, 20);
      assert.ok(p.result);
      assert.ok(viewFor(p, 0).players.every((j) => j.team));
    }
  }
});

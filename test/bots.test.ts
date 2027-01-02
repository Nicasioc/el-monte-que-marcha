import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Model, cardCode, moveCode, randomFrom } from '../src/bots/model.ts';
import { choose, imagine } from '../src/bots/think.ts';
import { computeResult, createGame, legalMoves, play, viewFor } from '../src/rules/index.ts';
import type { Card, Game } from '../src/rules/index.ts';

const names = (count: number) => Array.from({ length: count }, (_, i) => `J${i}`);
const codes = (cards: Card[]) => cards.map(cardCode);
const sorted = (list: Iterable<number>) => [...list].sort((a, b) => a - b);

const modelOf = (p: Game) => new Model({
  board: p.board,
  teams: p.players.map((j) => j.team),
  hands: p.players.map((j) => codes(j.hand)),
  decks: p.players.map((j) => codes(j.deck)),
  turn: p.turn,
  playsLeft: p.playsLeft ?? null,
  weather: p.weather,
});

/** The lead by the real rules, in the units of the model. */
function leadOf(p: Game): number {
  const { native, exotic } = computeResult(p.board).forests;
  return 16 * (native.points - exotic.points) + native.trees.length - exotic.trees.length;
}

test('the game bots play in their head follows the rules', () => {
  const weathers = new Set<string>();
  let discards = 0;
  for (let seed = 0; seed < 150; seed++) {
    const random = randomFrom(seed + 1);
    let p = createGame(names(seed % 2 ? 2 : 4), seed);
    if (seed % 10 === 0) p = { ...p, weather: null };
    const model = modelOf(p);
    // The model knows trees by their place on the table, so a transplant swaps two of them in its list.
    const order: string[] = [];
    while (p.phase !== 'end') {
      const { hand } = p.players[p.turn]!;
      const board = order.map((id) => p.board.find((a) => a.card.id === id)!);
      const moves = new Map(legalMoves(p).map((m) => [moveCode(m, hand, board), m]));
      assert.deepEqual(sorted(model.moves()), sorted(moves.keys()));
      const [code, move] = [...moves][random(moves.size)]!;
      if (move.type === 'discard') discards++;
      const before = model.lead();
      for (const other of moves.keys()) model.leadAfter(other);
      assert.equal(model.lead(), before, 'looking at a move changes nothing');

      p = play(p, p.turn, move);
      model.play(code);
      if (move.type === 'tree') order.push(move.card);
      if (move.type === 'transplant') {
        const [a, b] = [order.indexOf(move.a), order.indexOf(move.b)];
        [order[a], order[b]] = [move.b, move.a];
      }
      if (p.weather?.card) weathers.add(p.weather.card);
      assert.equal(model.lead(), leadOf(p));
      assert.equal(model.weather, p.weather?.card ?? null);
      if (p.phase === 'end') break;
      assert.equal(model.turn, p.turn);
      assert.equal(model.playsLeft, p.playsLeft ?? null);
      assert.deepEqual(model.hands.map(sorted), p.players.map((j) => sorted(codes(j.hand))));
    }
    assert.equal(model.left, 0);
  }
  assert.equal(weathers.size, 9);
  assert.ok(discards > 0);
});

test('what a bot imagines fits what it can see', () => {
  for (let seed = 0; seed < 60; seed++) {
    const random = randomFrom(seed + 1);
    let p = createGame(names(seed % 2 ? 2 : 4), seed);
    while (p.phase !== 'end') {
      const v = viewFor(p, p.turn);
      const { hands, decks, weather } = imagine(v, random);
      assert.deepEqual(hands[v.me], codes(v.myHand));
      assert.deepEqual(hands.map((h) => h.length), p.players.map((j) => j.hand.length));
      assert.deepEqual(decks.map((d) => d.length), p.players.map((j) => j.deck.length));
      assert.deepEqual(weather!.deck.toSorted(), p.weather!.deck.toSorted());
      const trees = (cards: number[]) => sorted(cards.filter((c) => c > 8));
      // With everyone's cards together there is no doubt about the trees.
      assert.deepEqual(trees([...hands, ...decks].flat()), trees(codes(p.players.flatMap((j) => [...j.hand, ...j.deck]))));
      p = play(p, p.turn, legalMoves(p)[random(legalMoves(p).length)]!);
    }
  }
});

test('a bot chooses the same whatever the hidden cards are', () => {
  for (const count of [2, 4]) {
    let p = createGame(names(count), 11);
    for (let step = 0; p.phase !== 'end'; step++) {
      const swapped = structuredClone(p);
      swapped.weather!.deck.reverse();
      for (const team of ['native', 'exotic']) {
        // Everything the others hold moves around, without changing how many cards they have.
        const hidden = swapped.players.filter((j, i) => i !== p.turn && j.team === team);
        const cards = hidden.flatMap((j) => [...j.hand, ...j.deck]).reverse();
        for (const j of hidden) {
          j.hand = cards.splice(0, j.hand.length);
          j.deck = cards.splice(0, j.deck.length);
        }
      }
      swapped.players[p.turn]!.deck.reverse();
      const move = choose(viewFor(p, p.turn), randomFrom(step + 1), 60);
      assert.deepEqual(choose(viewFor(swapped, p.turn), randomFrom(step + 1), 60), move);
      p = play(p, p.turn, move);
    }
  }
});

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { boardAfter, createGame, lastMoveEvents, legalMoves, play, viewFor } from '../src/rules/index.ts';
import { startLocal } from '../src/session/local.ts';
import { sinceLastTurn, stepsBetween } from '../src/web/steps.ts';

test('every move is told one thing at a time, in order, and ends in the real view', async () => {
  const kinds = new Set<string>();
  for (let seed = 0; seed < 40; seed++) {
    const names = seed % 2 ? ['A', 'B'] : ['A', 'B', 'C', 'D'];
    const session = startLocal(names, { load: () => null, save() {} }, seed);
    for (let turn = 0, view = session.view(); view.phase !== 'end'; turn++) {
      const moves = legalMoves(view);
      const move = moves[(seed * 31 + turn * 17) % moves.length]!;
      await session.play(move);
      const next = session.view();
      const steps = stepsBetween(view, next)!;
      assert.deepEqual(steps.map((s) => s.event), lastMoveEvents(next.events));
      assert.equal(steps.at(-1)!.view, next);
      for (const { event, view: v } of steps.slice(0, -1)) {
        assert.deepEqual(v.events.at(-1), event);
        assert.equal(v.phase, 'play');
        assert.equal(v.turn, view.turn, 'it is still the turn of whoever played');
        assert.ok(!v.result, 'the ending is not given away');
        if (event.type !== 'weather') {
          assert.deepEqual(v.weather, view.weather);
          assert.deepEqual(v.board, boardAfter(view, move), 'the move is shown before what the weather does');
        }
      }
      kinds.add(steps.map((s) => s.event.type).slice(1).join('+'));
      view = next;
    }
  }
  for (const kind of ['', 'end', 'weather']) assert.ok(kinds.has(kind), `no game had "${kind}"`);
});

test('a view that is not one move later is only shown', async () => {
  const session = startLocal(['A', 'B'], { load: () => null, save() {} }, 3);
  const views = [session.view()];
  for (let i = 0; i < 2; i++) {
    await session.play(legalMoves(session.view())[0]!);
    views.push(session.view());
  }
  assert.equal(stepsBetween(views[0]!, views[2]!), null);
  assert.equal(stepsBetween(views[1]!, views[1]!), null);
  assert.equal(stepsBetween(views[2]!, views[0]!), null);
});

test('a player is told everything since they last played, and nothing from before', () => {
  let game = createGame(['Ana', 'Beto', 'Caro', 'Dani'], 7);
  assert.deepEqual(sinceLastTurn(viewFor(game, game.turn)), []);
  for (let i = 0; i < 6; i++) game = play(game, game.turn, legalMoves(game)[0]!);
  const view = viewFor(game, game.turn);
  const told = sinceLastTurn(view);
  const players = told.flatMap((e) => ('player' in e ? [e.player] : []));
  assert.equal(players.length, 3);
  assert.ok(!players.includes(view.me));
  assert.deepEqual(told, view.events.slice(-told.length));
});

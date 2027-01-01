import assert from 'node:assert/strict';
import { test } from 'node:test';
import { lastMoveEvents, legalMoves } from '../src/rules/index.ts';
import type { GameOptions } from '../src/rules/index.ts';
import { startLocal } from '../src/session/local.ts';
import { stepsBetween } from '../src/web/steps.ts';

const VARIANTS: GameOptions[] = [{}, { ownTrees: true }, { winter: true }, { weather: true }];

test('every move is told one thing at a time, in order, and ends in the real view', async () => {
  const kinds = new Set<string>();
  for (const options of VARIANTS) {
    for (let seed = 0; seed < 40; seed++) {
      const names = seed % 2 ? ['A', 'B'] : ['A', 'B', 'C', 'D'];
      const session = startLocal(names, options, { load: () => null, save() {} }, seed);
      for (let turn = 0, view = session.view(); view.phase !== 'end'; turn++) {
        const moves = legalMoves(view);
        await session.play(moves[(seed * 31 + turn * 17) % moves.length]!);
        const next = session.view();
        const steps = stepsBetween(view, next)!;
        assert.deepEqual(steps.map((s) => s.event), lastMoveEvents(next.events));
        assert.equal(steps.at(-1)!.view, next);
        for (const { event, view: v } of steps.slice(0, -1)) {
          assert.deepEqual(v.events.at(-1), event);
          assert.equal(v.phase, 'play');
          assert.equal(v.turn, view.turn, 'it is still the turn of whoever played');
          assert.ok(!v.result && v.players.every((j) => !j.team || options.ownTrees), 'the ending is not given away');
          if (event.type !== 'weather') assert.deepEqual(v.weather, view.weather);
        }
        kinds.add(steps.map((s) => s.event.type).slice(1).join('+'));
        view = next;
      }
    }
  }
  for (const kind of ['', 'end', 'winter+end', 'weather', 'weather+end']) assert.ok(kinds.has(kind), `no game had "${kind}"`);
});

test('a view that is not one move later is only shown', async () => {
  const session = startLocal(['A', 'B'], {}, { load: () => null, save() {} }, 3);
  const views = [session.view()];
  for (let i = 0; i < 2; i++) {
    await session.play(legalMoves(session.view())[0]!);
    views.push(session.view());
  }
  assert.equal(stepsBetween(views[0]!, views[2]!), null);
  assert.equal(stepsBetween(views[1]!, views[1]!), null);
  assert.equal(stepsBetween(views[2]!, views[0]!), null);
});

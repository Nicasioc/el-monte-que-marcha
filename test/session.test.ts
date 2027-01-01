import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  InvalidMove, boardAfter, createGame, lastMoveEvents, legalMoves, play, viewFor,
} from '../src/rules/index.ts';
import type { Game, GameOptions, Move, PlayerView } from '../src/rules/index.ts';
import { forgetLocal, resumeLocal, startLocal } from '../src/session/local.ts';
import { slot } from '../src/session/storage.ts';
import type { Slot } from '../src/session/storage.ts';

/** Keeps the saved game as text, like the phone does. */
function memory(text = 'null'): Slot<Game> & { text: string } {
  return {
    text,
    load() { return JSON.parse(this.text); },
    save(value) { this.text = JSON.stringify(value); },
  };
}
const names = (count: number) => Array.from({ length: count }, (_, i) => `J${i}`);
const pick = (v: PlayerView, n: number): Move => {
  const options = legalMoves(v);
  return options[n % options.length]!;
};

const ENDINGS: Record<string, GameOptions> = { normal: {}, ownTrees: { ownTrees: true }, winter: { winter: true }, weather: { weather: true } };

for (const [ending, options] of Object.entries(ENDINGS)) {
  test(`a session plays whole games without showing any secret (${ending})`, async () => {
    for (const count of [2, 4]) {
      for (let seed = 0; seed < 40; seed++) {
        const store = memory();
        const session = startLocal(names(count), options, store, seed);
        const seen = [session.view()];
        session.onChange((v) => seen.push(v));
        for (let step = 0; session.view().phase !== 'end'; step++) {
          assert.ok(step < 40, 'the game does not end');
          const v = seen.at(-1)!;
          assert.deepEqual(v, session.view());
          // The full game is only in the store: compare it with what the screen got.
          const game = store.load()!;
          assert.equal(v.me, game.turn);
          assert.ok(!('deck' in v) && !('rng' in v) && !(v.weather && 'deck' in v.weather));
          const hidden = [...game.deck, ...game.players.filter((_, i) => i !== v.me).flatMap((j) => j.hand)];
          const text = JSON.stringify(v);
          for (const c of hidden) assert.ok(!text.includes(`"id":"${c.id}"`), `${c.id} is visible`);
          v.players.forEach((j, i) => assert.equal(j.team, i === v.me || options.ownTrees ? game.players[i]!.team : null));
          await session.play(pick(v, seed * 31 + step * 17));
        }
        const last = seen.at(-1)!;
        assert.equal(last.phase, 'end');
        assert.ok(last.result && last.players.every((j) => j.team));
      }
    }
  });

  test(`the preview from a view matches the board after playing (${ending})`, () => {
    for (let seed = 0; seed < 15; seed++) {
      let p = createGame(names(seed % 2 ? 2 : 4), seed, options);
      for (let step = 0; p.phase !== 'end'; step++) {
        const v = viewFor(p, p.turn);
        const before = structuredClone(v);
        assert.deepEqual(legalMoves(v), legalMoves(p));
        for (const move of legalMoves(v)) assert.deepEqual(boardAfter(v, move), play(p, p.turn, move).board);
        assert.deepEqual(v, before, 'the view does not change');
        const next = play(p, p.turn, pick(v, seed + step * 7));
        assert.deepEqual(lastMoveEvents(next.events), next.events.slice(p.events.length));
        p = next;
      }
    }
  });
}

test('before the first move, the news is what happened in the deal', () => {
  const swapped = Array.from({ length: 500 }, (_, s) => createGame(names(2), s)).find((p) => p.events.length > 0)!;
  assert.ok(swapped.events.every((e) => e.type === 'hand-swap'));
  assert.deepEqual(lastMoveEvents(swapped.events), swapped.events);
  assert.deepEqual(lastMoveEvents([]), []);
});

test('an illegal move is rejected and the game stays as it was', async () => {
  const store = memory();
  const session = startLocal(names(2), {}, store, 3);
  const [before, saved] = [session.view(), store.text];
  let changes = 0;
  session.onChange(() => changes++);
  const card = before.myHand.find((c) => c.type === 'tree')!.id;
  const illegal: Move[] = [
    { type: 'tree', card, x: 5, y: 5 }, { type: 'tree', card: 'nope', x: 0, y: 0 }, { type: 'discard', card },
  ];
  for (const move of illegal) {
    assert.throws(() => boardAfter(before, move), InvalidMove);
    await assert.rejects(session.play(move), InvalidMove);
  }
  assert.deepEqual(session.view(), before);
  assert.equal(store.text, saved);
  assert.equal(changes, 0);
});

test('nobody hears about a game after they stop listening', async () => {
  const session = startLocal(names(2), {}, memory(), 3);
  let changes = 0;
  const stop = session.onChange(() => changes++);
  await session.play(pick(session.view(), 0));
  stop();
  await session.play(pick(session.view(), 0));
  assert.equal(changes, 1);
});

test('a closed game continues where it was, and a forgotten one does not come back', async () => {
  for (const options of Object.values(ENDINGS)) {
    const store = memory();
    let session = startLocal(names(4), options, store, 9);
    for (let step = 0; session.view().phase !== 'end'; step++) {
      await session.play(pick(session.view(), step));
      const resumed = resumeLocal(store)!;
      assert.deepEqual(resumed.view(), session.view());
      session = resumed;
    }
    forgetLocal(store);
    assert.equal(resumeLocal(store), null);
  }
});

test('a saved game that cannot be read is ignored', () => {
  const good = createGame(names(2), 1, { weather: true });
  const broken: unknown[] = [
    null, 7, 'x', [], {}, { ...good, players: undefined }, { ...good, turn: 9 }, { ...good, events: undefined },
    { ...good, phase: 'jugar' }, { ...good, phase: 'end' }, { ...good, board: [{ x: 0, y: 0 }] },
    { ...good, deck: [{ id: 'flood-1', type: 'flood' }] }, { ...good, weather: { ...good.weather, card: 'hail' } },
  ];
  assert.ok(resumeLocal(memory(JSON.stringify(good))));
  for (const game of broken) assert.equal(resumeLocal(memory(JSON.stringify(game))), null, JSON.stringify(game)?.slice(0, 80));
});

test('slots share one key, keep each other and survive a full or missing storage', () => {
  const data = new Map<string, string>();
  const fake = { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => { data.set(k, v); } };
  Object.defineProperty(globalThis, 'localStorage', { value: fake, configurable: true, writable: true });
  const [settings, game] = [slot<{ count: number }>('settings'), slot<Game>('game')];
  assert.equal(settings.load(), null);

  // As the previous version saved it, everything at once.
  const p = createGame(names(2), 5);
  data.set('monte-que-marcha-2', JSON.stringify({ settings: { count: 2 }, game: p, newsFrom: 0 }));
  assert.deepEqual(resumeLocal()!.view(), viewFor(p, p.turn));
  settings.save({ count: 4 });
  assert.deepEqual(game.load(), p);
  forgetLocal();
  assert.deepEqual([settings.load(), game.load()], [{ count: 4 }, null]);

  data.set('monte-que-marcha-2', '{not json');
  assert.equal(resumeLocal(), null);
  Object.defineProperty(globalThis, 'localStorage', { get() { throw new Error('blocked'); }, configurable: true });
  assert.equal(settings.load(), null);
  settings.save({ count: 2 });
});

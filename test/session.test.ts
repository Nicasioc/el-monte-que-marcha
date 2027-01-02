import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  InvalidMove, boardAfter, createGame, lastMoveEvents, legalMoves, play, viewFor,
} from '../src/rules/index.ts';
import type { Game, Move, PlayerView } from '../src/rules/index.ts';
import { forgetLocal, resumeLocal, startLocal, startSolo } from '../src/session/local.ts';
import type { Session } from '../src/session/session.ts';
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

test('a session plays whole games without showing any secret', async () => {
  for (const count of [2, 4]) {
    for (let seed = 0; seed < 40; seed++) {
      const store = memory();
      const session = startLocal(names(count), store, seed);
      const seen = [session.view()];
      session.onChange((v) => seen.push(v));
      for (let step = 0; session.view().phase !== 'end'; step++) {
        assert.ok(step < 40, 'the game does not end');
        const v = seen.at(-1)!;
        assert.deepEqual(v, session.view());
        // The full game is only in the store: compare it with what the screen got.
        const game = store.load()!;
        assert.equal(v.me, game.turn);
        assert.ok(!('rng' in v) && !(v.weather && 'deck' in v.weather));
        const hidden = game.players.flatMap((j, i) => [...j.deck, ...(i === v.me ? [] : j.hand)]);
        const text = JSON.stringify(v);
        for (const c of hidden) assert.ok(!text.includes(`"id":"${c.id}"`), `${c.id} is visible`);
        v.players.forEach((j, i) => assert.equal(j.team, game.players[i]!.team));
        await session.play(pick(v, seed * 31 + step * 17));
      }
      const last = seen.at(-1)!;
      assert.equal(last.phase, 'end');
      assert.ok(last.result);
    }
  }
});

test('the preview from a view matches the board after playing', () => {
  for (let seed = 0; seed < 15; seed++) {
    let p = createGame(names(seed % 2 ? 2 : 4), seed);
    for (let step = 0; p.phase !== 'end'; step++) {
      const v = viewFor(p, p.turn);
      const before = structuredClone(v);
      assert.deepEqual(legalMoves(v), legalMoves(p));
      for (const move of legalMoves(v)) {
        const { board, events } = play(p, p.turn, move);
        // The preview cannot know which weather comes next.
        const changed = events.slice(p.events.length).flatMap((e) => (e.type === 'weather' ? e.changed : []));
        assert.deepEqual(boardAfter(v, move), board.map((a) => changed.find((c) => c.card.id === a.card.id) ?? a));
      }
      assert.deepEqual(v, before, 'the view does not change');
      const next = play(p, p.turn, pick(v, seed + step * 7));
      assert.deepEqual(lastMoveEvents(next.events), next.events.slice(p.events.length));
      p = next;
    }
  }
});

test('before the first move there is no news', () => {
  assert.deepEqual(createGame(names(2), 1).events, []);
  assert.deepEqual(lastMoveEvents([]), []);
});

test('an illegal move is rejected and the game stays as it was', async () => {
  const store = memory();
  const session = startLocal(names(2), store, 3);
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
  const session = startLocal(names(2), memory(), 3);
  let changes = 0;
  const stop = session.onChange(() => changes++);
  await session.play(pick(session.view(), 0));
  stop();
  await session.play(pick(session.view(), 0));
  assert.equal(changes, 1);
});

test('a closed game continues where it was, and a forgotten one does not come back', async () => {
  const game = createGame(names(4), 9);
  // Earlier versions could be played without weather.
  for (const saved of [game, { ...game, weather: null }]) {
    const store = memory(JSON.stringify(saved));
    let session = resumeLocal(store)!;
    assert.deepEqual(session.view(), viewFor(saved, saved.turn));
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
  const good = createGame(names(2), 1);
  const broken: unknown[] = [
    null, 7, 'x', [], {}, { ...good, players: undefined }, { ...good, turn: 9 }, { ...good, events: undefined },
    { ...good, human: 2 }, { ...good, playsLeft: 0 }, { ...good, phase: 'jugar' }, { ...good, phase: 'end' }, { ...good, board: [{ x: 0, y: 0 }] },
    { ...good, players: good.players.map((j) => ({ ...j, deck: [{ id: 'flood-1', type: 'flood' }] })) },
    // From before each player had a deck.
    { ...good, deck: [], winter: false, players: good.players.map(({ name, team, hand }) => ({ name, team, hand })) }, { ...good, weather: { ...good.weather, card: 'flood' } },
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

test('a 2-player game saved when turns had one card goes on that way', async () => {
  const { playsLeft: _, ...saved } = createGame(names(2), 5);
  const session = resumeLocal(memory(JSON.stringify(saved)))!;
  const turns: number[] = [];
  for (let step = 0; session.view().phase !== 'end'; step++) {
    assert.equal(session.view().playsLeft, null);
    turns.push(session.view().turn);
    await session.play(pick(session.view(), step * 7));
  }
  assert.deepEqual(turns, Array.from({ length: 24 }, (_, i) => (saved.turn + i) % 2));
});

test('a game saved with weathers that no longer exist can be finished', async () => {
  const retired = ['sun', 'rain', 'drought', 'heat', 'wind', 'mud', 'frost', 'winter'];
  for (const card of [null, 'sun', 'rain']) {
    const store = memory();
    startLocal(names(2), store, 5);
    const saved = store.load()!;
    const deck = retired.filter((w) => w !== card);
    const events = card ? [{ type: 'weather', weather: card }] : [];
    store.save({ ...saved, winterIn: 20, weather: { ...saved.weather!, deck, card }, events } as never);
    const session = resumeLocal(store)!;
    const start = session.view();
    assert.equal(start.weather!.card, card === 'sun' ? null : card);
    let moves = 0;
    for (; session.view().phase !== 'end'; moves++) await session.play(pick(session.view(), moves));
    assert.equal(moves, 24);
    assert.ok(session.view().result);
  }
});

/** Waits until the person can play, or the game is over. */
const untilMine = (session: Session) => new Promise<PlayerView>((resolve) => {
  const ready = (v: PlayerView) => v.turn === v.me || v.phase === 'end';
  if (ready(session.view())) return resolve(session.view());
  const stop = session.onChange((v) => {
    if (!ready(v)) return;
    stop();
    resolve(v);
  });
});

test('one person plays whole games against bots, and always sees their own hand', async () => {
  await Promise.all([2, 4, 2, 4].map(async (count, seed) => {
    const store = memory();
    let session = startSolo(count as 2 | 4, store, seed + 20);
    const { me } = session.view();
    assert.ok(!session.shared);
    assert.equal(session.view().players[me]!.name, 'Vos');
    for (let step = 0; ; step++) {
      const v = await untilMine(session);
      assert.equal(v.me, me);
      assert.deepEqual(v.myHand, store.load()!.players[me]!.hand);
      if (v.phase === 'end') break;
      await session.play(pick(v, seed * 31 + step * 17));
      // Closing the page while the bots play: they go on from where they were.
      if (step % 2) session = resumeLocal(store)!;
    }
    assert.equal(session.view().events.filter((e) => 'player' in e).length, 24);
    assert.ok(session.view().result);
  }));
});

test('with 4 players the person has a bot on their team, from any seat', () => {
  const seats = new Set<number>();
  for (let seed = 0; seed < 8; seed++) {
    const { me, players, myTeam } = startSolo(4, memory(), seed).view();
    seats.add(me);
    assert.deepEqual(players.filter((j) => j.team === myTeam).map((j) => j.name).sort(), ['Compañero', 'Vos']);
  }
  assert.equal(seats.size, 4);
});

test('bots do not play for the person, nor in a game that was left', async () => {
  const store = memory();
  let seed = 0;
  const isMine = (v: PlayerView) => v.turn === v.me;
  while (isMine(startSolo(4, store, seed).view())) seed++;
  const session = startSolo(4, store, seed);
  await assert.rejects(session.play({ type: 'discard', card: session.view().myHand[0]!.id }), InvalidMove);
  const stop = session.onChange(() => assert.fail('it was left'));
  stop();
  forgetLocal(store);
  await new Promise((resolve) => setTimeout(resolve, 500));
  assert.equal(store.load(), null);
});

import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { once } from 'node:events';
import type { AddressInfo } from 'node:net';
import { Pool } from 'pg';
import { legalMoves } from '../src/rules/index.ts';
import type { PlayerView } from '../src/rules/index.ts';
import { listen } from '../src/server/local.ts';
import { memoryStore, postgresStore } from '../src/server/store.ts';
import { PUBLISHED } from '../src/session/config.ts';
import { VERSION, newSecret } from '../src/session/protocol.ts';
import type { Reply, Request } from '../src/session/protocol.ts';

/** With TEST_PUBLISHED, the one that is published. Without it, two copies over the same games, because that is how it can run. */
const { DATABASE_URL, TEST_PUBLISHED } = process.env;
const shared = memoryStore();
const servers = TEST_PUBLISHED ? [PUBLISHED, PUBLISHED] : await Promise.all([1, 2].map(async () => {
  const pool = DATABASE_URL ? new Pool({ connectionString: DATABASE_URL }) : null;
  const server = listen(pool ? postgresStore(pool) : shared, 0);
  await once(server, 'listening');
  after(() => { server.close(); pool?.end(); });
  return `ws://localhost:${(server.address() as AddressInfo).port}`;
}));

async function phone(copy: number, hello: { code: string; key?: string; name?: string; count?: 2 | 4; version?: number }) {
  const socket = new WebSocket(servers[copy % 2]!);
  const replies: Reply[] = [];
  let wake = () => {};
  socket.onmessage = ({ data }) => { replies.push(JSON.parse(data)); wake(); };
  await new Promise((resolve) => { socket.onopen = resolve; });
  after(() => socket.close());
  const send = (request: Request) => socket.send(JSON.stringify(request));
  const key = hello.key ?? newSecret();
  send({ type: 'enter', version: VERSION, name: 'Ana', ...hello, key });
  return {
    key, send, replies, socket,
    close: () => socket.close(),
    async until<T extends Reply>(found: (r: Reply) => r is T): Promise<T> {
      for (;;) {
        const reply = replies.findLast(found);
        if (reply) return reply;
        await new Promise<void>((resolve) => { wake = resolve; });
      }
    },
  };
}
type Shown = Reply & { type: 'view'; view: PlayerView };
const isView = (r: Reply): r is Shown => r.type === 'view';
/** A moment is `round-events`. */
const isLater = (a: string, b: string) => {
  const [round, events] = a.split('-').map(Number);
  const [otherRound, otherEvents] = b.split('-').map(Number);
  return round! > otherRound! || (round === otherRound && events! > otherEvents!);
};
const viewAfter = (at: string) => (r: Reply): r is Shown => r.type === 'view' && isLater(r.at, at);
const isRefused = (r: Reply): r is Reply & { type: 'refused' } => r.type === 'refused';

for (const count of [2, 4] as const) {
  test(`${count} phones play a whole game, each one seeing only its part, and then another`, { timeout: 60000 }, async () => {
    const code = newSecret();
    const phones = [await phone(0, { code, count, name: 'P0' })];
    await phones[0]!.until((r): r is Reply => r.type === 'waiting');
    for (let i = 1; i < count; i++) {
      phones.push(await phone(i, { code, name: `P${i}` }));
      await phones[i]!.until((r): r is Reply => r.type === 'waiting' || r.type === 'view');
    }
    let shown = await phones[0]!.until(isView);
    assert.deepEqual(shown.view.players.map((p) => p.name), phones.map((_, i) => `P${i}`));
    while (shown.view.phase === 'play') {
      const { turn } = shown.view;
      const at = shown.at;
      const own = await phones[turn]!.until((r): r is Shown => r.type === 'view' && r.at === at);
      assert.equal(own.view.me, turn);
      const move = legalMoves(own.view)[0]!;
      // Sent twice, as after a cut: it is played once.
      phones[turn]!.send({ type: 'play', move, at });
      phones[turn]!.send({ type: 'play', move, at });
      shown = await phones[0]!.until(viewAfter(at));
    }
    assert.equal(shown.view.events.filter((e) => 'player' in e).length, 24);
    phones.forEach((p) => p.send({ type: 'again' }));
    const end = shown.at;
    const next = await phones[1]!.until(viewAfter(end));
    assert.equal(next.view.phase, 'play');
  });
}

test('a player who comes back has the same seat, and nobody else fits', { timeout: 20000 }, async () => {
  const code = newSecret();
  const ana = await phone(0, { code, count: 2 });
  await ana.until((r): r is Reply => r.type === 'waiting');
  const beto = await phone(1, { code });
  const before = await beto.until(isView);
  beto.close();
  const again = await phone(0, { code, key: beto.key });
  assert.deepEqual(await again.until(isView), before);
  again.replies.length = 0;
  again.send({ type: 'look' });
  assert.deepEqual(await again.until(isView), before);
  assert.equal((await (await phone(1, { code })).until(isRefused)).reason, 'full');
});

test('a move out of turn or with a card of someone else changes nothing', { timeout: 20000 }, async () => {
  const code = newSecret();
  const phones = [await phone(0, { code, count: 2 })];
  await phones[0]!.until((r): r is Reply => r.type === 'waiting');
  phones.push(await phone(1, { code }));
  const views = await Promise.all(phones.map((p) => p.until(isView)));
  const { turn } = views[0]!.view;
  const move = legalMoves(views[turn]!.view)[0]!;
  const other = phones[1 - turn]!;
  other.send({ type: 'play', move, at: views[0]!.at });
  assert.equal((await other.until(isRefused)).reason, 'illegal');
  assert.equal((await other.until(isView)).at, views[0]!.at);
});

test('links to nothing and older phones are refused', { timeout: 20000 }, async () => {
  assert.equal((await (await phone(0, { code: newSecret() })).until(isRefused)).reason, 'missing');
  assert.equal((await (await phone(0, { code: newSecret(), count: 2, version: VERSION - 1 })).until(isRefused)).reason, 'version');
});

test('a name cannot hide characters nor break the game', { timeout: 20000 }, async () => {
  const names: [string, string][] = [['\u202eana\u0000', 'ana'], ['12345678901😀x', '12345678901😀'], ['<b>x</b>', '<b>x</b>'], [' \u200b ', 'Jugador 1']];
  for (const [name, clean] of names) {
    const waiting = await (await phone(0, { code: newSecret(), count: 2, name }))
      .until((r): r is Reply & { type: 'waiting' } => r.type === 'waiting');
    assert.deepEqual(waiting.names, [clean]);
  }
});

test('messages that make no sense close the connection, and the game goes on', { timeout: 20000 }, async () => {
  const code = newSecret();
  const ana = await phone(0, { code, count: 2 });
  await ana.until((r): r is Reply => r.type === 'waiting');
  const beto = await phone(1, { code });
  const { at } = await beto.until(isView);
  const odd = [
    'null', '7', '[]', '{', '{"type":"play"}', JSON.stringify({ type: 'enter', version: VERSION, code: "' or 1=1 --", key: newSecret() }),
    JSON.stringify({ type: 'enter', version: VERSION, code: { $ne: 1 }, key: newSecret() }), 'x'.repeat(5000),
  ];
  for (const message of odd) {
    const socket = new WebSocket(servers[0]!);
    await once(socket, 'open');
    socket.send(message);
    await once(socket, 'close');
  }
  // From inside a game, moves that are not moves are only refused.
  for (const move of [null, {}, { type: '__proto__', card: 'x' }, { type: 'tree', card: 'constructor', x: '0', y: 0 }]) {
    for (const player of [ana, beto]) {
      player.replies.length = 0;
      player.send({ type: 'play', move: move as never, at });
      assert.equal((await player.until(isRefused)).reason, 'illegal');
      assert.equal((await player.until(isView)).at, at);
    }
  }
});

test('a connection that sends without stopping is closed', { timeout: 20000 }, async () => {
  const code = newSecret();
  const ana = await phone(0, { code, count: 2 });
  await ana.until((r): r is Reply => r.type === 'waiting');
  const closed = once(ana.socket, 'close');
  for (let i = 0; i < 200; i++) ana.send({ type: 'again' });
  await closed;
  assert.equal((await (await phone(1, { code, key: ana.key })).until((r): r is Reply => r.type === 'waiting')).type, 'waiting');
});

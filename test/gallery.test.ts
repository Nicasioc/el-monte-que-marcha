import assert from 'node:assert/strict';
import { readdirSync } from 'node:fs';
import { after, test } from 'node:test';
import { createServer } from 'vite';
import { createGame } from '../src/rules/index.ts';

// The drawings are loaded by Vite, so the page has to be too.
const server = await createServer({ logLevel: 'error', server: { middlewareMode: true, ws: false }, appType: 'custom' });
after(() => server.close());
const { page, SIZES } = await server.ssrLoadModule('/src/gallery/page.ts') as typeof import('../src/gallery/page.ts');
const { cardArt, weatherArt } = await server.ssrLoadModule('/src/web/cards.ts') as typeof import('../src/web/cards.ts');

const files = readdirSync(new URL('../src/web/cards', import.meta.url)).map((f) => f.replace(/\.svg$/, ''));
const drawings = (html: string) => [...html.matchAll(/href="#card-([^"]+)"/g)].map((m) => m[1]!);
const shown = SIZES.map((size) => {
  const parts = page().split('<div class="size s').slice(1);
  return new Set(parts.filter((p) => p.startsWith(`${size}"`)).flatMap(drawings));
});

test('the gallery shows every drawing at every size', () => {
  assert.ok(files.length > 0);
  for (const [i, size] of SIZES.entries()) {
    assert.deepEqual(files.filter((f) => !shown[i]!.has(f)), [], `missing at ${size} pixels`);
  }
});

test('the gallery shows every card in the game, and each one has a drawing', () => {
  const game = createGame(['A', 'B'], 1);
  const weather = createGame(['A', 'B'], 1, { weather: true }).weather!;
  const cards = [...game.deck, ...game.players.flatMap((p) => p.hand)].flatMap((c) => c.type === 'winter' ? [] : [c]);
  const needed = new Set([...cards.map((c) => cardArt(c)), ...weather.deck.map(weatherArt)].flatMap(drawings));
  for (const name of needed) {
    assert.ok(files.includes(name), `${name} has no drawing`);
    assert.ok(shown.every((s) => s.has(name)), `${name} is not in the gallery`);
  }
});

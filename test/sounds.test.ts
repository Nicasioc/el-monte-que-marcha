import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { test } from 'node:test';

const folder = new URL('../src/web/sounds/', import.meta.url);
const files = readdirSync(folder).filter((f) => f.endsWith('.mp3')).map((f) => f.slice(0, -'.mp3'.length)).sort();

test('every sound the game plays has a file, and the other way round', () => {
  const code = readFileSync(new URL('../src/web/sound.ts', import.meta.url), 'utf8');
  const types = readFileSync(new URL('../src/rules/types.ts', import.meta.url), 'utf8');
  const names = (text: string, from: string) => {
    const start = text.indexOf(from);
    assert.notEqual(start, -1);
    return [...text.slice(start, text.indexOf(';', start)).matchAll(/'(\w+)'/g)].map((m) => m[1]!);
  };
  assert.deepEqual([...names(code, 'export type Sound ='), ...names(types, 'export type Weather ='), 'music'].sort(), files);
});

test('every sound says where it comes from', () => {
  const sources = readFileSync(new URL('SOURCES.md', folder), 'utf8');
  for (const name of files) assert.ok(sources.includes(`\`${name}\``), name);
});

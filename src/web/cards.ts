// The cards are the SVG files in the `cards` folder. To change a drawing, just replace its file.
import type { Tree, Card, Weather, Team } from '../rules/index.ts';

const files = import.meta.glob<string>('./cards/*.svg', { query: '?raw', import: 'default', eager: true });

/** Each drawing is in the page once and reused through <use>. */
export const definitions = `<svg width="0" height="0" style="position:absolute" aria-hidden="true"><defs>${
  Object.entries(files).map(([path, text]) => {
    const name = path.slice(path.lastIndexOf('/') + 1, -'.svg'.length);
    const inner = text.slice(text.indexOf('>', text.indexOf('<svg')) + 1, text.lastIndexOf('</svg>'));
    return `<symbol id="card-${name}" viewBox="0 0 100 100">${inner}</symbol>`;
  }).join('')
}</defs></svg>`;

const use = (name: string, x = 0, y = 0, side = 100) =>
  `<use href="#card-${name}" x="${x}" y="${y}" width="${side}" height="${side}"/>`;

const treeName = (team: Team, value: number) => `${team === 'native' ? 'native' : 'exotic'}-${value}`;

export const cardArt = (c: Card): string =>
  use(c.type === 'tree' ? treeName(c.team, c.value) : c.type);

/** A tree on the board, with its tokens laid out from the bottom right corner. */
export function treeArt(a: Tree): string {
  const card = use(treeName(a.card.team, a.card.value));
  if (a.burnt) {
    return `${card}<rect width="100" height="100" fill="#2a1d17" opacity=".62"/>${use('token-fire', 24, 24, 52)}`;
  }
  const tokens = [...Array<string>(a.waterings).fill('token-water'), ...Array<string>(a.pests).fill('token-pest')];
  // When there are many they overlap, to stay inside the card.
  const step = Math.min(28, 56 / Math.max(1, tokens.length - 1));
  return card + tokens.map((f, i) => use(f, 58 - i * step, 58, 40)).reverse().join('');
}

export const cardBack = use('back');
export const winterArt = use('winter');
export const weatherArt = (c: Weather): string => use(c === 'winter' ? c : `weather-${c}`);
export const teamCardArt = (e: Team): string => use(e === 'native' ? 'team-native' : 'team-exotic');

export const svg = (art: string): string => `<svg viewBox="0 0 100 100" aria-hidden="true">${art}</svg>`;

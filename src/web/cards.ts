// The cards are the SVG files in the `cards` folder. To change a drawing, just replace its file.
import { CONFIG, strength } from '../rules/index.ts';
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

/** A small label against the right edge of a card. */
const chip = (kind: string, text: string, y: number, height: number) => {
  const width = height * (text.length > 2 ? 1.55 : 1.15);
  return `<g class="chip ${kind}"><rect x="${97 - width}" y="${y}" width="${width}" height="${height}" rx="${height / 2}"/><text x="${97 - width / 2}" y="${y + height * 0.76}" font-size="${height * 0.75}">${text}</text></g>`;
};

/** A tree on the board. Its tokens read as a sum: what water adds, what pest takes and what the tree is worth now. */
export function treeArt(a: Tree): string {
  const card = use(treeName(a.card.team, a.card.value));
  if (a.burnt) {
    return `${card}<rect width="100" height="100" fill="#2a1d17" opacity=".62"/>${use('token-fire', 24, 24, 52)}`;
  }
  const { waterPoints, pestPoints } = CONFIG;
  const chips: [kind: string, text: string][] = [];
  if (a.pests) chips.push(['pest', `−${a.pests * pestPoints}`]);
  if (a.waterings) chips.push(['water', `+${a.waterings * waterPoints}`]);
  if (chips.length === 0) return card;
  return card + chips.map(([kind, text], i) => chip(kind, text, 29 - i * 27, 28)).join('')
    + chip('total', `=${strength(a)}`, 56, 41);
}

export const cardBack = use('back');
export const winterArt = use('winter');
export const weatherArt = (c: Weather): string => use(c === 'winter' ? c : `weather-${c}`);
export const teamCardArt = (e: Team): string => use(e === 'native' ? 'team-native' : 'team-exotic');

export const svg = (art: string): string => `<svg viewBox="0 0 100 100" aria-hidden="true">${art}</svg>`;

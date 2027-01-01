// The cards are the SVG files in the `cards` folder. To change a drawing, just replace its file.
import { CONFIG, strength } from '../rules/index.ts';
import type { ActionCard, Tree, Card, Weather, Team } from '../rules/index.ts';
import { CELL } from './board.ts';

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

/** What a card adds or takes, when the weather makes it different from what its drawing says. */
function boost(c: Card, weather?: Weather | null): { kind: 'water' | 'pest'; text: string } | null {
  if (c.type === 'water' && weather === 'rain') return { kind: 'water', text: '+2' };
  if (c.type === 'pest' && weather === 'heat') return { kind: 'pest', text: '−2' };
  if (c.type === 'tree' && weather === 'spring') return { kind: 'water', text: '+1' };
  if (c.type === 'tree' && weather === 'frost') return { kind: 'pest', text: '−1' };
  return null;
}

/** A card as drawn, except for its number when the weather changes it. */
export const cardArt = (c: Card, weather?: Weather | null): string => {
  const extra = boost(c, weather);
  return use(c.type === 'tree' ? treeName(c.team, c.value) : c.type)
    + (extra ? `<g class="chip ${extra.kind}"><circle cx="79" cy="79" r="18"/><text x="79" y="86" font-size="21">${extra.text}</text></g>` : '');
};

/** A small label against the right edge of a card. The text fills it, so that it can be read on a small board. */
const chip = (kind: string, text: string, y: number, height: number) => {
  const width = height * (text.length > 2 ? 1.75 : 1.3);
  return `<g class="chip ${kind}"><rect x="${98 - width}" y="${y}" width="${width}" height="${height}" rx="${height / 2}"/><text x="${98 - width / 2}" y="${y + height * 0.81}" font-size="${height * 0.92}">${text}</text></g>`;
};

/** Darkens a burnt tree, less over the number in the corner: a circle for the natives and a house for the exotics. */
const CORNER: Record<Team, string> = {
  native: 'M2 19a17 17 0 1 0 34 0a17 17 0 1 0 -34 0Z',
  exotic: 'M3 16L19 2L35 16V36H3Z',
};
const scorch = (team: Team) => `<path fill-rule="evenodd" d="M0 0H100V100H0Z${CORNER[team]}" fill="#2a1d17" opacity=".62"/><path d="${CORNER[team]}" fill="#2a1d17" opacity=".25"/>`;

/** A tree on the board. Its tokens read as a sum: what water adds, what pest takes and what the tree is worth now. */
export function treeArt(a: Tree): string {
  const card = use(treeName(a.card.team, a.card.value));
  if (a.burnt) {
    return `${card}${scorch(a.card.team)}${use('token-fire', 36, 36, 52)}`;
  }
  const { waterPoints, pestPoints } = CONFIG;
  const chips: [kind: string, text: string][] = [];
  if (a.pests) chips.push(['pest', `−${a.pests * pestPoints}`]);
  if (a.waterings) chips.push(['water', `+${a.waterings * waterPoints}`]);
  if (chips.length === 0) return card;
  return card + chips.map(([kind, text], i) => chip(kind, text, 32.5 - i * 30.5, 30)).join('')
    + chip('total', `=${strength(a)}`, 63, 35);
}

export const cardBack = use('back');
export const weatherArt = (c: Weather): string => use(`weather-${c}`);
export const teamCardArt = (e: Team): string => use(e === 'native' ? 'team-native' : 'team-exotic');

export const svg = (art: string): string => `<svg viewBox="0 0 100 100" aria-hidden="true">${art}</svg>`;

/** How a tree on the board looks at a given moment. */
export type TreeState = { eligible?: boolean; chosen?: boolean; planned?: boolean; faded?: boolean };

/** A tree in its place on the board. Its frame runs along the edge, clear of the number and the tokens. It can be tapped when it is eligible. */
export function boardTree(a: Tree, state: TreeState = {}): string {
  const cls = ['card', state.eligible && 'eligible', state.chosen && 'chosen', state.planned && 'planned', state.faded && 'faded']
    .filter(Boolean).join(' ');
  const label = `${a.card.team === 'native' ? 'Nativo' : 'Exótico'}, fuerza ${strength(a)}${a.burnt ? ', quemado' : ''}`;
  const button = state.eligible ? ` data-target="${a.card.id}" role="button" tabindex="0"` : ' role="img"';
  return `<g data-tree="${a.card.id}" transform="translate(${a.x * CELL} ${a.y * CELL}) scale(1.006)"><g class="${cls}"${button} aria-label="${label}">
      ${treeArt(a)}<rect class="ring backing" x="-1" y="-1" width="102" height="102" rx="4"/><rect class="ring" x="-1" y="-1" width="102" height="102" rx="4"/></g></g>`;
}

/** A free spot where a tree can be planted. */
export const boardSpot = ({ x, y }: { x: number; y: number }): string =>
  `<g class="spot" data-target="${x},${y}" role="button" tabindex="0" aria-label="Lugar libre, columna ${x}, fila ${y}" transform="translate(${x * CELL} ${y * CELL})"><rect x="8" y="8" width="84" height="84" rx="6"/><path d="M50 38V62M38 50H62"/></g>`;

/**
 * What a chosen card is about to do to a tree, clear of its number and its tokens. A transplant is marked between its
 * two trees.
 */
export function planMark(type: ActionCard['type'], a: { x: number; y: number }, b = a, text = ''): string {
  const between = type === 'transplant';
  const [x, y] = between ? [(a.x + b.x) / 2 + 0.5, (a.y + b.y) / 2 + 0.5] : [a.x + 0.28, a.y + 0.68];
  const inside = {
    water: `<circle r="23"/><text y="10" font-size="30">${text}</text>`,
    pest: `<circle r="23"/><text y="10" font-size="30">${text}</text>`,
    fire: use('token-fire', -24, -24, 48),
    transplant: `<circle r="25"/><path transform="rotate(${a.x === b.x ? 90 : 0})" d="M-14 -7H13M6 -14L13 -7L6 0M14 7H-13M-6 0L-13 7L-6 14"/>`,
  }[type];
  return `<g class="chip plan ${type}" transform="translate(${x * CELL} ${y * CELL})">${inside}</g>`;
}

const CARD_NAME: Record<Card['type'], string> = {
  tree: 'Árbol', water: 'Riego', pest: 'Plaga', transplant: 'Trasplante', fire: 'Incendio',
};
/** Cards that are useless in the current weather. */
const isDisabled = (c: Card, weather?: Weather | null) =>
  (c.type === 'water' && weather === 'drought') || (c.type === 'transplant' && weather === 'mud');

/** A card in the hand, with its name. */
export const handCard = (c: Card, selected: boolean, weather?: Weather | null): string => {
  const extra = boost(c, weather)?.text ?? '';
  const name = c.type === 'tree'
    ? `${c.team === 'native' ? 'Nativo' : 'Exótico'}<span class="sr-only"> de ${c.value}</span>` : CARD_NAME[c.type];
  return `<button type="button" data-card="${c.id}" aria-pressed="${selected}"${isDisabled(c, weather) ? ' class="disabled"' : ''}>${svg(cardArt(c, weather))}<span>${`${name} ${extra}`.trim()}</span></button>`;
};

// The cards are the SVG files in the `cards` folder. To change a drawing, just replace its file.
import { TEAMS, actionPoints, computeResult, strength } from '../rules/index.ts';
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

/** What a card adds or takes now. For water and pest it covers the number of the drawing. */
function points(c: Card, weather?: Weather | null): { kind: 'water' | 'pest'; text: string } | null {
  if (c.type === 'water') return { kind: 'water', text: `+${actionPoints('water', weather)}` };
  if (c.type === 'pest') return { kind: 'pest', text: `−${actionPoints('pest', weather)}` };
  if (c.type === 'tree' && weather === 'spring') return { kind: 'water', text: '+1' };
  if (c.type === 'tree' && weather === 'frost') return { kind: 'pest', text: '−1' };
  return null;
}

/** A card as drawn, with what it adds or takes now. */
export const cardArt = (c: Card, weather?: Weather | null): string => {
  const extra = points(c, weather);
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
  const chips: [kind: string, text: string][] = [];
  if (a.pests) chips.push(['pest', `−${a.pests}`]);
  if (a.waterings) chips.push(['water', `+${a.waterings}`]);
  if (chips.length === 0) return card;
  return card + chips.map(([kind, text], i) => chip(kind, text, 32.5 - i * 30.5, 30)).join('')
    + chip('total', `=${strength(a)}`, 63, 35);
}

export const cardBack = use('back');
export const weatherArt = (c: Weather): string => use(`weather-${c}`);
export const teamCardArt = (e: Team): string => use(e === 'native' ? 'team-native' : 'team-exotic');

export const svg = (art: string): string => `<svg viewBox="0 0 100 100" aria-hidden="true">${art}</svg>`;

/** How a tree on the board looks at a given moment. */
export type TreeState = { eligible?: boolean; planned?: boolean; faded?: boolean };

/** A tree in its place on the board. It can be tapped when it is eligible, and only then does it take the keyboard. */
export function boardTree(a: Tree, state: TreeState = {}): string {
  const cls = ['card', state.eligible && 'eligible', state.planned && 'planned', state.faded && 'faded']
    .filter(Boolean).join(' ');
  const label = `${a.card.team === 'native' ? 'Nativo' : 'Exótico'}, fuerza ${strength(a)}${a.burnt ? ', quemado' : ''}`;
  const button = state.eligible ? ` data-target="${a.card.id}" role="button" tabindex="0"` : ' role="img"';
  return `<g data-tree="${a.card.id}" transform="translate(${a.x * CELL} ${a.y * CELL}) scale(1.006)"><g class="${cls}"${button} aria-label="${label}">
      ${treeArt(a)}<rect class="ring" x="3" y="3" width="94" height="94" rx="4"/></g></g>`;
}

/** The shadow of a tree on the ground. They go under all the trees, so that it only shows at the edge of the forest. */
export const treeShadow = ({ x, y }: { x: number; y: number }): string =>
  `<rect class="shadow" x="${x * CELL}" y="${y * CELL}" width="${CELL}" height="${CELL}"/>`;

/** A free spot where a tree can be planted. */
export const boardSpot = ({ x, y }: { x: number; y: number }): string =>
  `<g class="spot" data-target="${x},${y}" role="button" tabindex="0" aria-label="Lugar libre, columna ${x}, fila ${y}" transform="translate(${x * CELL} ${y * CELL})"><rect x="8" y="8" width="84" height="84" rx="6"/><path d="M50 38V62M38 50H62"/></g>`;

/**
 * What a chosen card is about to do to a tree. Its edge is dashed, like everything that is not confirmed, so that it does
 * not look like a token. A transplant is marked between its two trees, or on the first one while the other is missing.
 */
export function planMark(type: ActionCard['type'], a: { x: number; y: number }, b = a, text = ''): string {
  const between = a !== b;
  const [x, y] = between ? [(a.x + b.x) / 2 + 0.5, (a.y + b.y) / 2 + 0.5] : [a.x + 0.3, a.y + 0.66];
  const inside = {
    water: `<circle r="24"/><text y="10" font-size="28">${text}</text>`,
    pest: `<circle r="24"/><text y="10" font-size="28">${text}</text>`,
    fire: `<circle r="24"/><path transform="translate(-19.7 -21.1) scale(.394)" d="M52 10C56 28 78 36 78 62C78 80 66 90 50 90C34 90 22 80 22 63C22 50 30 44 33 32C38 38 40 42 41 46C48 38 53 26 52 10Z"/>`,
    transplant: `<circle r="24"/><path transform="rotate(${between && a.x === b.x ? 90 : 0})" d="M-14 -7H13M6 -14L13 -7L6 0M14 7H-13M-6 0L-13 7L-6 14"/>`,
  }[type];
  return `<g class="chip plan ${type}" transform="translate(${x * CELL} ${y * CELL})">${inside}</g>`;
}

const CARD_NAME: Record<Card['type'], string> = {
  tree: 'Árbol', water: 'Riego', pest: 'Plaga', transplant: 'Trasplante', fire: 'Incendio',
};
/** Cards that are useless in the current weather. */
const isDisabled = (c: Card, weather?: Weather | null) =>
  (c.type === 'water' && weather === 'drought') || (c.type === 'transplant' && weather === 'mud');

/** A card in the hand. Only the actions show their name: a tree and the points are in the drawing, and are still read aloud. */
export const handCard = (c: Card, selected: boolean, weather?: Weather | null): string => {
  const extra = points(c, weather)?.text ?? '';
  const name = c.type === 'tree'
    ? `<span class="sr-only">${c.team === 'native' ? 'Nativo' : 'Exótico'} de ${c.value}</span>` : CARD_NAME[c.type];
  return `<button type="button" data-card="${c.id}" aria-pressed="${selected}"${isDisabled(c, weather) ? ' class="disabled"' : ''}>${svg(cardArt(c, weather))}<span>${name}${extra && `<span class="sr-only"> ${extra}</span>`}</span></button>`;
};

/** The line around the forest that counts for a team, with its points on the top edge unless they are null. */
function forestOutline(team: Team, trees: Tree[], points: number | null, all: Tree[] = trees): string {
  const occupied = (t: Tree) => all.some((a) => a.x === t.x && a.y === t.y - 1);
  if (trees.length === 0) return '';
  const has = (x: number, y: number) => trees.some((a) => a.x === x && a.y === y);
  const i = 3;
  const lines = trees.flatMap(({ x, y }) => {
    const [l, t, r, b] = [x * CELL, y * CELL, (x + 1) * CELL, (y + 1) * CELL];
    const [L, R, T, B] = [has(x - 1, y), has(x + 1, y), has(x, y - 1), has(x, y + 1)];
    const [x0, x1, y0, y1] = [L ? l : l + i, R ? r : r - i, T ? t : t + i, B ? b : b - i];
    const corner = (dx: number, dy: number, cx: number, cy: number) =>
      has(x + dx, y) && has(x, y + dy) && !has(x + dx, y + dy) ? `M${cx} ${cy + -dy * i}H${cx - dx * i}V${cy}` : '';
    return [
      !T && `M${x0} ${t + i}H${x1}`, !B && `M${x0} ${b - i}H${x1}`, !L && `M${l + i} ${y0}V${y1}`, !R && `M${r - i} ${y0}V${y1}`,
      corner(-1, -1, l, t), corner(1, -1, r, t), corner(-1, 1, l, b), corner(1, 1, r, b),
    ].filter(Boolean);
  }).join('');
  const top = trees.toSorted((a, b) => Number(occupied(a)) - Number(occupied(b)) || a.y - b.y || a.x - b.x)[0]!;
  const [cx, cy] = [(top.x + 0.5) * CELL, top.y * CELL];
  return `<g class="forest ${team}" aria-hidden="true"><path class="casing" d="${lines}"/><path d="${lines}"/>${points === null ? '' : `<rect x="${cx - 27}" y="${cy - 31}" width="54" height="38" rx="19"/><text x="${cx}" y="${cy - 1}" font-size="32">${points}</text>`}</g>`;
}

/** The lines around the forests that count on a board. */
export function outlines(trees: Tree[], withPoints = true): string {
  const { forests } = computeResult(trees);
  return TEAMS.map((t) =>
    forestOutline(t, trees.filter((a) => forests[t].trees.includes(a.card.id)), withPoints ? forests[t].points : null, trees)).join('');
}

/**
 * Every card and every state it can be in, to review the drawings without playing until each case comes up.
 * It uses the game's own drawing code: nothing here says how a card looks.
 */
import { CONFIG, TEAMS, freeSpots } from '../rules/index.ts';
import type { ActionCard, Card, Team, Tree, TreeCard, Weather } from '../rules/index.ts';
import { boardSpot, boardTree, cardArt, cardBack, handCard, planMark, svg, teamCardArt, weatherArt } from '../web/cards.ts';
import type { TreeState } from '../web/cards.ts';
import type { Bounds } from '../web/board.ts';

/** In pixels. The smallest is close to a large board seen whole on a phone. */
export const SIZES = [120, 60, 35];

const treeCard = (team: Team, value: number, id = `${team}-${value}`): TreeCard => ({ id, type: 'tree', team, value });
const action = (type: ActionCard['type']): ActionCard => ({ id: type, type });
const tree = (team: Team, value: number, tokens: Partial<Tree> = {}): Tree =>
  ({ card: treeCard(team, value), x: 0, y: 0, waterings: 0, pests: 0, burnt: false, ...tokens });

/** One drawing at every size. */
const tile = (label: string, art: string, note = '') =>
  `<figure class="tile"><figcaption>${label}${note && ` <mark>${note}</mark>`}</figcaption>${
    SIZES.map((size) => `<div class="size s${size}">${art}</div>`).join('')}</figure>`;
const section = (id: string, title: string, content: string) =>
  `<section id="${id}"><h2>${title}</h2>${content}</section>`;
const tiles = (list: string[], kind = '') => `<div class="tiles ${kind}">${list.join('')}</div>`;

const TEAM: Record<Team, string> = { native: 'Native', exotic: 'Exotic' };

// Records, so that a new type of card or weather does not compile until it is here.
const ACTIONS: Record<ActionCard['type'], string> = { water: 'Water', pest: 'Pest', transplant: 'Transplant', fire: 'Fire' };
const WEATHER: Record<Weather, string> = {
  rain: 'Rain', drought: 'Drought', heat: 'Heat', mud: 'Mud', spring: 'Spring', frost: 'Frost',
  hail: 'Hail', dew: 'Dew', regrowth: 'Regrowth',
};

const TOKENS: [label: string, tree: Tree][] = [
  ['1 watering', tree('native', 3, { waterings: 2 })],
  ['1 watering', tree('exotic', 3, { waterings: 2 })],
  ['3 waterings', tree('native', 5, { waterings: 6 })],
  ['3 with rain, two digits', tree('exotic', 5, { waterings: 9 })],
  ['1 pest', tree('native', 2, { pests: 2 })],
  ['1 pest', tree('exotic', 3, { pests: 2 })],
  ['Planted in frost', tree('native', 4, { pests: 1 })],
  ['3 pests, worth 0', tree('exotic', 1, { pests: 6 })],
  ['1 watering, 1 pest', tree('native', 1, { waterings: 2, pests: 2 })],
  ['2 waterings, 1 pest', tree('exotic', 4, { waterings: 4, pests: 2 })],
  ['3 of each', tree('native', 5, { waterings: 6, pests: 6 })],
  ['Rain and heat, 3 of each', tree('exotic', 5, { waterings: 9, pests: 9 })],
  ['Burnt', tree('native', 5, { burnt: true })],
  ['Burnt', tree('exotic', 5, { burnt: true })],
  ['Burnt, with tokens', tree('native', 1, { burnt: true, waterings: 2, pests: 1 })],
  ['Burnt, with tokens', tree('exotic', 1, { burnt: true, waterings: 2, pests: 1 })],
];

const tokens = { waterings: 2, pests: 1 };
const HERE = { x: 0, y: 0 };
const BOARD: [label: string, tree: Tree, state: TreeState][] = [
  ['Available to tap', tree('native', 2), { eligible: true }],
  ['Available to tap', tree('exotic', 2), { eligible: true }],
  ['Available, with tokens', tree('native', 4, tokens), { eligible: true }],
  ['Available, burnt', tree('exotic', 4, { burnt: true }), { eligible: true }],
  ['Selected', tree('native', 2), { chosen: true }],
  ['Selected', tree('exotic', 2), { chosen: true }],
  ['Selected, with tokens', tree('native', 4, tokens), { eligible: true, chosen: true }],
  ['Selected, burnt', tree('exotic', 4, { burnt: true }), { eligible: true, chosen: true }],
  ['About to be planted', tree('native', 3), { chosen: true, planned: true }],
  ['About to be planted', tree('exotic', 3), { chosen: true, planned: true }],
  ['Faded at the end', tree('native', 4), { faded: true }],
  ['Faded at the end', tree('exotic', 4), { faded: true }],
  ['Faded, with tokens', tree('native', 4, tokens), { faded: true }],
  ['Faded, burnt', tree('exotic', 4, { burnt: true }), { faded: true }],
];

const PLANS: [label: string, tree: Tree, mark: string][] = [
  ['About to be watered', tree('native', 4, tokens), planMark('water', HERE, HERE, '+2')],
  ['About to get a pest', tree('exotic', 4, tokens), planMark('pest', HERE, HERE, '−2')],
  ['About to burn', tree('native', 5), planMark('fire', HERE)],
  ['About to move', tree('exotic', 5), planMark('transplant', HERE)],
];

const HAND: [label: string, card: Card, selected: boolean, weather?: Weather][] = [
  ['In the hand', treeCard('native', 3), false],
  ['Selected', treeCard('exotic', 3), true],
  ['Water, no effect in drought', action('water'), false, 'drought'],
  ['The same, selected', action('water'), true, 'drought'],
  ['Transplant, no effect in mud', action('transplant'), false, 'mud'],
  ['Water with rain', action('water'), false, 'rain'],
  ['Pest with heat', action('pest'), false, 'heat'],
  ['Tree in spring', treeCard('native', 5), false, 'spring'],
  ['Tree in frost', treeCard('exotic', 5), false, 'frost'],
];

/** More trees than a game has, on a board 11 wide. */
const PLAN = [
  '. . . N3 N1 E2 . . . . .',
  'N2 N5 N4 N4 E5 E1 E3 E4 . . .',
  '. . N1 . E3 N3 N5 E5 E4 E1 E2',
  '. . . . . N2 . . . . .',
];
const PLAYED: Record<string, Partial<Tree>> = {
  '1,1': { waterings: 3 }, '3,1': { waterings: 1, pests: 1 }, '4,1': { burnt: true }, '6,1': { pests: 2 },
  '6,2': { burnt: true, waterings: 1 }, '7,2': { waterings: 2, pests: 1 }, '10,2': { pests: 1 },
};
const planted: Tree[] = PLAN.flatMap((row, y) => row.split(' ').flatMap((spot, x) => spot === '.' ? [] : [{
  ...tree(spot[0] === 'N' ? 'native' : 'exotic', Number(spot[1]), PLAYED[`${x},${y}`]),
  x, y,
}]));

const WATERED = planted[4];

/** The boards that `main.ts` puts inside each `.field`, with the same margin around them as in the game. */
export const boards: Record<string, { label: string; content: string }> = {
  resting: { label: 'Nothing selected', content: planted.map((a) => boardTree(a)).join('') },
  watering: {
    label: 'Choosing a tree to water',
    // The chosen one goes last, like in the game.
    content: planted.toSorted((a, b) => Number(a === WATERED) - Number(b === WATERED))
      .map((a) => boardTree(a, { eligible: true, chosen: a === WATERED })).join(''),
  },
  planting: {
    label: 'Choosing where to plant',
    content: freeSpots(planted).map(boardSpot).join('') + planted.map((a) => boardTree(a)).join(''),
  },
};
export const boardBounds: Bounds = { x0: -1, y0: -1, x1: 11, y1: PLAN.length };

export const page = (): string => `<h1>Card gallery</h1>
  <p>Every drawing at ${SIZES.join(', ')} pixels, made with the game’s own code.</p>
  ${section('trees', 'Trees', tiles(TEAMS.flatMap((team) =>
    [...new Set(CONFIG.values)].map((value) => tile(`${TEAM[team]} ${value}`, svg(cardArt(treeCard(team, value))))))))}
  ${section('cards', 'Other cards', tiles([
    ...Object.entries(ACTIONS).map(([type, name]) => tile(name, svg(cardArt(action(type as ActionCard['type']))))),
    tile('Back', svg(cardBack)),
    ...TEAMS.map((team) => tile(`${TEAM[team]} team`, svg(teamCardArt(team)))),
  ]))}
  ${section('weather', 'Weather', tiles(Object.entries(WEATHER).map(([type, name]) =>
    tile(name, svg(weatherArt(type as Weather)), 'provisional'))))}
  ${section('tokens', 'Trees with tokens and burnt', tiles(TOKENS.map(([label, a]) => tile(label, svg(boardTree(a))))))}
  ${section('board-states', 'Trees during play', tiles([
    ...BOARD.map(([label, a, state]) => tile(label, svg(boardTree(a, state)))),
    ...PLANS.map(([label, a, mark]) => tile(label, svg(boardTree(a, { eligible: true, chosen: true }) + mark))),
    tile('Free spot', svg(boardSpot({ x: 0, y: 0 }))),
  ], 'framed'))}
  ${section('hand-states', 'Cards in the hand', tiles(HAND.map(([label, c, selected, weather]) =>
    tile(label, `<div class="cards" style="--n:1">${handCard(c, selected, weather)}</div>`)), 'wide'))}
  ${section('boards', 'A board 11 trees wide, seen whole', Object.entries(boards).map(([name, { label }]) =>
    `<div class="field" data-board="${name}"><p class="notice">${label}</p></div>`).join(''))}`;

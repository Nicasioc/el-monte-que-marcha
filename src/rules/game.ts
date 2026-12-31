import { shuffle, nextRandom } from './random.ts';
import { CONFIG } from './config.ts';
import { computeResult, areNeighbours } from './scoring.ts';
import { TEAMS } from './types.ts';
import type {
  Tree, Card, Weather, Team, Move, Game, PlayerView,
} from './types.ts';

export class InvalidMove extends Error {}

export function createDeck(): Card[] {
  const deck: Card[] = [];
  for (const team of TEAMS) {
    for (const value of CONFIG.values) {
      for (let copy = 1; copy <= CONFIG.copies; copy++) {
        deck.push({ id: `${team}-${value}-${copy}`, type: 'tree', team, value });
      }
    }
  }
  for (const type of ['water', 'pest', 'transplant', 'fire'] as const) {
    for (let n = 1; n <= CONFIG.actions[type]; n++) deck.push({ id: `${type}-${n}`, type });
  }
  return deck;
}

/** Frost comes early and the ending later, so the game is never too short. */
function createWeatherDeck(rng: number): { deck: Weather[]; rng: number } {
  const order: Weather[] = [...CONFIG.weather.common];
  rng = shuffle(order, rng);
  for (const card of ['frost', 'winter'] as const) {
    const [from, to] = CONFIG.weather[card];
    const r = nextRandom(rng);
    rng = r.state;
    order.splice(from - 1 + Math.floor(r.value * (to - from + 1)), 0, card);
  }
  return { deck: order.reverse(), rng };
}

export function createGame(names: string[], seed: number, options: { winter?: boolean; weather?: boolean } = {}): Game {
  if (options.winter && options.weather) throw new InvalidMove('The weather deck already has its own Winter.');
  if (names.length !== 2 && names.length !== 4) {
    throw new InvalidMove('The game is for 2 or 4 players.');
  }
  const deck = createDeck();
  let rng = shuffle(deck, seed | 0);
  // With 2 players there is one card per team, so they never end up on the same one.
  const teams: Team[] = names.length === 2 ? [...TEAMS] : [...TEAMS, ...TEAMS];
  rng = shuffle(teams, rng);
  const r = nextRandom(rng);

  const p: Game = {
    phase: 'play',
    players: names.map((name, i) => ({ name, team: teams[i]!, hand: [] })),
    turn: Math.floor(r.value * names.length),
    deck,
    winter: options.winter ?? false,
    weather: null,
    board: [],
    events: [],
    result: null,
    rng: r.state,
  };
  const startingCount = p.winter ? CONFIG.startingCardsWithWinter[names.length]! : CONFIG.startingCards;
  for (const j of p.players) j.hand = withoutWinter(takeCards(p, startingCount));
  startTurn(p);
  if (p.winter) {
    const spot = nextRandom(p.rng);
    p.rng = spot.state;
    p.deck.splice(Math.floor(spot.value * CONFIG.lastCardsWithWinter), 0, { id: 'winter', type: 'winter' });
  }
  if (options.weather) {
    const { deck: cards, rng: after } = createWeatherDeck(p.rng);
    p.rng = after;
    p.weather = { deck: cards, card: null, turnsLeft: CONFIG.weather.turns };
  }
  return p;
}

/** Takes cards from the top of the deck, or as many as there are. */
const takeCards = (p: Game, count: number) =>
  p.deck.splice(Math.max(0, p.deck.length - count)).reverse();
const withoutWinter = (cards: Game['deck']) => cards.filter((c) => c.type !== 'winter');

function startTurn(p: Game): void {
  const player = p.players[p.turn]!;
  const [drawn] = takeCards(p, 1);
  if (drawn?.type === 'winter') {
    p.events.push({ type: 'winter', player: p.turn });
    endGame(p);
    return;
  }
  if (drawn) player.hand.push(drawn);
  // Once the deck is empty some players may have no cards: skip them.
  if (player.hand.length === 0) {
    passTurn(p);
    return;
  }
  // The opener needs a tree: without one, they swap their hand.
  while (p.board.length === 0 && !player.hand.some((c) => c.type === 'tree')) {
    const count = player.hand.length;
    p.deck.push(...player.hand);
    p.rng = shuffle(p.deck, p.rng);
    player.hand = withoutWinter(takeCards(p, count));
    p.events.push({ type: 'hand-swap', player: p.turn });
  }
}

function endGame(p: Game): void {
  p.phase = 'end';
  p.result = computeResult(p.board);
  p.events.push({ type: 'end' });
}

function passTurn(p: Game): void {
  if (p.deck.length === 0 && p.players.every((j) => j.hand.length === 0)) {
    endGame(p);
    return;
  }
  p.turn = (p.turn + 1) % p.players.length;
  if (p.weather && --p.weather.turnsLeft === 0) {
    changeWeather(p);
    if (p.weather.card === 'winter') return;
  }
  startTurn(p);
}

function changeWeather(p: Game): void {
  const c = p.weather!;
  c.turnsLeft = CONFIG.weather.turns;
  c.card = c.deck.pop()!;
  p.events.push({ type: 'weather', weather: c.card });
  if (c.card === 'winter') {
    endGame(p);
  } else if (c.card === 'frost') {
    // If the deck runs short, trees that cannot be replaced are kept: nobody loses turns.
    for (const j of p.players) {
      const replacements = takeCards(p, j.hand.filter((m) => m.type === 'tree').length) as Card[];
      const leaving = j.hand.filter((m) => m.type === 'tree').slice(0, replacements.length);
      j.hand = [...j.hand.filter((m) => !(leaving as Card[]).includes(m)), ...replacements];
    }
  }
}

/** Trees the wind can burn along with the chosen one. */
const windReach = (p: Game | PlayerView, a: Tree): Tree[] =>
  p.weather?.card === 'wind' ? p.board.filter((b) => !b.burnt && areNeighbours(a, b)) : [];

function findTree(p: { board: Tree[] }, id: string): Tree {
  const a = p.board.find((m) => m.card.id === id);
  if (!a) throw new InvalidMove('That tree is not on the board.');
  return a;
}

/** Free spots next to a tree. On an empty board, only the centre. */
export function freeSpots(board: Tree[]): { x: number; y: number }[] {
  if (board.length === 0) return [{ x: 0, y: 0 }];
  const taken = new Set(board.map((a) => `${a.x},${a.y}`));
  const free = new Map<string, { x: number; y: number }>();
  for (const a of board) {
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
      const l = { x: a.x + dx, y: a.y + dy };
      const key = `${l.x},${l.y}`;
      if (!taken.has(key)) free.set(key, l);
    }
  }
  return [...free.values()];
}

/** Applies a move and returns the new game; the original does not change. */
export function play(game: Game, player: number, move: Move): Game {
  if (game.phase === 'end') throw new InvalidMove('The game is over.');
  if (player !== game.turn) throw new InvalidMove('It is not your turn.');
  const p = structuredClone(game);

  const { hand } = p.players[player]!;
  const card = hand.find((c) => c.id === move.card);
  if (!card) throw new InvalidMove('You do not have that card.');
  if (move.type !== 'discard' && card.type !== move.type) {
    throw new InvalidMove('That card cannot do that.');
  }

  const weather = p.weather?.card;
  switch (move.type) {
    case 'tree': {
      const { x, y } = move;
      if (!freeSpots(p.board).some((l) => l.x === x && l.y === y)) {
        throw new InvalidMove('A tree goes on a free spot next to another tree.');
      }
      if (card.type !== 'tree') throw new InvalidMove('That card is not a tree.');
      p.board.push({ card, x, y, waterings: 0, pests: 0, burnt: false });
      p.events.push({ type: 'planted', player, card: card.id, x, y });
      break;
    }
    case 'water':
    case 'pest': {
      const tree = findTree(p, move.tree);
      if (move.type === 'water') tree.waterings += weather === 'rain' ? 2 : weather === 'drought' ? 0 : 1;
      else tree.pests += weather === 'heat' ? 2 : 1;
      p.events.push({ type: move.type, player, tree: move.tree });
      break;
    }
    case 'fire': {
      const tree = findTree(p, move.tree);
      if (tree.burnt) throw new InvalidMove('That tree is already burnt.');
      const neighbours = windReach(p, tree);
      const other = neighbours.find((v) => v.card.id === move.other);
      if (!other && (neighbours.length > 0 || move.other)) {
        throw new InvalidMove(neighbours.length > 0 ? 'With wind, a neighbour burns too.' : 'That tree cannot burn.');
      }
      tree.burnt = true;
      if (other) other.burnt = true;
      p.events.push({ type: 'fire', player, tree: move.tree, ...(other && { other: other.card.id }) });
      break;
    }
    case 'transplant': {
      if (weather === 'mud') throw new InvalidMove('You cannot transplant in the mud.');
      const a = findTree(p, move.a);
      const b = findTree(p, move.b);
      if (!areNeighbours(a, b)) throw new InvalidMove('The two trees must be adjacent.');
      [a.x, b.x] = [b.x, a.x];
      [a.y, b.y] = [b.y, a.y];
      p.events.push({ type: 'transplant', player, a: move.a, b: move.b });
      break;
    }
    case 'discard':
      if (legalMoves(game).some((j) => j.type !== 'discard')) {
        throw new InvalidMove('You still have cards to play.');
      }
      p.events.push({ type: 'discarded', player });
      break;
  }
  hand.splice(hand.indexOf(card), 1);
  passTurn(p);
  return p;
}

/** Legal moves for the player in turn. Takes the game or that player's view. */
export function legalMoves(p: Game | PlayerView): Move[] {
  if (p.phase === 'end') return [];
  if ('me' in p && p.me !== p.turn) return [];
  const hand = 'me' in p ? p.myHand : p.players[p.turn]!.hand;
  const moves: Move[] = [];
  for (const { id: card, type } of hand) {
    if (type === 'tree') {
      for (const l of freeSpots(p.board)) moves.push({ type, card, ...l });
    } else if (type === 'transplant') {
      if (p.weather?.card === 'mud') continue;
      p.board.forEach((a, i) => {
        for (const b of p.board.slice(i + 1)) {
          if (areNeighbours(a, b)) moves.push({ type, card, a: a.card.id, b: b.card.id });
        }
      });
    } else {
      for (const a of p.board) {
        const tree = a.card.id;
        if (type !== 'fire') moves.push({ type, card, tree });
        else if (!a.burnt) {
          const neighbours = windReach(p, a);
          if (neighbours.length === 0) moves.push({ type, card, tree });
          for (const v of neighbours) moves.push({ type, card, tree, other: v.card.id });
        }
      }
    }
  }
  return moves.length > 0 ? moves : hand.map((c) => ({ type: 'discard', card: c.id }));
}

export function viewFor(p: Game, me: number): PlayerView {
  const own = p.players[me];
  if (!own) throw new InvalidMove('There is no such player.');
  return structuredClone({
    me,
    phase: p.phase,
    turn: p.turn,
    myTeam: own.team,
    myHand: own.hand,
    players: p.players.map((j, i) => ({
      name: j.name,
      cards: j.hand.length,
      team: i === me || p.phase === 'end' ? j.team : null,
    })),
    cardsInDeck: p.deck.length,
    winter: p.winter,
    weather: p.weather ? {
      card: p.weather.card,
      cardsInDeck: p.weather.deck.length,
      turnsLeft: p.weather.turnsLeft,
    } : null,
    board: p.board,
    events: p.events,
    result: p.result,
  });
}

import { shuffle, nextRandom } from './random.ts';
import { CONFIG } from './config.ts';
import { computeResult, areNeighbours } from './scoring.ts';
import { TEAMS } from './types.ts';
import type {
  Tree, Card, Weather, Team, Move, Game, GameEvent, GameOptions, PlayerView,
} from './types.ts';

export class InvalidMove extends Error {}

/** Every card in the game, before sharing them out. */
export function createDeck(): Card[] {
  const deck: Card[] = [];
  for (const team of TEAMS) {
    CONFIG.values.forEach((value, i) => {
      const copy = CONFIG.values.slice(0, i + 1).filter((v) => v === value).length;
      deck.push({ id: `${team}-${value}-${copy}`, type: 'tree', team, value });
    });
  }
  for (const type of ['water', 'pest', 'transplant', 'fire'] as const) {
    for (let n = 1; n <= CONFIG.actions[type]; n++) deck.push({ id: `${type}-${n}`, type });
  }
  return deck;
}

/** Gives every player the same number of trees of their team and of actions: a starting hand, and a deck to draw from. */
function deal(teams: Team[], rng: number): { shares: { hand: Card[]; deck: Card[] }[]; rng: number } {
  const cards = createDeck();
  rng = shuffle(cards, rng);
  const actions = cards.filter((c) => c.type !== 'tree');
  const trees = (team: Team) => cards.filter((c) => c.type === 'tree' && c.team === team);
  const pools = { native: trees('native'), exotic: trees('exotic') };
  const treesEach = (CONFIG.values.length * TEAMS.length) / teams.length;
  const actionsEach = actions.length / teams.length;
  const { startingHand } = CONFIG;
  const shares = teams.map((team) => {
    const ownTrees = pools[team].splice(0, treesEach);
    const ownActions = actions.splice(0, actionsEach);
    const hand = [...ownTrees.splice(0, startingHand.trees), ...ownActions.splice(0, startingHand.actions)];
    const deck = [...ownTrees, ...ownActions];
    rng = shuffle(deck, rng);
    return { hand, deck };
  });
  return { shares, rng };
}

/** Frost comes early and the ending later, so the game is never too short. With the surprise ending, Winter is not here. */
function createWeatherDeck(rng: number, withWinter: boolean): { deck: Weather[]; rng: number } {
  const order: Weather[] = [...CONFIG.weather.common];
  rng = shuffle(order, rng);
  for (const card of withWinter ? (['frost', 'winter'] as const) : (['frost'] as const)) {
    const [from, to] = CONFIG.weather[card];
    const r = nextRandom(rng);
    rng = r.state;
    order.splice(from - 1 + Math.floor(r.value * (to - from + 1)), 0, card);
  }
  return { deck: order.reverse(), rng };
}

export function createGame(names: string[], seed: number, options: GameOptions = {}): Game {
  if (names.length !== 2 && names.length !== 4) {
    throw new InvalidMove('The game is for 2 or 4 players.');
  }
  const first = nextRandom(seed | 0);
  const opener = nextRandom(first.state);
  // The teams alternate around the table, so with 4 players teammates sit facing each other.
  const teams = names.map((_, i) => TEAMS[(i + Math.floor(first.value * 2)) % 2]!);
  const { shares, rng } = deal(teams, opener.state);

  const p: Game = {
    phase: 'play',
    players: names.map((name, i) => ({ name, team: teams[i]!, ...shares[i]! })),
    turn: Math.floor(opener.value * names.length),
    winterIn: null,
    weather: null,
    board: [],
    events: [],
    result: null,
    rng,
  };
  if (options.winter) {
    const r = nextRandom(p.rng);
    p.rng = r.state;
    p.winterIn = cardsLeft(p) - 1 - Math.floor(r.value * CONFIG.winterMoves);
  }
  if (options.weather) {
    const { deck: cards, rng: after } = createWeatherDeck(p.rng, !options.winter);
    p.rng = after;
    p.weather = { deck: cards, card: null, turnsLeft: CONFIG.weather.turns };
  }
  startTurn(p);
  return p;
}

/** Cards nobody has played yet. Each move uses one, so these are also the moves left. */
const cardsLeft = (p: Game) => p.players.reduce((n, j) => n + j.hand.length + j.deck.length, 0);

/** Everyone has the same number of cards, so nobody is ever left without a turn. */
function startTurn(p: Game): void {
  const { hand, deck } = p.players[p.turn]!;
  hand.push(...deck.splice(-1));
}

function endGame(p: Game): void {
  p.phase = 'end';
  p.result = computeResult(p.board);
  p.events.push({ type: 'end' });
}

function passTurn(p: Game): void {
  if (cardsLeft(p) === 0) {
    endGame(p);
    return;
  }
  if (p.winterIn !== null && --p.winterIn === 0) {
    p.events.push({ type: 'winter' });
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
  if (c.card === 'winter') endGame(p);
  else if (c.card === 'frost') p.players.forEach((_, i) => freeze(p, i));
}

/** Shuffles the trees in a hand back into that player's deck and draws as many cards. Nobody loses cards or turns. */
function freeze(p: Game, player: number): void {
  const j = p.players[player]!;
  const trees = j.hand.filter((c) => c.type === 'tree');
  j.hand = j.hand.filter((c) => c.type !== 'tree');
  j.deck.push(...trees);
  p.rng = shuffle(j.deck, p.rng);
  if (trees.length > 0) j.hand.push(...j.deck.splice(-trees.length));
}

/** What a move needs to change the board: only what everyone can see. */
type Table = { board: Tree[]; weather: { card: Weather | null } | null };

/** Trees the wind can burn along with the chosen one. */
const windReach = (p: Table, a: Tree): Tree[] =>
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

/** The card a move uses, once it is known that this player can use it now. */
function cardToPlay(p: Game | PlayerView, player: number, hand: Card[], move: Move): Card {
  if (p.phase === 'end') throw new InvalidMove('The game is over.');
  if (player !== p.turn) throw new InvalidMove('It is not your turn.');
  const card = hand.find((c) => c.id === move.card);
  if (!card) throw new InvalidMove('You do not have that card.');
  if (move.type !== 'discard' && card.type !== move.type) {
    throw new InvalidMove('That card cannot do that.');
  }
  if (move.type === 'discard' && legalMoves(p).some((j) => j.type !== 'discard')) {
    throw new InvalidMove('You still have cards to play.');
  }
  return card;
}

/** Changes the board in place and returns what happened. */
function applyToBoard(p: Table, player: number, card: Card, move: Move): GameEvent {
  const weather = p.weather?.card;
  switch (move.type) {
    case 'tree': {
      const { x, y } = move;
      if (!freeSpots(p.board).some((l) => l.x === x && l.y === y)) {
        throw new InvalidMove('A tree goes on a free spot next to another tree.');
      }
      if (card.type !== 'tree') throw new InvalidMove('That card is not a tree.');
      p.board.push({ card, x, y, waterings: 0, pests: 0, burnt: false });
      return { type: 'planted', player, card: card.id, x, y };
    }
    case 'water':
    case 'pest': {
      const tree = findTree(p, move.tree);
      if (move.type === 'water') tree.waterings += weather === 'rain' ? 2 : weather === 'drought' ? 0 : 1;
      else tree.pests += weather === 'heat' ? 2 : 1;
      return { type: move.type, player, tree: move.tree };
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
      return { type: 'fire', player, tree: move.tree, ...(other && { other: other.card.id }) };
    }
    case 'transplant': {
      if (weather === 'mud') throw new InvalidMove('You cannot transplant in the mud.');
      const a = findTree(p, move.a);
      const b = findTree(p, move.b);
      if (!areNeighbours(a, b)) throw new InvalidMove('The two trees must be adjacent.');
      [a.x, b.x] = [b.x, a.x];
      [a.y, b.y] = [b.y, a.y];
      return { type: 'transplant', player, a: move.a, b: move.b };
    }
    case 'discard':
      return { type: 'discarded', player };
  }
}

/** Applies a move and returns the new game; the original does not change. */
export function play(game: Game, player: number, move: Move): Game {
  const p = structuredClone(game);
  const hand = p.players[player]?.hand ?? [];
  const card = cardToPlay(p, player, hand, move);
  p.events.push(applyToBoard(p, player, card, move));
  hand.splice(hand.indexOf(card), 1);
  passTurn(p);
  return p;
}

/** The board as it would look after a move, worked out only from what that player sees. */
export function boardAfter(v: PlayerView, move: Move): Tree[] {
  const p: Table = structuredClone({ board: v.board, weather: v.weather });
  applyToBoard(p, v.me, cardToPlay(v, v.me, v.myHand, move), move);
  return p.board;
}

/** The last move and everything it caused. Before the first move, whatever happened in the deal. */
export function lastMoveEvents(events: GameEvent[]): GameEvent[] {
  const moves: GameEvent['type'][] = ['planted', 'water', 'pest', 'fire', 'transplant', 'discarded'];
  return events.slice(Math.max(0, events.findLastIndex((e) => moves.includes(e.type))));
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
    players: p.players.map((j) => ({ name: j.name, cards: j.hand.length, team: j.team })),
    cardsInDeck: p.players.reduce((n, j) => n + j.deck.length, 0),
    winter: p.winterIn !== null,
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

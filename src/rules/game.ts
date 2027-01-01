import { shuffle, nextRandom } from './random.ts';
import { CONFIG } from './config.ts';
import { computeResult, areNeighbours } from './scoring.ts';
import { TEAMS } from './types.ts';
import type {
  ActionCard, Tree, Card, Duel, Weather, Team, Move, Game, GameEvent, GameOptions, PlayerView,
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

/** With 2 players: all their trees in hand, and the actions in a deck for both with the first ones face up. */
function dealDuel(teams: Team[], rng: number): { shares: { hand: Card[]; deck: Card[] }[]; duel: Duel; rng: number } {
  const cards = createDeck();
  const deck = cards.filter((c) => c.type !== 'tree');
  rng = shuffle(deck, rng);
  const actionsLeft = teams.map(() => deck.length / teams.length);
  return {
    shares: teams.map((team) => ({ hand: cards.filter((c) => c.type === 'tree' && c.team === team), deck: [] })),
    duel: { row: deck.splice(-CONFIG.duel.row), deck, actionsLeft, playsLeft: 1 },
    rng,
  };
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

export function createGame(names: string[], seed: number, options: GameOptions = {}): Game {
  if (names.length !== 2 && names.length !== 4) {
    throw new InvalidMove('The game is for 2 or 4 players.');
  }
  const first = nextRandom(seed | 0);
  const opener = nextRandom(first.state);
  // The teams alternate around the table, so with 4 players teammates sit facing each other.
  const teams = names.map((_, i) => TEAMS[(i + Math.floor(first.value * 2)) % 2]!);
  const { shares, rng, duel } = names.length === 2
    ? dealDuel(teams, opener.state)
    : { ...deal(teams, opener.state), duel: undefined };

  const p: Game = {
    phase: 'play',
    players: names.map((name, i) => ({ name, team: teams[i]!, ...shares[i]! })),
    turn: Math.floor(opener.value * names.length),
    ...(duel && { duel }),
    weather: null,
    board: [],
    events: [],
    result: null,
    rng,
  };
  if (options.weather) {
    const deck: Weather[] = [...CONFIG.weather.cards];
    p.rng = shuffle(deck, p.rng);
    p.weather = { deck, card: null, turnsLeft: weatherTurns(p) };
  }
  startTurn(p);
  return p;
}

/** Cards nobody has played yet. Each move uses one, so these are also the moves left. */
const cardsLeft = (p: Game) => p.players.reduce((n, j) => n + j.hand.length + j.deck.length, 0)
  + (p.duel ? p.duel.row.length + p.duel.deck.length : 0);

const weatherTurns = (p: Game): number => p.duel ? CONFIG.duel.weatherTurns : CONFIG.weather.turns;

/** What the player in turn can choose from: their hand and, with 2 players, the shared actions if they have any left to use. */
export function cardsToPlay(p: Game | PlayerView): Card[] {
  const hand = 'me' in p ? p.myHand : p.players[p.turn]!.hand;
  return p.duel && p.duel.actionsLeft[p.turn]! > 0 ? [...p.duel.row, ...hand] : hand;
}

/** Takes a card that has just been played out of the hand or the row, where the next action takes its place. */
function useCard(p: Game, card: Card): void {
  const { hand } = p.players[p.turn]!;
  const held = hand.indexOf(card);
  if (held >= 0) {
    hand.splice(held, 1);
    return;
  }
  const duel = p.duel!;
  duel.row.splice(duel.row.indexOf(card as ActionCard), 1, ...duel.deck.splice(-1));
  duel.actionsLeft[p.turn]!--;
}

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
  if (p.duel && --p.duel.playsLeft > 0) return;
  p.turn = (p.turn + 1) % p.players.length;
  if (p.duel) p.duel.playsLeft = Math.min(CONFIG.duel.plays, cardsLeft(p));
  if (p.weather && --p.weather.turnsLeft === 0) changeWeather(p);
  startTurn(p);
}

function changeWeather(p: Game): void {
  const c = p.weather!;
  c.turnsLeft = weatherTurns(p);
  c.card = c.deck.pop()!;
  const touched = p.board.filter((a) => isTouched(a, c.card!));
  p.events.push({ type: 'weather', weather: c.card, changed: structuredClone(touched) });
  for (const a of touched) {
    if (c.card === 'hail') a.pests++;
    else if (c.card === 'dew') a.waterings++;
    // It comes back without its tokens and worth 1.
    else Object.assign(a, { burnt: false, waterings: 0, pests: a.card.value - 1 });
  }
}

/** Whether a weather changes a tree when it comes up. */
function isTouched(a: Tree, weather: Weather): boolean {
  if (weather === 'regrowth') return a.burnt;
  return (weather === 'hail' || weather === 'dew') && !a.burnt && CONFIG.weather[weather].includes(a.card.value);
}

/** What a move needs to change the board: only what everyone can see. */
type Table = { board: Tree[]; weather: { card: Weather | null } | null };

/** What water adds or pest takes. In a drought water adds nothing, whatever its card says. */
export const actionPoints = (type: 'water' | 'pest', weather?: Weather | null): number =>
  weather === (type === 'water' ? 'rain' : 'heat') ? CONFIG.boostedPoints : CONFIG.actionPoints;

/** Trees that can burn along with the chosen one in a drought. */
const fireReach = (p: Table, a: Tree): Tree[] =>
  p.weather?.card === 'drought' ? p.board.filter((b) => !b.burnt && areNeighbours(a, b)) : [];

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
function cardToPlay(p: Game | PlayerView, player: number, move: Move): Card {
  if (p.phase === 'end') throw new InvalidMove('The game is over.');
  if (player !== p.turn) throw new InvalidMove('It is not your turn.');
  const card = cardsToPlay(p).find((c) => c.id === move.card);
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
      p.board.push({ card, x, y, waterings: weather === 'spring' ? 1 : 0, pests: weather === 'frost' ? 1 : 0, burnt: false });
      return { type: 'planted', player, card: card.id, x, y };
    }
    case 'water':
    case 'pest': {
      const tree = findTree(p, move.tree);
      if (move.type === 'water') tree.waterings += weather === 'drought' ? 0 : actionPoints('water', weather);
      else tree.pests += actionPoints('pest', weather);
      return { type: move.type, player, tree: move.tree };
    }
    case 'fire': {
      const tree = findTree(p, move.tree);
      if (tree.burnt) throw new InvalidMove('That tree is already burnt.');
      const neighbours = fireReach(p, tree);
      const other = neighbours.find((v) => v.card.id === move.other);
      if (!other && (neighbours.length > 0 || move.other)) {
        throw new InvalidMove(neighbours.length > 0 ? 'In a drought, a neighbour burns too.' : 'That tree cannot burn.');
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
  const card = cardToPlay(p, player, move);
  p.events.push(applyToBoard(p, player, card, move));
  useCard(p, card);
  passTurn(p);
  return p;
}

/** The board as it would look after a move, worked out only from what that player sees. */
export function boardAfter(v: PlayerView, move: Move): Tree[] {
  const p: Table = structuredClone({ board: v.board, weather: v.weather });
  applyToBoard(p, v.me, cardToPlay(v, v.me, move), move);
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
  const cards = cardsToPlay(p);
  const moves: Move[] = [];
  for (const { id: card, type } of cards) {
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
          const neighbours = fireReach(p, a);
          if (neighbours.length === 0) moves.push({ type, card, tree });
          for (const v of neighbours) moves.push({ type, card, tree, other: v.card.id });
        }
      }
    }
  }
  return moves.length > 0 ? moves : cards.map((c) => ({ type: 'discard', card: c.id }));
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
    cardsInDeck: p.players.reduce((n, j) => n + j.deck.length, p.duel?.deck.length ?? 0),
    duel: p.duel ? {
      row: p.duel.row,
      actionsLeft: p.duel.actionsLeft,
      playsLeft: p.duel.playsLeft,
    } : null,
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

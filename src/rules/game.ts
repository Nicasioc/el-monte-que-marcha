import { shuffle, nextRandom } from './random.ts';
import { computeResult, strength, areNeighbours } from './scoring.ts';
import { TEAMS } from './types.ts';
import type {
  Tree, Card, HandCard, Team, Move, FireOptions, Game, PlayerView,
} from './types.ts';

export class InvalidMove extends Error {}

const STARTING_CARDS = 3;

export function createDeck(): Card[] {
  const deck: Card[] = [];
  for (const team of TEAMS) {
    for (let value = 1; value <= 5; value++) {
      for (const copy of ['a', 'b']) {
        deck.push({ id: `${team}-${value}${copy}`, type: 'tree', team, value });
      }
    }
  }
  const actions = { water: 3, pest: 3, transplant: 4, fire: 2 } as const;
  for (const type of ['water', 'pest', 'transplant', 'fire'] as const) {
    for (let n = 1; n <= actions[type]; n++) deck.push({ id: `${type}-${n}`, type });
  }
  return deck;
}

export function createGame(names: string[], seed: number): Game {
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
    board: [],
    fireOptions: null,
    events: [],
    result: null,
    rng: r.state,
  };
  for (const j of p.players) j.hand = drawWithoutFire(p, STARTING_CARDS);
  startTurn(p);
  return p;
}

/** Draws cards; any fires go back into the deck, which is reshuffled. */
function drawWithoutFire(p: Game, count: number): HandCard[] {
  const drawnCards: HandCard[] = [];
  const fires: Card[] = [];
  while (drawnCards.length < count && p.deck.length > 0) {
    const c = p.deck.pop()!;
    if (c.type === 'fire') fires.push(c);
    else drawnCards.push(c);
  }
  if (fires.length > 0) {
    p.deck.push(...fires);
    p.rng = shuffle(p.deck, p.rng);
  }
  return drawnCards;
}

function startTurn(p: Game): void {
  const player = p.players[p.turn]!;
  if (p.board.length === 0) {
    player.hand.push(...drawWithoutFire(p, 1));
    // The opener needs a tree: without one, they swap their hand.
    while (!player.hand.some((c) => c.type === 'tree')) {
      const count = player.hand.length;
      p.deck.push(...player.hand);
      p.rng = shuffle(p.deck, p.rng);
      player.hand = drawWithoutFire(p, count);
      p.events.push({ type: 'hand-swap', player: p.turn });
    }
    return;
  }
  drawCard(p);
}

/** Draws a card. A fire is resolved on the spot and another card is drawn. */
function drawCard(p: Game): void {
  const player = p.players[p.turn]!;
  for (let c = p.deck.pop(); c; c = p.deck.pop()) {
    if (c.type !== 'fire') {
      player.hand.push(c);
      break;
    }
    const options = fireCandidates(p.board);
    if (Object.values(options).some((ids) => ids.length > 1)) {
      p.phase = 'choose-fire';
      p.fireOptions = options;
      return;
    }
    burn(p, Object.values(options).flat());
  }
  // Once the deck is empty some players may have no cards: skip them.
  if (player.hand.length === 0) passTurn(p);
}

/** For each team, the unburnt trees with the highest current strength. */
export function fireCandidates(board: Tree[]): FireOptions {
  const options: FireOptions = {};
  for (const team of TEAMS) {
    const alive = board.filter((a) => a.card.team === team && !a.burnt);
    if (alive.length === 0) continue;
    const highest = Math.max(...alive.map(strength));
    options[team] = alive.filter((a) => strength(a) === highest).map((a) => a.card.id);
  }
  return options;
}

function burn(p: Game, ids: string[]): void {
  for (const id of ids) findTree(p, id).burnt = true;
  p.events.push({ type: 'fire', player: p.turn, burntTrees: ids });
}

function passTurn(p: Game): void {
  if (p.deck.length === 0 && p.players.every((j) => j.hand.length === 0)) {
    p.phase = 'end';
    p.result = computeResult(p.board);
    p.events.push({ type: 'end' });
    return;
  }
  p.turn = (p.turn + 1) % p.players.length;
  startTurn(p);
}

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

  if (p.phase === 'choose-fire') {
    if (move.type !== 'fire') throw new InvalidMove('Choose what burns first.');
    const groups = Object.values(p.fireOptions!);
    const valid =
      move.trees.length === groups.length &&
      groups.every((ids) => ids.filter((id) => move.trees.includes(id)).length === 1);
    if (!valid) throw new InvalidMove('Choose one tree per team among the strongest.');
    p.phase = 'play';
    p.fireOptions = null;
    burn(p, move.trees);
    drawCard(p);
    return p;
  }

  if (move.type === 'fire') throw new InvalidMove('There is no fire.');
  const { hand } = p.players[player]!;
  const card = hand.find((c) => c.id === move.card);
  if (!card) throw new InvalidMove('You do not have that card.');
  if (move.type !== 'discard' && card.type !== move.type) {
    throw new InvalidMove('That card cannot do that.');
  }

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
      if (move.type === 'water') tree.waterings++;
      else tree.pests++;
      p.events.push({ type: move.type, player, tree: move.tree });
      break;
    }
    case 'transplant': {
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
  if (p.phase === 'choose-fire') {
    return Object.values(p.fireOptions!)
      .reduce<string[][]>((acc, ids) => acc.flatMap((e) => ids.map((id) => [...e, id])), [[]])
      .map((trees) => ({ type: 'fire', trees }));
  }
  const hand = 'me' in p ? p.myHand : p.players[p.turn]!.hand;
  const moves: Move[] = [];
  for (const { id: card, type } of hand) {
    if (type === 'tree') {
      for (const l of freeSpots(p.board)) moves.push({ type, card, ...l });
    } else if (type === 'transplant') {
      p.board.forEach((a, i) => {
        for (const b of p.board.slice(i + 1)) {
          if (areNeighbours(a, b)) moves.push({ type, card, a: a.card.id, b: b.card.id });
        }
      });
    } else {
      for (const a of p.board) moves.push({ type, card, tree: a.card.id });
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
    board: p.board,
    fireOptions: p.fireOptions,
    events: p.events,
    result: p.result,
  });
}

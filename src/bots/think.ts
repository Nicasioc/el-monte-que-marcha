/** How bots choose: they play out many possible endings in their head and keep the move that wins the most. */
import { CONFIG, TEAMS, createDeck, legalMoves } from '../rules/index.ts';
import type { Move, PlayerView } from '../rules/index.ts';
import { Model, cardCode, kindOf, moveCode } from './model.ts';
import type { Position, Random } from './model.ts';

export const BOT = {
  /** Games played in the head for each move. Above 300 they take longer and hardly play better. */
  games: 600,
  /** Moves worth thinking about for each kind of card: the ones that look best right now. */
  perKind: 4,
};

function shuffle<T>(list: T[], random: Random): T[] {
  for (let i = list.length - 1; i > 0; i--) {
    const j = random(i + 1);
    [list[i], list[j]] = [list[j]!, list[i]!];
  }
  return list;
}

/** A way the hidden cards could be, out of the ones that fit everything the player has seen. */
export function imagine(v: PlayerView, random: Random): Position {
  const seen = new Set([...v.myHand, ...v.board.map((a) => a.card)].map((c) => c.id));
  const unseen = createDeck().filter((c) => !seen.has(c.id));
  const trees = TEAMS.map((team) => shuffle(unseen.filter((c) => c.type === 'tree' && c.team === team).map(cardCode), random));
  // Nobody knows which card was discarded, so those stay in here and are left over.
  const actions = unseen.filter((c) => c.type !== 'tree');
  for (const e of v.events) {
    if (e.type !== 'weather' && actions.some((c) => c.type === e.type)) actions.splice(actions.findIndex((c) => c.type === e.type), 1);
  }
  const actionCodes = shuffle(actions.map(cardCode), random);

  // Everyone gets the same number of trees and of actions, and what each one played is in plain sight.
  const total = createDeck().length / v.players.length;
  const treesEach = (CONFIG.values.length * TEAMS.length) / v.players.length;
  const hands: number[][] = [];
  const decks: number[][] = [];
  v.players.forEach(({ cards, team }, i) => {
    const played = v.events.filter((e) => 'player' in e && e.player === i);
    const planted = played.filter((e) => e.type === 'planted').length;
    const mine = i === v.me ? v.myHand : [];
    const myTrees = mine.filter((c) => c.type === 'tree').length;
    const rest = shuffle([
      ...trees[TEAMS.indexOf(team)]!.splice(0, treesEach - planted - myTrees),
      ...actionCodes.splice(0, total - treesEach - (played.length - planted) - (mine.length - myTrees)),
    ], random);
    hands.push(i === v.me ? v.myHand.map(cardCode) : rest.splice(0, cards));
    decks.push(rest);
  });

  const past = v.events.flatMap((e) => (e.type === 'weather' ? [e.weather] : []));
  return {
    board: v.board,
    teams: v.players.map((j) => j.team),
    hands,
    decks,
    turn: v.turn,
    playsLeft: v.playsLeft,
    weather: v.weather && {
      card: v.weather.card,
      turnsLeft: v.weather.turnsLeft,
      deck: shuffle(CONFIG.weather.cards.filter((w) => !past.includes(w)), random),
    },
  };
}

/**
 * Chooses a move knowing only what that player can see. It gives its best one so far after each round, so whoever asks
 * can spread the work out or stop it early.
 */
export function* think(v: PlayerView, random: Random, games = BOT.games): Generator<Move, Move> {
  const now = new Model(imagine(v, random));
  const sign = v.myTeam === TEAMS[0] ? 1 : -1;
  const different = new Map(legalMoves(v).map((move) => [moveCode(move, v.myHand, v.board), move]));
  const taken = new Map<number, number>();
  let options = shuffle([...different], random)
    .map(([code, move]) => ({ code, move, lead: sign * now.leadAfter(code), score: 0 }))
    .sort((a, b) => b.lead - a.lead);
  // With the last card of the game there is nothing to imagine.
  if (now.left === 1) return options[0]!.move;
  options = options.filter(({ code }) => {
    const n = taken.get(kindOf(code)) ?? 0;
    taken.set(kindOf(code), n + 1);
    return n < BOT.perKind;
  });

  // Half of the moves are dropped after each stage, so most of the games go to telling the good ones apart.
  const stages = Math.ceil(Math.log2(options.length));
  while (options.length > 1) {
    for (let n = Math.ceil(games / stages / options.length); n > 0; n--) {
      const position = imagine(v, random);
      for (const option of options) {
        const model = new Model(position);
        model.play(option.code);
        while (model.left > 0) model.play(model.greedy(random));
        const lead = sign * model.lead();
        // Winning is what counts. The points only tell apart moves that win as often.
        option.score += Math.sign(lead) + lead / 1600;
      }
      yield options.reduce((a, b) => (b.score > a.score ? b : a)).move;
    }
    options = options.sort((a, b) => b.score - a.score).slice(0, Math.ceil(options.length / 2));
  }
  return options[0]!.move;
}

/** The same, all at once. */
export function choose(v: PlayerView, random: Random, games?: number): Move {
  const thought = think(v, random, games);
  for (;;) {
    const { done, value } = thought.next();
    if (done) return value;
  }
}

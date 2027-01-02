import { CONFIG, computeResult, createDeck, createGame, legalMoves, play, viewFor } from '../rules/index.ts';
import type { Card, Game, Move, PlayerView, Weather } from '../rules/index.ts';
import { decide } from './bots.ts';
import type { Session } from './session.ts';
import { slot } from './storage.ts';
import type { Slot } from './storage.ts';

/** With `human`, that player is the only person and bots play the rest. Without it, people pass the phone around. */
type Saved = Game & { human?: number };
const savedGame = slot<Saved>('game');

/** A game that runs on this phone. Who is looking is the only person or, when it is passed around, the player in turn. */
function localSession({ human, ...game }: Saved, store: Slot<Saved>): Session {
  const listeners = new Set<(view: PlayerView) => void>();
  const view = () => viewFor(game, human ?? game.turn);
  const advance = (player: number, move: Move) => {
    game = play(game, player, move);
    store.save(human === undefined ? game : { ...game, human });
    for (const listener of listeners) listener(view());
  };

  let thinking = false;
  /** Bots play until it is the person's turn. They stop if nobody is listening: the game was left or forgotten. */
  async function playBots() {
    if (human === undefined || thinking) return;
    thinking = true;
    while (listeners.size > 0 && game.phase === 'play' && game.turn !== human) {
      const move = await decide(viewFor(game, game.turn));
      if (listeners.size > 0) advance(game.turn, move);
    }
    thinking = false;
  }

  return {
    shared: human === undefined,
    view,
    async play(move) {
      advance(human ?? game.turn, move);
      playBots();
    },
    onChange(listener) {
      listeners.add(listener);
      playBots();
      return () => { listeners.delete(listener); };
    },
  };
}

export function startLocal(
  names: string[],
  store = savedGame,
  seed = randomSeed(),
): Session {
  return begin(createGame(names, seed), store);
}

/** One person against bots. The person gets any seat, so they do not always play in the same place of the round. */
export function startSolo(count: 2 | 4, store = savedGame, seed = randomSeed()): Session {
  const human = (seed >>> 0) % count;
  const names = count === 2 ? ['Rival', 'Rival'] : human < 2 ? [PARTNER, PARTNER, 'Rival 1', 'Rival 2'] : ['Rival 1', 'Rival 2', PARTNER, PARTNER];
  names[human] = 'Vos';
  return begin({ ...createGame(names, seed), human }, store);
}

const PARTNER = 'Compañero';
const randomSeed = () => crypto.getRandomValues(new Int32Array(1))[0]!;

function begin(game: Saved, store: Slot<Saved>): Session {
  store.save(game);
  return localSession(game, store);
}

/** The saved game, or nothing if there is none or this version cannot read it. */
export function resumeLocal(store = savedGame): Session | null {
  const game = store.load();
  try {
    if (game?.weather) replaceRetired(game);
  } catch {
    return null;
  }
  return game && isReadable(game) ? localSession(game, store) : null;
}

export const forgetLocal = (store = savedGame): void => store.save(null);

/** Earlier versions had other weathers. New ones take their place, so the game does not run out of them. */
function replaceRetired(game: Saved): void {
  const retired = ['sun', 'wind', 'winter'];
  const isRetired = (w: string | null) => w !== null && retired.includes(w);
  const { deck, card } = game.weather!;
  const played = game.events.flatMap((e) => (e.type === 'weather' ? [e.weather] : []));
  if (![...deck, card, ...played].some(isRetired)) return;
  const kept = deck.filter((w) => !isRetired(w));
  const unused = CONFIG.weather.cards.filter((w) => !kept.includes(w) && !played.includes(w));
  game.weather = { ...game.weather!, deck: [...unused, ...kept], card: isRetired(card) ? null : card };
  game.events = game.events.filter((e) => e.type !== 'weather' || !isRetired(e.weather));
}

/** Whether this version understands a saved game: its shape, its cards and its weather. */
function isReadable(game: Saved): boolean {
  try {
    const known = new Map(createDeck().map((c) => [c.id, c]));
    const cards = [...game.players.flatMap((j) => [...j.hand, ...j.deck]), ...game.board.map((a) => a.card)];
    const isKnown = (c: Card) => {
      const same = known.get(c.id);
      return same?.type === c.type && (c.type !== 'tree' || (same.type === 'tree' && same.team === c.team && same.value === c.value));
    };
    const weathers: Weather[] = [...CONFIG.weather.cards];
    const { deck, card } = game.weather ?? { deck: [], card: null };
    const { forests } = computeResult(game.board);
    legalMoves(game);
    viewFor(game, game.turn);
    return Array.isArray(game.events)
      && cards.every(isKnown)
      && (game.human === undefined || game.human in game.players)
      && (game.playsLeft === undefined || game.playsLeft > 0)
      && [...deck, ...(card ? [card] : [])].every((w) => weathers.includes(w))
      && Number.isFinite(forests.native.points + forests.exotic.points)
      && (game.phase === 'play' || (game.phase === 'end' && !!game.result));
  } catch {
    return false;
  }
}

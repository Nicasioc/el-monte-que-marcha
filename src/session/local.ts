import { CONFIG, computeResult, createDeck, createGame, legalMoves, play, viewFor } from '../rules/index.ts';
import type { Card, Game, GameOptions, PlayerView, Weather } from '../rules/index.ts';
import type { Session } from './session.ts';
import { slot } from './storage.ts';
import type { Slot } from './storage.ts';

const savedGame = slot<Game>('game');

/** A game that runs on this phone, passed around: the one looking is always the player in turn. */
function localSession(game: Game, store: Slot<Game>): Session {
  const listeners = new Set<(view: PlayerView) => void>();
  const view = () => viewFor(game, game.turn);
  return {
    view,
    async play(move) {
      game = play(game, game.turn, move);
      store.save(game);
      for (const listener of listeners) listener(view());
    },
    onChange(listener) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
  };
}

export function startLocal(
  names: string[],
  options: GameOptions = {},
  store = savedGame,
  seed = crypto.getRandomValues(new Int32Array(1))[0]!,
): Session {
  const game = createGame(names, seed, options);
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
function replaceRetired(game: Game): void {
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
function isReadable(game: Game): boolean {
  try {
    const known = new Map(createDeck().map((c) => [c.id, c]));
    const { duel } = game;
    const cards = [...(duel ? [...duel.row, ...duel.deck] : []), ...game.players.flatMap((j) => [...j.hand, ...j.deck]), ...game.board.map((a) => a.card)];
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
      && (!duel || (duel.playsLeft > 0 && duel.actionsLeft.reduce((a, b) => a + b) === duel.row.length + duel.deck.length))
      && [...deck, ...(card ? [card] : [])].every((w) => weathers.includes(w))
      && Number.isFinite(forests.native.points + forests.exotic.points)
      && (game.phase === 'play' || (game.phase === 'end' && !!game.result));
  } catch {
    return false;
  }
}

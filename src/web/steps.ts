import { lastMoveEvents } from '../rules/index.ts';
import type { GameEvent, PlayerView } from '../rules/index.ts';

/** One thing that happened and how the game looked right after it, before anything it caused. */
export type Step = { event: GameEvent; view: PlayerView };

/** What happened since the player who is looking last played, which they may not have seen. */
export function sinceLastTurn(v: PlayerView): GameEvent[] {
  const mine = v.events.findLastIndex((e) => 'player' in e && e.player === v.me);
  return v.events.slice(mine + 1).filter((e) => e.type !== 'end');
}

/**
 * Splits what one move caused, so each thing can be shown on its own. The last step is always `after`.
 * Returns null when `after` does not come exactly one move later: then there is nothing to tell apart, only to show.
 */
export function stepsBetween(before: PlayerView, after: PlayerView): Step[] | null {
  const seen = before.events.length;
  const fresh = after.events.slice(seen);
  if (fresh.length === 0 || lastMoveEvents(after.events).length !== fresh.length) return null;
  let { weather } = before;
  const arrival = fresh.find((e) => e.type === 'weather');
  const previous = new Map(arrival?.changed.map((a) => [a.card.id, a]));
  // Until the weather comes up, the trees it touches look as they were.
  let board = after.board.map((a) => previous.get(a.card.id) ?? a);
  return fresh.map((event, i) => {
    if (event.type === 'weather') ({ weather, board } = after);
    if (i === fresh.length - 1) return { event, view: after };
    return {
      event,
      view: {
        ...after,
        phase: 'play',
        turn: before.turn,
        weather,
        board,
        events: after.events.slice(0, seen + i + 1),
        result: null,
      },
    };
  });
}

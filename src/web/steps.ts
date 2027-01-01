import { lastMoveEvents } from '../rules/index.ts';
import type { GameEvent, PlayerView } from '../rules/index.ts';

/** One thing that happened and how the game looked right after it, before anything it caused. */
export type Step = { event: GameEvent; view: PlayerView };

/**
 * Splits what one move caused, so each thing can be shown on its own. The last step is always `after`.
 * Returns null when `after` does not come exactly one move later: then there is nothing to tell apart, only to show.
 */
export function stepsBetween(before: PlayerView, after: PlayerView): Step[] | null {
  const seen = before.events.length;
  const fresh = after.events.slice(seen);
  if (fresh.length === 0 || lastMoveEvents(after.events).length !== fresh.length) return null;
  let { weather } = before;
  return fresh.map((event, i) => {
    if (event.type === 'weather') weather = after.weather;
    if (i === fresh.length - 1) return { event, view: after };
    return {
      event,
      view: {
        ...after,
        phase: 'play',
        turn: before.turn,
        players: after.players.map((j) => ({ ...j, team: after.ownTrees ? j.team : null })),
        weather,
        events: after.events.slice(0, seen + i + 1),
        result: null,
      },
    };
  });
}

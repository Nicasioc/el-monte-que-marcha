import { randomFrom } from '../bots/model.ts';
import { think } from '../bots/think.ts';
import type { Move, PlayerView } from '../rules/index.ts';

/** Milliseconds a bot works before letting the screen move, and how many of those stretches it has for a move. */
const STRETCH = 8;
const STRETCHES = 120;

const random = randomFrom(Math.random() * 2 ** 32);

/** What a bot plays, worked out in short stretches so the screen never freezes. On a slow phone it thinks a bit less. */
export async function decide(v: PlayerView): Promise<Move> {
  const thought = think(v, random);
  let { done, value } = thought.next();
  for (let n = 0; !done && n < STRETCHES; n++) {
    await new Promise((resolve) => setTimeout(resolve));
    const until = performance.now() + STRETCH;
    while (!done && performance.now() < until) ({ done, value } = thought.next());
  }
  return value;
}

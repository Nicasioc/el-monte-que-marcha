/** A number from 0 up to, but not including, 1. */
export type Dice = () => number;

/** Mulberry32: a seed always gives the same numbers. It has so few seeds that someone could try them all. */
export function seeded(seed: number): Dice {
  let state = seed | 0;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Shuffles the list in place. */
export function shuffle<T>(list: T[], dice: Dice): void {
  for (let i = list.length - 1; i > 0; i--) {
    const j = Math.floor(dice() * (i + 1));
    [list[i], list[j]] = [list[j]!, list[i]!];
  }
}

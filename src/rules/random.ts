/** Mulberry32 generator. Its state is an integer, so the whole game can be saved. */
export function nextRandom(state: number): { value: number; state: number } {
  const e = (state + 0x6d2b79f5) | 0;
  let t = Math.imul(e ^ (e >>> 15), 1 | e);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return { value: ((t ^ (t >>> 14)) >>> 0) / 4294967296, state: e };
}

/** Shuffles the list in place and returns the new rng state. */
export function shuffle<T>(list: T[], state: number): number {
  for (let i = list.length - 1; i > 0; i--) {
    const r = nextRandom(state);
    state = r.state;
    const j = Math.floor(r.value * (i + 1));
    [list[i], list[j]] = [list[j]!, list[i]!];
  }
  return state;
}

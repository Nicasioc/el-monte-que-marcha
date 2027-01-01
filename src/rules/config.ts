/**
 * The game's numbers, kept together so they can be tuned after simulating or playtesting.
 * The board and the simulation read them from here. The art covers tree values 1 to 5.
 */
export const CONFIG = {
  /** The trees of each team, shared out among its players. */
  values: [1, 2, 3, 3, 4, 5],
  /** Shared out among all players, so there has to be a multiple of 4. */
  actions: { water: 3, pest: 3, transplant: 4, fire: 2 },
  /** Every starting hand has these. They always include a tree, so whoever opens can plant. */
  startingHand: { trees: 2, actions: 1 },
  /** In the surprise ending Winter comes after one of the last moves, never after the very last: how many there are. */
  winterMoves: 6,
  weather: {
    common: ['sun', 'rain', 'drought', 'heat', 'wind', 'mud'] as const,
    /**
     * Turns each weather lasts. It is odd so that it does not always change after the same player: nobody is always
     * last, and the turn order stays untouched.
     */
    turns: 3,
    /** Where in the weather deck each one can come up, counting from 1. */
    frost: [1, 3] as const,
    /** A game has 24 moves, so in the last place it never comes up. */
    winter: [6, 8] as const,
  },
  waterPoints: 1,
  pestPoints: 1,
};

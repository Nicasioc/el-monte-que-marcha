/**
 * The game's numbers, kept together so they can be tuned after simulating or playtesting.
 * The board and the simulation read them from here. The art covers tree values 1 to 5.
 */
export const CONFIG = {
  startingCards: 3,
  /** One tree of each value per copy, for each team. */
  values: [1, 2, 3, 4, 5],
  copies: 2,
  actions: { water: 3, pest: 3, transplant: 4, fire: 2 },
  /** Winter is shuffled into the last cards of the deck; this is how many, Winter included. */
  lastCardsWithWinter: 6,
  /** Starting cards by player count in the surprise ending. Fewer with 4 players, to get more turns. */
  startingCardsWithWinter: { 2: 3, 4: 2 } as Record<number, number>,
  /** When each player has their own trees: the trees of each team, and how many are in every starting hand. */
  ownTrees: { values: [1, 2, 3, 3, 4, 5], startingTrees: 2 },
  weather: {
    common: ['sun', 'rain', 'drought', 'heat', 'wind', 'mud'] as const,
    /**
     * Turns each weather lasts. It is odd so that it does not always change after the same player: nobody is always
     * last, and the turn order stays untouched.
     */
    turns: 5,
    /** Where in the weather deck each one can come up, counting from 1. */
    frost: [1, 3] as const,
    winter: [4, 6] as const,
  },
  waterPoints: 1,
  pestPoints: 1,
};

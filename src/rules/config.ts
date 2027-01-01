/**
 * The game's numbers, kept together so they can be tuned after simulating or playtesting.
 * The board and the simulation read them from here. The art covers tree values 1 to 5.
 */
export const CONFIG = {
  /** The trees of each team, shared out among its players. */
  values: [1, 2, 3, 3, 4, 5],
  /** Shared out among all players, so there has to be a multiple of 4. */
  actions: { water: 3, pest: 3, transplant: 4, fire: 2 },
  /**
   * With 4 players one team opens and closes the round, and the other plays both turns in between. Closing is the better
   * place, so that team starts with fewer cards in hand. Starting hands always include a tree, so the opener can plant.
   */
  table: { outerHand: { trees: 1, actions: 1 }, innerHand: { trees: 2, actions: 2 } },
  /**
   * With 2 players every turn has two cards, except the first and the last one. Whoever plays second starts with more
   * cards in hand, to make up for not opening or closing. Everyone still plays the same number of cards.
   */
  duel: { plays: 2, openerHand: { trees: 2, actions: 2 }, secondHand: { trees: 3, actions: 3 } },
  weather: {
    /** One card of each. There are more than the changes in a game, so some never come up. */
    cards: ['rain', 'drought', 'heat', 'mud', 'spring', 'frost', 'hail', 'dew', 'regrowth'] as const,
    /**
     * Turns each weather lasts. It is odd so that it does not always change after the same player: nobody is always
     * last, and the turn order stays untouched.
     */
    turns: 3,
    /** Printed values of the trees that hail weakens and dew strengthens. */
    hail: [4, 5],
    dew: [1, 2],
  },
  /** What water adds and pest takes, and the same with rain and with heat. */
  actionPoints: 2,
  boostedPoints: 3,
};

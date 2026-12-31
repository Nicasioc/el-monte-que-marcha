# El Monte que marcha

Web version of a board game: native trees against exotic ones, for 2 or 4 players.

So far it holds the rules (`src/rules`), with no screen or connection.

The code is in English; the texts players read will be in Spanish.

## Development

Requires Node 22.18 or newer.

```sh
npm install
npm test            # rules tests
npm run typecheck
npm run simulate    # automatic games to check the balance
```

## Rules the original rulebook left open

- **Fire:** a burnt tree is worth 0, stays in place and still connects the forest. The tree with the highest current
  strength in each team burns, counting water and pest and skipping burnt ones. Then another card is drawn and played.
- **Fire in the deal or with no trees on the board:** it goes back into the deck, which is reshuffled, and another card
  is drawn.
- **2 players:** one player per team.
- **Hand:** you choose among your four cards. If the opener has no trees, they swap their hand.
- **Placement:** next to any tree, not diagonally, with no board limit.
- **Water and pest:** they add up, never below 0, and travel with the tree when it is transplanted. They have no effect
  on a burnt tree.
- **No legal move:** you discard a card.
- **Ending:** each team's forest with the most points counts. On equal points the one with more trees wins; if that is
  equal too, it is a tie.

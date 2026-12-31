# El Monte que marcha

Web version of a board game: native trees against exotic ones, for 2 or 4 players.

For now it is played on a single phone that is passed around. Online play is still to come.

Play it at https://nicasioc.github.io/el-monte-que-marcha/ (every merge to `main` updates it).

The code is in English; the texts players read are in Spanish.

- `src/rules`: the rules, with no screen code. Quantities and values live in `config.ts`.
- `src/web`: the board. Each card is an SVG in `src/web/cards`.

## Development

Requires Node 22.18 or newer.

```sh
npm install
npm run dev         # the board, in the browser
npm run build       # static page in dist/
npm test            # rules tests
npm run typecheck
npm run simulate    # automatic games to check the balance
```

## Rules the original rulebook left open

- **Fire** (changes the original rule, where it triggered by itself and burned the strongest tree of each team): it is
  kept in hand and played on any unburnt tree. The tree stays in place, is worth 0 and stops connecting the forest.
- **2 players:** one player per team.
- **Hand:** you choose among your four cards. If the opener has no trees, they swap their hand.
- **Placement:** next to any tree, not diagonally, with no board limit.
- **Water and pest:** they add up, never below 0, and travel with the tree when it is transplanted. They have no effect
  on a burnt tree.
- **Surprise ending (optional, on trial):** the Winter card goes among the last 6 cards of the deck and ends the game
  when drawn. With 4 players you start with 2 cards instead of 3.
- **Weather deck (optional, on trial):** 8 cards; one is turned over every 5 turns, and turns always alternate. Frost
  comes up among the first 3, and Winter, which ends the game, in place 4, 5 or 6. In the frost, trees the deck cannot
  replace are kept. It cannot be combined with the surprise ending.
- **No legal move:** you discard a card.
- **Ending:** each team's forest with the most points counts. On equal points the one with more trees wins; if that is
  equal too, it is a tie.

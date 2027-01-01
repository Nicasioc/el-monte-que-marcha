# El Monte que marcha

A card game for 2 or 4 players: native trees against exotic ones. Each team plants, waters and moves trees to grow the
strongest forest, and burns the other team's. The game is in Spanish.

**[Play it in the browser](https://nicasioc.github.io/el-monte-que-marcha/)**, passing one phone around.

## How to play

Each player belongs to a team, natives or exotics, and plays two kinds of cards: trees of that team and actions.

- **Tree** (worth 1 to 5): goes next to any tree on the table, not diagonally.
- **Water:** a tree gains 2 points.
- **Pest:** a tree loses 2 points, never going below 0.
- **Transplant:** swaps two neighbouring trees.
- **Fire:** burns a tree. It stays in place, but it is worth 0 and no longer connects the forest.

**With 4 players**, each one has a deck of their own. On your turn you draw a card and play one. Teammates face each other.

**With 2 players**, you hold your 6 trees from the start, and there are 3 actions face up on the table for both. When
someone uses one, another takes its place. Each player uses 6 in the whole game. The opener plays one card, and from then
on every turn has two.

A forest is a group of trees of the same team that touch side to side. When all the cards have been played, each team
counts its best forest, and the one with the most points wins. If they are equal, the one with more trees wins.

### Weather deck

An optional variant: the weather changes every 3 turns, or every 2 with 2 players. Some weathers alter the cards while
they last, like rain, which makes water worth 3, and others touch the trees on the table when they arrive, like hail.
There are 9, and not all of them come up in each game.

## Run it locally

You need Node 22.18 or newer.

```sh
npm install
npm run dev
```

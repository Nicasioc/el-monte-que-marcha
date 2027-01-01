# El Monte que marcha

A card game for 2 or 4 players: native trees against exotic ones. Each team plants, waters and moves trees to grow the
strongest forest, and burns the other team's. The game is in Spanish.

**[Play it in the browser](https://nicasioc.github.io/el-monte-que-marcha/)**, passing one phone around.

## How to play

Each player belongs to a team, natives or exotics, and has a deck with trees of that team and actions. Teammates face
each other. On your turn you draw a card and play one:

- **Tree** (worth 1 to 5): goes next to any tree on the table, not diagonally.
- **Water:** a tree gains 1 point.
- **Pest:** a tree loses 1 point, never going below 0.
- **Transplant:** swaps two neighbouring trees.
- **Fire:** burns a tree. It stays in place, but it is worth 0 and no longer connects the forest.

A forest is a group of trees of the same team that touch side to side. When all the cards have been played, each team
counts its best forest, and the one with the most points wins. If they are equal, the one with more trees wins.

### Variants

- **Surprise ending:** Winter comes without warning after one of the last moves, and ends the game.
- **Weather deck:** the weather changes every 3 turns and alters the cards. With wind, for example, fire also burns a
  neighbouring tree. The game ends if Winter arrives.

Both can be played together: the weather changes and Winter comes without warning.

## Run it locally

You need Node 22.18 or newer.

```sh
npm install
npm run dev
```

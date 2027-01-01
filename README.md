# El Monte que marcha

A card game for 2 or 4 players: native trees against exotic ones. Each team plants, waters and moves trees to grow the
strongest forest, and burns the other team's. The game is in Spanish.

**[Play it in the browser](https://nicasioc.github.io/el-monte-que-marcha/)**, passing one phone around.

## How to play

Each player belongs to a team, natives or exotics, and keeps it secret. On your turn you draw a card and play one:

- **Tree** (worth 1 to 5): goes next to any tree on the table, not diagonally.
- **Water:** a tree gains 1 point.
- **Pest:** a tree loses 1 point, never going below 0.
- **Transplant:** swaps two neighbouring trees.
- **Fire:** burns a tree. It stays in place, but it is worth 0 and no longer connects the forest.

A forest is a group of trees of the same team that touch side to side. When all the cards have been played, each team
counts its best forest, and the one with the most points wins. If they are equal, the one with more trees wins.

### Variants

- **Own trees:** players only get trees of their team, with 6 per team, and everyone knows who is on each side. The game is
  shorter.
- **Surprise ending:** the Winter card is hidden among the last 6 cards, and the game ends as soon as someone draws it.
- **Weather deck:** the weather changes every 5 turns and alters the cards. With wind, for example, fire also burns a
  neighbouring tree. The game ends when Winter arrives.

## Run it locally

You need Node 22.18 or newer.

```sh
npm install
npm run dev
```

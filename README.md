# El Monte que marcha

A card game for 2 or 4 players: native trees against exotic ones. Each team plants, waters and moves trees to grow the
strongest forest, and burns the other team's. The game is in Spanish.

**[Play it in the browser](https://nicasioc.github.io/el-monte-que-marcha/)**, in any of three ways:

- **Against bots**, alone. With 4 players, one of them is on your team.
- **On one phone**, passing it around.
- **Online**, each player on their own phone. Whoever makes the game sends a link, and it starts when everyone is in.

## How to play

Each player belongs to a team, natives or exotics, and has a deck with trees of that team and actions. On your turn
you draw a card and play one, or two and two when there are 2 players:

- **Tree** (worth 1 to 5): goes next to any tree on the table, not diagonally.
- **Water:** a tree gains 2 points.
- **Pest:** a tree loses 2 points, never going below 0.
- **Transplant:** swaps two neighbouring trees.
- **Fire:** burns a tree. It stays in place, but it is worth 0 and no longer connects the forest.

With 4 players, teammates sit side by side: one team opens and closes every round, and the other plays the two turns in
between. The team that opens starts with 2 cards each, and the other one with 4. Everyone plays 6 in the whole game.

With 2 players, the opener plays a single card in the first turn and in the last one, and starts with 4 cards. The other
player starts with 6. Both play 12 in the whole game.

A forest is a group of trees of the same team that touch side to side. When all the cards have been played, each team
counts its best forest, and the one with the most points wins. If they are equal, the one with more trees wins.

### Weather deck

The weather changes every 3 turns. Some weathers alter the cards while they last, like rain, which makes water worth 3,
and others touch the trees on the table when they arrive, like hail. There are 9: 7 come up in each game with 4 players,
and 4 with 2.

## Run it locally

You need Node 22.18 or newer.

```sh
npm install
npm run dev
npm run server # only for online games
```

[How online games work](docs/server.md) explains the server, where it runs and how it is published.

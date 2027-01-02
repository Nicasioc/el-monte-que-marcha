# El Monte que marcha

Browser board game in plain TypeScript and SVG, built with Vite. No framework and no server.

## Commands

```sh
npm run dev         # play it locally
npm test            # rules tests
npm run typecheck
npm run build       # static page in dist/
npm run simulate    # automatic games to check the balance: [games]
npm run screenshots # the card gallery on a phone and on a computer, in screenshots/
```

## Conventions

- Everything in the repository is in English: code, comments, tests, commits, branches, pull requests, issues and docs.
- The texts players read are in Rioplatense Spanish (`vos`).
- The README presents the game as it is today. No history, plans or working notes there.
- Drawings are one SVG per card in `src/web/cards`; replacing a file changes the card.
- Everything on the screen has to tell the player something. If it is not clear what, take it out.
- After touching a drawing, run `npm run screenshots`, look at them and fix what is hard to read before showing them.
  They need Chromium: `npx playwright-core install chromium`, or an existing one in `CHROMIUM_PATH`.

## Changing the screen

Before adding or changing anything a player sees (a mark, a text, a button, a color, a movement), read `docs/ux.md` and
put each element you touch through its five questions. Fix what fails before showing it. The pull request says what each
element tells the player. If a decision changes one of the rules, update the guide in the same pull request.

## Balance

`npm run simulate` compares three kinds of players. Only the last one looks ahead: the others do not show how much it is
worth to play last. Before changing a rule for its balance, check it with the one that looks ahead, which is the bot.

## Layout

- `src/rules`: the rules, with no screen code. `play` takes a game and returns a new one without changing the original.
  The state is plain JSON and includes the random generator, so a seed always gives the same game.
- `src/rules/config.ts`: every number that affects the balance.
- `src/session`: what sits between the screen and a game. A `Session` gives the current view, takes moves and tells
  when something changes. `local.ts` runs the game on this phone and saves it, passed around or with bots in
  every seat but one; online play goes here too. Bots play only while someone listens, and the screen sets the pace.
- `src/session/room.ts`: the phones that opened the same link, connected straight to each other with Trystero. Public
  relays only introduce them, and the code in the link is the key. There is no lobby. The phone that made the link is the
  host and keeps what everyone shares; a phone that wakes up with its connections dead comes in again by itself.
  `VITE_RELAYS` points to other relays, separated by commas, to try it without the public ones.
- `src/connection`: `connection.html`, a page to try that connection between real phones. It is published, without a link
  from the game, and goes away once the game is played online.
- `src/bots`: how bots choose. `think.ts` only takes a `PlayerView`: it deals the hidden cards at random in ways that fit
  what was seen, plays those games to the end and keeps the move that wins the most. `model.ts` is a fast copy of the
  rules for that: a change in `src/rules` has to go there too, and a test fails if they differ.
- `src/web`: the board. It only knows a `Session` and its `PlayerView`, which leaves out other players' hands
  and the order of the decks. It never touches a `Game`: previews come from `boardAfter`, which works from the view.
  `stage.ts` holds every animation and its timing: the board is drawn as it ends up and moving copies cover it meanwhile.
  `steps.ts` splits a change into the things to show one at a time, and tells what happened since a player last played.
- The forest that counts for each team is always outlined on the board. A tree about to be planted is faint and already
  inside the line of its team if it adds to that forest. Until a move is confirmed the rest of the board and the score
  stay as they are: only the confirm button tells how the points would change.
- Each team has one color for what marks it, the same in every weather: the line of its forest and the name of who plays.
  `--accent` belongs to the weather and never says whose turn it is.
- `src/web/scene.ts`: the forest around the game, which the weather in play dresses: the ground, what falls from the sky
  and the trees of the cover. Each weather has its palette at the top of `style.css`. The ground moves and zooms with the
  board, so it is a square that repeats without a seam; what falls stays still on the screen.
- `src/gallery`: a page with every card in every state at three sizes, for development only: `gallery.html` under
  `npm run dev`. It draws with the same functions as the board, in `src/web/cards.ts`. A test fails if a card is missing.
- `.github/workflows/pages.yml`: checks every pull request and publishes `main` to GitHub Pages. The site lives in a
  subfolder, so asset paths have to stay relative.

## Rules that are easy to get wrong

- Players only get trees of their team. Each one has a deck of their own, all with the same number of trees and actions, so
  everyone plays the same number of cards and nobody plays two turns in a row. Nothing may change how many cards someone has.
- With 2 players turns have two cards, except the first and the last one, and whoever plays second starts with a larger
  hand and a smaller deck. `Game.playsLeft` is only there in those games: one without it was saved by an earlier version
  and goes on with one card per turn.
- Teams are in plain sight. With 4 players teammates sit side by side, the first two names against the last two, and the
  second of a pair opens: one team opens and closes each round, with a smaller starting hand, and the other plays in
  between. Games saved by earlier versions have them facing each other and go on that way.
- Starting hands always include trees, so the opener can plant.
- Tokens travel with a transplanted tree and have no effect on a burnt one. Water and pest cannot be played on a burnt tree.
- A player discards only when no card in hand can be played.
- Equal points and equal trees is a tie.
- A saved game outlives the version that wrote it. If the shape of `Game` changes, keep old saves readable;
  `resumeLocal` drops the ones that are not.
- **Weather deck:** always part of the game; only games saved by earlier versions can lack it. It has 9 cards, one
  every 3 turns, so 7 come up with 4 players and 4 with 2. Hail, dew and regrowth change the board when they arrive,
  after the move: their event keeps the trees as they were, and `steps.ts` uses them to show the move on its own first.

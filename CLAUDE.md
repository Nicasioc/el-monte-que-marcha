# El Monte que marcha

Browser board game in plain TypeScript and SVG, built with Vite. No framework and no server.

## Commands

```sh
npm run dev         # play it locally
npm test            # rules tests
npm run typecheck
npm run build       # static page in dist/
npm run simulate    # automatic games to check the balance: [games] [ownTrees|winter|weather]
npm run screenshots # the card gallery on a phone and on a computer, in screenshots/
```

## Conventions

- Everything in the repository is in English: code, comments, tests, commits, branches, pull requests, issues and docs.
- The texts players read are in Rioplatense Spanish (`vos`).
- The README presents the game as it is today. No history, plans or working notes there.
- Drawings are one SVG per card in `src/web/cards`; replacing a file changes the card.
- After touching a drawing, run `npm run screenshots`, look at them and fix what is hard to read before showing them.
  They need Chromium: `npx playwright-core install chromium`, or an existing one in `CHROMIUM_PATH`.

## Layout

- `src/rules`: the rules, with no screen code. `play` takes a game and returns a new one without changing the original.
  The state is plain JSON and includes the random generator, so a seed always gives the same game.
- `src/rules/config.ts`: every number that affects the balance.
- `src/session`: what sits between the screen and a game. A `Session` gives the current view, takes moves and tells
  when something changes. `local.ts` runs the game on this phone and saves it; online play or bots go here too.
- `src/web`: the board. It only knows a `Session` and its `PlayerView`, which leaves out other players' hands and teams
  and the deck order. It never touches a `Game`: previews come from `boardAfter`, which works from the view.
  `stage.ts` holds every animation and its timing: the board is drawn as it ends up and moving copies cover it meanwhile.
  `steps.ts` splits a change into the things to show one at a time.
- `src/gallery`: a page with every card in every state at three sizes, for development only: `gallery.html` under
  `npm run dev`. It draws with the same functions as the board, in `src/web/cards.ts`. A test fails if a card is missing.
- `.github/workflows/pages.yml`: checks every pull request and publishes `main` to GitHub Pages. The site lives in a
  subfolder, so asset paths have to stay relative.

## Rules that are easy to get wrong

- With 2 players there is one per team. Turns always alternate: nobody plays twice in a row.
- If the opener has no trees, they swap their hand until they do.
- Tokens travel with a transplanted tree and have no effect on a burnt one.
- A player discards only when no card in hand can be played.
- Equal points and equal trees is a tie.
- A saved game outlives the version that wrote it. If the shape of `Game` changes, keep old saves readable;
  `resumeLocal` drops the ones that are not.
- **Variants** are off by default and cannot be combined; they are the options of `createGame`.
  - `ownTrees`: each player has a share of their own, which `createGame` stacks into the one deck in turn order. Anything
    that draws out of turn or reshuffles would break it. Teams are visible and, with 4 players, sit alternated.
  - `winter`: with 4 players, hands start with 2 cards instead of 3.
  - `weather`: 8 cards. Frost comes among the first 3 and Winter in place 4, 5 or 6. Frost acts once, replacing the
    trees in every hand; those the deck cannot replace are kept.

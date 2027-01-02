# The server of online games

How online games work, where they run and what to do when something goes wrong.

## Where things are

| Piece | Where |
| --- | --- |
| The page | GitHub Pages |
| The server | The function `play` of the Neon project `el-monte-que-marcha`, in `aws-us-east-1` |
| The games | The table `rooms` of the Postgres in that project, which the server creates by itself |
| The address of the server | `VITE_SERVER`, in `.env.production` and `.env.development`. Without it, the page does not offer online games |
| The key to publish it | The secret `NEON_API_KEY` of the repository, which only reaches that project |

Neon Functions are not in every region: `aws-sa-east-1`, which is closer to the players, does not have them.

## A game, from start to end

1. Whoever makes the game gets a random code, which goes in the link after the `#`. The phone connects and sends the code,
   its key, a name and how many play.
2. The others open the link and do the same, without the number. Seats go in order of arrival. With 4, the first two are
   a team.
3. When all the seats are taken, the server deals and sends each phone its `PlayerView`.
4. A move goes with `at`, the moment the player was looking at. The server plays it only if the game is still there, so
   one sent twice is played once. Then everyone gets their new view.
5. At the end, anyone can start another game with the same players.

The key is random, is kept in each phone and is what gives a seat back to its player. Nobody else ever receives it.

Phones connect again by themselves, because connections are cut all the time: when the phone sleeps, when the network
changes and when Neon stops a copy of the server.

## The messages

They are in `src/session/protocol.ts`, as JSON. Besides, a phone sends `ping` and gets `pong`, to know whether the
connection is alive.

| From the phone | What it does |
| --- | --- |
| `enter` | Takes a seat or comes back to it. With `count`, makes the game |
| `play` | Plays a card |
| `again` | Deals another game once this one is over |
| `look` | Asks for the game as it is, when someone touches a phone after a while |

| From the server | What it says |
| --- | --- |
| `waiting` | Who is in and how many are needed |
| `view` | What this player can see now |
| `refused` | Why not: `missing`, `full`, `busy`, `version` or `illegal` |

Raise `VERSION` when the messages, the rules or the shape of `PlayerView` change. Phones with the old page are asked to
reload. Games that were being played go on, so the server has to be able to read a `Room` saved in the last 7 days.

## Several copies at once

Neon starts and stops copies of the server as it needs, and two players of a game can be in different ones. A game is only
true in the database:

- Each change raises `change`, and a write over an older one fails and starts over with the new one.
- A copy tells its own players at once, and looks every second for what the others wrote.
- After 15 minutes without moves it stops looking, so the database can sleep. It looks again when someone comes in, plays
  or touches their phone.

## Security

Everything that arrives is untrusted. Every move goes through the rules on the server, and what is saved is built from
the game, never copied from a message. A phone only receives what its player can see.

The deal has no seed: there are so few that a player could try them all until one gave their hand, and learn the others.

| Limit | Value | Why |
| --- | --- | --- |
| Length of a message | 2000 characters | No move is longer |
| Messages waiting in a connection | 20 | A phone sends one at a time |
| Time to send `enter` | 10 seconds | Connections that never say who they are |
| Rooms used in an hour | 500, for everyone together | So those of a week fit in the free database |
| Life of a room | 7 days since the last change | Abandoned games |

Two things are not covered. Someone determined could use up the 500 rooms, and nobody could make a new game for a while.
They could also keep the server busy until the free hours of the month run out. The first could be solved with a limit for
each address, and the second needs accounts or a service in front.

## What it costs

Nothing, on the [free plan of Neon](https://neon.com/docs/introduction/plans). It has 100 hours of compute a month for each
project, which at the size of this database are 400 hours with someone playing. If they run out, online games stop until the
next month, and the other ways to play go on.

## Work on it

```sh
npm run server   # on this computer, with the games in memory
npm run dev      # the page, which already points to it
npm test
```

With `DATABASE_URL`, both the server and its tests use that Postgres, and the tests run two copies of the server over it.

## Publish it

Merging to `main` does it: `.github/workflows/pages.yml` checks everything, publishes the server, waits for the previous one
to stop, plays whole games against the new one and publishes the page last. For a moment the new server works with the old
page, and if `VERSION` went up, that page asks to reload until the new one is out.

Running the workflow by hand on another branch publishes its server too, and there is only one: real games would use it.

## When something goes wrong

- **Publishing failed:** look at the job `server` of the workflow. If the server was published and its test failed, the page
  is still the old one. Running the failed jobs again is safe.
- **Nobody can connect:** look at the project in the [Neon console](https://console.neon.tech): whether the hours of the month
  ran out, and the logs of the function `play`. A `SyntaxError` or a `TypeError` there can come from a message that made no
  sense, which the tests also send.
- **Go back to an earlier version:** revert the pull request. Everything is published again.

## Set it up again from nothing

1. Create a project in Neon, in a region with Functions.
2. In its **Integrations**, connect GitHub with this repository. That creates `NEON_API_KEY`.
3. Put the id of the project in the workflow.
4. Run the workflow. The address of the function is in the output of the job `server`. Its test fails this first time,
   because it still uses the old address.
5. Put that address in `.env.production`, starting with `wss://`, and merge.

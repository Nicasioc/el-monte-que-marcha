// Simulates games to check the balance: node scripts/simulate.ts [games] [ownTrees|winter|weather]
import { computeResult, createGame, legalMoves, play } from '../src/rules/index.ts';
import type { Move, Game } from '../src/rules/index.ts';

type Strategy = (p: Game) => Move;
const randomly: Strategy = (p) => {
  const o = legalMoves(p);
  return o[Math.floor(Math.random() * o.length)]!;
};
/** Picks the move that most improves its team's lead, without looking ahead. */
const greedy: Strategy = (p) => {
  const { team } = p.players[p.turn]!;
  const rival = team === 'native' ? 'exotic' : 'native';
  let bestMoves: Move[] = [];
  let max = -Infinity;
  for (const j of legalMoves(p)) {
    // With an empty deck the simulation cannot peek at the next card.
    const { forests } = computeResult(play({ ...p, deck: [] }, p.turn, j).board);
    const diff = forests[team].points - forests[rival].points;
    if (diff > max) [max, bestMoves] = [diff, []];
    if (diff === max) bestMoves.push(j);
  }
  return bestMoves[Math.floor(Math.random() * bestMoves.length)]!;
};

const total = Number(process.argv[2] ?? 300);
const options = { ownTrees: process.argv[3] === 'ownTrees', winter: process.argv[3] === 'winter', weather: process.argv[3] === 'weather' };
for (const [name, strategy] of [['random', randomly], ['greedy', greedy]] as const) {
  for (const count of [2, 4]) {
    const c = { native: 0, exotic: 0, tie: 0, first: 0, discards: 0, turns: 0, maxSide: 0, side: 0 };
    for (let s = 0; s < total; s++) {
      let p = createGame(Array.from({ length: count }, (_, i) => `J${i}`), s, options);
      const opener = p.players[p.turn]!.team;
      while (p.phase !== 'end') p = play(p, p.turn, strategy(p));
      const g = p.result!.winner;
      c[g]++;
      if (g === opener) c.first++;
      c.discards += p.events.filter((e) => e.type === 'discarded').length;
      c.turns += p.events.filter((e) => 'player' in e && e.type !== 'winter' && e.type !== 'hand-swap').length / count / total;
      const span = (v: number[]) => Math.max(...v) - Math.min(...v) + 1;
      const side = Math.max(span(p.board.map((a) => a.x)), span(p.board.map((a) => a.y)));
      c.side += side / total;
      c.maxSide = Math.max(c.maxSide, side);
    }
    console.log(`${name}, ${count} players (${total} games):`, c);
  }
}

import { CONFIG } from './config.ts';
import { TEAMS } from './types.ts';
import type { Tree, Team, Forest, Result } from './types.ts';

export function strength(a: Tree): number {
  if (a.burnt) return 0;
  const { waterPoints, pestPoints } = CONFIG;
  return Math.max(0, a.card.value + a.waterings * waterPoints - a.pests * pestPoints);
}

export const areNeighbours = (a: { x: number; y: number }, b: { x: number; y: number }): boolean =>
  Math.abs(a.x - b.x) + Math.abs(a.y - b.y) === 1;

/** Groups of same-team trees that touch side to side. A burnt tree neither connects nor counts. */
export function forests(board: Tree[], team: Team): Forest[] {
  const unvisited = new Set(board.filter((a) => a.card.team === team && !a.burnt));
  const groups: Forest[] = [];
  for (const origin of unvisited) {
    unvisited.delete(origin);
    const group = [origin];
    for (const current of group) {
      for (const other of unvisited) {
        if (areNeighbours(current, other)) {
          unvisited.delete(other);
          group.push(other);
        }
      }
    }
    groups.push({
      team,
      trees: group.map((a) => a.card.id),
      points: group.reduce((s, a) => s + strength(a), 0),
    });
  }
  return groups;
}

/** Most points; on equal points, most trees. */
const compare = (a: Forest, b: Forest): number =>
  b.points - a.points || b.trees.length - a.trees.length;

export function computeResult(board: Tree[]): Result {
  const best = {} as Record<Team, Forest>;
  for (const team of TEAMS) {
    best[team] = forests(board, team).sort(compare)[0] ?? { team, trees: [], points: 0 };
  }
  const c = compare(best.native, best.exotic);
  return { winner: c < 0 ? 'native' : c > 0 ? 'exotic' : 'tie', forests: best };
}

import {incidentWalls} from '../model/plan';
import type {NodeId, Plan, WallId} from '../model/types';
import {findChains} from './chains';
import {solveWalls} from './solve';
import type {Solution, SolveOptions} from './types';

/**
 * Walls to re-solve after nodes move (spec §6.9):
 *   C  = walls incident to the moved nodes (their direction or length changed)
 *   N  = endpoints of C (their junctions see a changed wall)
 *   D0 = walls incident to N (their cuts at N may change)
 *   D  = D0 plus every wall in any chain containing a wall of D0 (collapse reaches along chains)
 */
export function dirtyWalls(plan: Plan, movedNodes: NodeId[]): Set<WallId> {
  const N = new Set<NodeId>();
  for (const n of movedNodes) {
    for (const w of incidentWalls(plan, n)) {
      N.add(w.a);
      N.add(w.b);
    }
  }
  const D0 = new Set<WallId>();
  for (const n of N) {
    for (const w of incidentWalls(plan, n)) {
      D0.add(w.id);
    }
  }
  const D = new Set(D0);
  for (const chain of findChains(plan)) {
    if (chain.walls.some(id => D0.has(id))) {
      chain.walls.forEach(id => D.add(id));
    }
  }
  return D;
}

export function solveIncremental(
  plan: Plan,
  prev: Solution,
  movedNodes: NodeId[],
  opts: SolveOptions = {},
): {solution: Solution; changed: Set<WallId>} {
  const changed = dirtyWalls(plan, movedNodes);
  return {solution: solveWalls(plan, changed, prev, opts), changed};
}

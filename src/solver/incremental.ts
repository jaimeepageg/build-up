import {incidentWalls} from '../model/plan';
import type {NodeId, Plan, WallId} from '../model/types';
import {findChains} from './chains';
import {solveWalls} from './solve';
import type {Solution, SolveOptions} from './types';

/**
 * Walls to re-solve after nodes move:
 * - touchedNodes: both ends of every wall at a moved node. Those walls changed direction or length,
 *   so the junctions at both their ends see a changed wall.
 * - nearWalls: every wall at a touched node, because its cuts there may change.
 * - dirty: nearWalls plus every wall of any chain containing one of them, because collapse re-joins
 *   walls along a whole chain.
 */
export function dirtyWalls(plan: Plan, movedNodes: NodeId[]): Set<WallId> {
  const touchedNodes = new Set<NodeId>();
  for (const n of movedNodes) {
    for (const w of incidentWalls(plan, n)) {
      touchedNodes.add(w.a);
      touchedNodes.add(w.b);
    }
  }
  const nearWalls = new Set<WallId>();
  for (const n of touchedNodes) {
    for (const w of incidentWalls(plan, n)) {
      nearWalls.add(w.id);
    }
  }
  const dirty = new Set(nearWalls);
  for (const chain of findChains(plan)) {
    if (chain.walls.some(id => nearWalls.has(id))) {
      chain.walls.forEach(id => {
        dirty.add(id);
      });
    }
  }
  return dirty;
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

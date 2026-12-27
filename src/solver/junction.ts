import { nodePos, incidentWalls } from '../model/plan';
import { NodeId, Plan, WallId } from '../model/types';
import { WallFrame, outgoing } from './frame';
import { freeEndCut } from './cuts';
import { joinPair } from './join';
import { NodeJunction, SolveOptions, uniformCuts } from './types';

/** Cuts for every (non-collapsed) wall at a node, dispatched by the node's degree. */
export function solveJunction(plan: Plan, nodeId: NodeId, frames: Map<WallId, WallFrame | null>, opts: SolveOptions): NodeJunction {
  const node = nodePos(plan, nodeId);
  const fs = incidentWalls(plan, nodeId).map(w => frames.get(w.id)).filter((f): f is WallFrame => !!f);
  const j: NodeJunction = { nodeId, cuts: new Map(), flags: [] };
  if (fs.length === 1) {
    j.cuts.set(fs[0].wall.id, uniformCuts([[freeEndCut(node, outgoing(fs[0], nodeId))]]));
  } else if (fs.length === 2) {
    const [A, B] = fs;
    const r = joinPair(
      { frame: A, uOut: outgoing(A, nodeId), mirrored: false },
      { frame: B, uOut: outgoing(B, nodeId), mirrored: false },
      node, opts, null,
    );
    j.cuts.set(A.wall.id, r.a);
    j.cuts.set(B.wall.id, r.b);
    j.flags.push(...r.flags.map(f => ({ ...f, nodeId })));
  } else if (fs.length > 2) {
    throw new Error('unsupported'); // T and higher-degree junctions arrive in Task 7
  }
  return j;
}

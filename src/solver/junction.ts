import { nodePos, incidentWalls } from '../model/plan';
import { NodeId, Plan, WallId } from '../model/types';
import { WallFrame, outgoing, sidesAgree } from './frame';
import { freeEndCut } from './cuts';
import { JoinEnd, joinPair } from './join';
import { isSymmetric } from '../model/buildups';
import { zoneThicknesses } from '../model/zones';
import { STRUCTURE_ZONE } from '../model/types';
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
    const ends = orientPair(A, B, nodeId);
    if (!ends) {
      j.cuts.set(A.wall.id, uniformCuts([[freeEndCut(node, outgoing(A, nodeId))]]));
      j.cuts.set(B.wall.id, uniformCuts([[freeEndCut(node, outgoing(B, nodeId))]]));
      j.flags.push({
        kind: 'sides-disagree', severity: 'error', at: node, nodeId, wallIds: [A.wall.id, B.wall.id],
        message: 'exterior sides disagree, flip one',
      });
    } else {
      j.primary = choosePrimary(plan, nodeId, A, B);
      const r = joinPair(ends[0], ends[1], node, opts, j.primary);
      j.cuts.set(A.wall.id, r.a);
      j.cuts.set(B.wall.id, r.b);
      j.flags.push(...r.flags.map(f => ({ ...f, nodeId })));
    }
  } else if (fs.length > 2) {
    throw new Error('unsupported'); // T and higher-degree junctions arrive in Task 7
  }
  return j;
}

/**
 * Join ends for two walls at a node, mirroring a symmetric wall if that makes the exterior sides
 * agree. Null when the sides disagree and neither wall can be mirrored.
 */
export function orientPair(A: WallFrame, B: WallFrame, nodeId: NodeId): [JoinEnd, JoinEnd] | null {
  const end = (f: WallFrame, mirrored: boolean): JoinEnd => ({ frame: f, uOut: outgoing(f, nodeId), mirrored });
  if (sidesAgree(A.wall, B.wall, nodeId)) return [end(A, false), end(B, false)];
  if (isSymmetric(B.buildUp)) return [end(A, false), end(B, true)];
  if (isSymmetric(A.buildUp)) return [end(A, true), end(B, false)];
  return null;
}

/** Which wall's structure runs through: override, else the thicker structure, else the lower id. */
export function choosePrimary(plan: Plan, nodeId: NodeId, A: WallFrame, B: WallFrame): WallId {
  const o = plan.primaryOverride.get(nodeId);
  if (o === A.wall.id || o === B.wall.id) return o;
  const ta = zoneThicknesses(A.buildUp)[STRUCTURE_ZONE], tb = zoneThicknesses(B.buildUp)[STRUCTURE_ZONE];
  if (ta !== tb) return ta > tb ? A.wall.id : B.wall.id;
  return Math.min(A.wall.id, B.wall.id);
}

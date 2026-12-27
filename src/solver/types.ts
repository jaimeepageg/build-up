import type {Vec2} from '../geom2d/vec';
import type {HalfPlane} from '../geom2d/halfplane';
import type {NodeId, WallId} from '../model/types';

/** OR of convex regions; each region is the AND of its half-planes. [[]] means no constraint. */
export type Cut = HalfPlane[][];
/** One cut per zone (length 8), indexed by the wall's actual zone. */
export type ZoneCuts = Cut[];

export type FlagKind =
  | 'sides-disagree'
  | 'fold-back'
  | 'degree-4'
  | 'crossing'
  | 'overlap'
  | 'airtight-step'
  | 'collapse-unresolved';

export interface Flag {
  kind: FlagKind;
  severity: 'error' | 'info';
  at: Vec2;
  nodeId?: NodeId;
  wallIds: WallId[];
  message: string;
}

export interface WallSolution {
  wallId: WallId;
  /** zones[k] = convex pieces (CCW) of zone k; possibly empty. */
  zones: Vec2[][][];
}

export interface NodeJunction {
  nodeId: NodeId;
  cuts: Map<WallId, ZoneCuts>;
  /** The wall whose structure runs through, at a two-wall corner. */
  primary?: WallId;
  flags: Flag[];
}

export interface Solution {
  walls: Map<WallId, WallSolution>;
  junctions: Map<NodeId, NodeJunction>;
  /** Flags raised while resolving each chain, keyed by the chain's lowest wall id (for incremental reuse). */
  chainFlags: Map<WallId, Flag[]>;
  /** All flags, in a canonical order. */
  flags: Flag[];
}

export interface SolveOptions {
  /** Default 'butt'. 'mitre' exists so tests can compare against a pure zone mitre (invariant 3). */
  structureJoint?: 'butt' | 'mitre';
}

export const ZONE_COUNT = 8;
export function noCut(): Cut {
  return [[]];
}
export function uniformCuts(c: Cut): ZoneCuts {
  return Array.from({length: ZONE_COUNT}, () => c);
}

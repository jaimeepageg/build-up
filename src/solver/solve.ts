import { Plan, WallId } from '../model/types';
import { WallFrame, wallFrame } from './frame';
import { solveJunction } from './junction';
import { findChains, resolveChain } from './chains';
import { detectCrossings, detectOverlaps } from './flags';
import { Solution, SolveOptions } from './types';

export function solveAll(plan: Plan, opts: SolveOptions = {}): Solution {
  const frames = new Map<WallId, WallFrame | null>();
  for (const id of [...plan.walls.keys()].sort((a, b) => a - b)) frames.set(id, wallFrame(plan, id));

  const sol: Solution = { walls: new Map(), junctions: new Map(), flags: [] };
  for (const id of [...plan.nodes.keys()].sort((a, b) => a - b)) sol.junctions.set(id, solveJunction(plan, id, frames, opts));

  for (const j of sol.junctions.values()) sol.flags.push(...j.flags);
  for (const chain of findChains(plan)) {
    const r = resolveChain(plan, chain, frames, sol.junctions, opts);
    for (const [id, zones] of r.pieces) sol.walls.set(id, { wallId: id, zones });
    sol.flags.push(...r.flags);
  }
  sol.walls = new Map([...sol.walls].sort((a, b) => a[0] - b[0]));
  sol.flags.push(...detectCrossings(plan, frames));
  sol.flags.push(...detectOverlaps(sol));
  return sol;
}

import { Plan, WallId } from '../model/types';
import { WallFrame, wallFrame } from './frame';
import { solveJunction } from './junction';
import { wallPieces } from './pieces';
import { Solution, SolveOptions, ZONE_COUNT, uniformCuts, noCut } from './types';

export function solveAll(plan: Plan, opts: SolveOptions = {}): Solution {
  const frames = new Map<WallId, WallFrame | null>();
  for (const id of [...plan.walls.keys()].sort((a, b) => a - b)) frames.set(id, wallFrame(plan, id));

  const sol: Solution = { walls: new Map(), junctions: new Map(), flags: [] };
  for (const id of [...plan.nodes.keys()].sort((a, b) => a - b)) sol.junctions.set(id, solveJunction(plan, id, frames, opts));

  for (const [id, f] of frames) {
    if (!f) {
      sol.walls.set(id, { wallId: id, zones: Array.from({ length: ZONE_COUNT }, () => []) });
      continue;
    }
    const ca = sol.junctions.get(f.wall.a)!.cuts.get(id) ?? uniformCuts(noCut());
    const cb = sol.junctions.get(f.wall.b)!.cuts.get(id) ?? uniformCuts(noCut());
    sol.walls.set(id, { wallId: id, zones: wallPieces(f, ca, cb) });
  }
  for (const j of sol.junctions.values()) sol.flags.push(...j.flags);
  return sol;
}

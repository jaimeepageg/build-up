import type {Plan, WallId} from '../model/types';
import {type WallFrame, wallFrame} from './frame';
import {solveJunction} from './junction';
import {findChains, resolveChain} from './chains';
import {detectCrossings, detectOverlaps} from './flags';
import type {Flag, Solution, SolveOptions} from './types';

function emptySolution(): Solution {
  return {
    walls: new Map(),
    junctions: new Map(),
    chainFlags: new Map(),
    flags: [],
  };
}

export function solveAll(plan: Plan, opts: SolveOptions = {}): Solution {
  return solveWalls(plan, new Set(plan.walls.keys()), emptySolution(), opts);
}

/**
 * Re-solve the given walls, copying everything else from `prev`. `walls` must be closed under
 * chains (see dirtyWalls): every wall of a chain it touches. Crossing and overlap checks always
 * run over the whole plan, which is cheap at house scale.
 */
export function solveWalls(
  plan: Plan,
  walls: Set<WallId>,
  prev: Solution,
  opts: SolveOptions = {},
): Solution {
  const frames = new Map<WallId, WallFrame | null>();
  for (const id of [...plan.walls.keys()].sort((a, b) => a - b)) {
    frames.set(id, wallFrame(plan, id));
  }

  const sol: Solution = {
    walls: new Map(prev.walls),
    junctions: new Map(prev.junctions),
    chainFlags: new Map(prev.chainFlags),
    flags: [],
  };
  const nodes = new Set<number>();
  for (const id of walls) {
    // Callers pass ids of walls in the plan: all of them, or dirtyWalls.
    const w = plan.walls.get(id)!;
    nodes.add(w.a);
    nodes.add(w.b);
  }
  for (const id of [...nodes].sort((a, b) => a - b)) {
    sol.junctions.set(id, solveJunction(plan, id, frames, opts));
  }

  for (const chain of findChains(plan)) {
    if (!chain.walls.some(id => walls.has(id))) {
      continue;
    }
    const resolved = resolveChain(plan, chain, frames, sol.junctions, opts);
    for (const [id, zones] of resolved.pieces) {
      sol.walls.set(id, {wallId: id, zones});
    }
    sol.chainFlags.set(Math.min(...chain.walls), resolved.flags);
  }
  // Drop anything that no longer exists (after topology edits callers use solveAll, but stay safe).
  for (const id of [...sol.walls.keys()]) {
    if (!plan.walls.has(id)) {
      sol.walls.delete(id);
    }
  }
  for (const id of [...sol.junctions.keys()]) {
    if (!plan.nodes.has(id)) {
      sol.junctions.delete(id);
    }
  }
  sol.walls = new Map([...sol.walls].sort((a, b) => a[0] - b[0]));

  const flags: Flag[] = [];
  for (const j of sol.junctions.values()) {
    flags.push(...j.flags);
  }
  for (const fs of sol.chainFlags.values()) {
    flags.push(...fs);
  }
  flags.push(...detectCrossings(plan, frames));
  // detectOverlaps reads sol.flags to skip wall pairs that already have an error flag.
  sol.flags = flags;
  sol.flags = sortFlags([...flags, ...detectOverlaps(sol)]);
  return sol;
}

function flagKey(f: Flag) {
  return `${f.kind}|${f.wallIds.join(',')}|${f.at.x.toFixed(6)}|${f.at.y.toFixed(6)}`;
}
function sortFlags(fs: Flag[]) {
  return [...fs].sort((a, b) => (flagKey(a) < flagKey(b) ? -1 : flagKey(a) > flagKey(b) ? 1 : 0));
}

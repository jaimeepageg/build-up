import {type Vec2, lerp} from '../geom2d/vec';
import {AREA_EPS, area, convexIntersection} from '../geom2d/polygon';
import {incidentWalls, nodePos, otherNode} from '../model/plan';
import {zoneThicknesses} from '../model/zones';
import type {NodeId, Plan, WallId} from '../model/types';
import {type WallFrame, extRightOfOutgoing, outgoing} from './frame';
import {type JoinEnd, joinPair} from './join';
import {choosePrimary} from './junction';
import {isSymmetric} from '../model/buildups';
import {freeEndCut} from './cuts';
import {
  type Cut,
  type Flag,
  type NodeJunction,
  type SolveOptions,
  ZONE_COUNT,
  type ZoneCuts,
  noCut,
} from './types';
import {zonePieces} from './pieces';

/**
 * Walls joined end to end through degree-2 nodes. For an open chain nodes[i] precedes walls[i] and
 * nodes[i+1] follows it (n+1 nodes); for a closed chain nodes[i] precedes walls[i] (n nodes).
 */
export interface Chain {
  walls: WallId[];
  nodes: NodeId[];
  closed: boolean;
}

export function findChains(plan: Plan): Chain[] {
  const deg = (n: NodeId) => incidentWalls(plan, n).length;
  // Only called at degree-2 nodes, so the other wall exists.
  const across = (n: NodeId, from: WallId) => incidentWalls(plan, n).find(w => w.id !== from)!;
  const visited = new Set<WallId>();
  const chains: Chain[] = [];
  for (const id of [...plan.walls.keys()].sort((a, b) => a - b)) {
    if (visited.has(id)) {
      continue;
    }
    const w0 = plan.walls.get(id)!;
    // Walk backwards to the chain's start (or detect a closed loop).
    let cur = w0;
    let node = w0.a;
    let closed = false;
    while (deg(node) === 2) {
      const prev = across(node, cur.id);
      if (prev.id === w0.id) {
        closed = true;
        break;
      }
      cur = prev;
      node = otherNode(prev, node);
    }
    const chain: Chain = closed
      ? {walls: [w0.id], nodes: [w0.a], closed}
      : {walls: [cur.id], nodes: [node], closed};
    let w = closed ? w0 : cur;
    let n = closed ? w0.b : otherNode(cur, node);
    if (!closed) {
      chain.nodes.push(n);
    }
    while (deg(n) === 2) {
      const next = across(n, w.id);
      if (closed && next.id === w0.id) {
        break;
      }
      chain.walls.push(next.id);
      n = otherNode(next, n);
      if (!closed) {
        chain.nodes.push(n);
      } else if (n !== w0.a) {
        chain.nodes.push(n);
      }
      w = next;
    }
    if (closed) {
      // nodes[i] must precede walls[i]: rebuild from the walls' shared nodes.
      chain.nodes = chain.walls.map((wid, i) => {
        const prev = plan.walls.get(
          chain.walls[(i - 1 + chain.walls.length) % chain.walls.length],
        )!;
        const cw = plan.walls.get(wid)!;
        return cw.a === prev.a || cw.a === prev.b ? cw.a : cw.b;
      });
    }
    chain.walls.forEach(x => {
      visited.add(x);
    });
    chains.push(chain);
  }
  return chains;
}

/**
 * Pieces for every wall of a chain, collapsing short walls zone by zone: a wall whose
 * zone piece is empty, or whose alive neighbours overlap across it, is removed from that zone and
 * its neighbours are joined to each other directly. Open-chain end walls keep their real junctions.
 */
export function resolveChain(
  plan: Plan,
  chain: Chain,
  frames: Map<WallId, WallFrame | null>,
  junctions: Map<NodeId, NodeJunction>,
  opts: SolveOptions,
): {pieces: Map<WallId, Vec2[][][]>; flags: Flag[]} {
  const n = chain.walls.length;
  const fr = chain.walls.map(id => frames.get(id) ?? null);
  const pieces = new Map<WallId, Vec2[][][]>(
    chain.walls.map(id => [id, Array.from({length: ZONE_COUNT}, () => [])]),
  );
  const flags: Flag[] = [];
  const before = (i: number) => chain.nodes[i];
  const after = (i: number) => chain.nodes[chain.closed ? (i + 1) % n : i + 1];
  const adjacent = (i: number, j: number) => (chain.closed ? (i + 1) % n === j : i + 1 === j);
  // An open chain's end wall runs into a junction outside the chain (a free end, or three or more
  // walls). Nothing in the chain can be joined across to that junction in its place, so removing
  // the wall would leave a gap. Overlaps it causes are left for the global overlap flag.
  const removable = (i: number) => chain.closed || (i !== 0 && i !== n - 1);
  const virtualCache = new Map<string, {ci: ZoneCuts; cj: ZoneCuts}>();

  const realCut = (i: number, node: NodeId, z: number): Cut =>
    junctions.get(node)?.cuts.get(chain.walls[i])?.[z] ?? noCut();
  const virtual = (i: number, j: number) => {
    const key = `${i}-${j}`;
    let v = virtualCache.get(key);
    if (!v) {
      const r = virtualJoin(plan, fr[i]!, after(i), fr[j]!, before(j), opts);
      flags.push(...r.flags);
      v = {ci: r.ci, cj: r.cj};
      virtualCache.set(key, v);
    }
    return v;
  };

  // Walls shorter than MIN_WALL_LEN have no frame and are never alive, so fr[i]! is safe for any i
  // taken from alive.
  const thick = (i: number, z: number) => zoneThicknesses(fr[i]!.buildUp)[z] > 0;
  const depth = (i: number) => zoneThicknesses(fr[i]!.buildUp).reduce((a, b) => a + b, 0);
  const alive: number[][] = Array.from({length: ZONE_COUNT}, () =>
    Array.from({length: n}, (_, i) => i).filter(i => fr[i]),
  );
  const current: Array<Map<number, Vec2[][]>> = [];

  const computeZone = (z: number) => {
    const out = new Map<number, Vec2[][]>();
    const al = alive[z];
    const m = al.length;
    al.forEach((i, p) => {
      const f = fr[i]!;
      const hasPrev = chain.closed ? m > 1 : p > 0;
      const hasNext = chain.closed ? m > 1 : p < m - 1;
      const prev = al[(p - 1 + m) % m];
      const next = al[(p + 1) % m];
      // An alive neighbour that isn't adjacent means the walls between have collapsed in this zone,
      // so the two are joined directly across the gap.
      const startCut =
        !hasPrev || adjacent(prev, i) ? realCut(i, before(i), z) : virtual(prev, i).cj[z];
      const endCut =
        !hasNext || adjacent(i, next) ? realCut(i, after(i), z) : virtual(i, next).ci[z];
      const aIsStart = f.wall.a === before(i);
      const ca: ZoneCuts = [];
      const cb: ZoneCuts = [];
      ca[z] = aIsStart ? startCut : endCut;
      cb[z] = aIsStart ? endCut : startCut;
      out.set(i, thick(i, z) ? zonePieces(f, z, ca, cb) : []);
    });
    current[z] = out;
  };
  for (let z = 0; z < ZONE_COUNT; z++) {
    computeZone(z);
  }

  const canRemove = (i: number, z: number) =>
    removable(i) && alive[z].includes(i) && !(chain.closed && alive[z].length <= 2);
  const shorter = (a: number, b: number) =>
    fr[a]!.len - fr[b]!.len || chain.walls[a] - chain.walls[b];
  // Walls strictly between i and j along the chain (the shorter way round for a closed chain).
  const between = (i: number, j: number): number[] => {
    const fwd: number[] = [];
    for (let k = (i + 1) % n; k !== j; k = (k + 1) % n) {
      fwd.push(k);
      if (!chain.closed && k === n - 1) {
        break;
      }
    }
    if (!chain.closed) {
      return i < j ? fwd : between(j, i);
    }
    const back: number[] = [];
    for (let k = (j + 1) % n; k !== i; k = (k + 1) % n) {
      back.push(k);
    }
    return fwd.length <= back.length ? fwd : back;
  };

  // Next (wall index, zone) to collapse, or null when the chain is clean.
  const findCandidate = (): [number, number] | null => {
    // 1. A layer squeezed to nothing.
    const empties: Array<[number, number]> = [];
    for (let z = 0; z < ZONE_COUNT; z++) {
      // current[z] has an entry for every alive wall.
      for (const i of alive[z]) {
        if (canRemove(i, z) && thick(i, z) && current[z].get(i)!.length === 0) {
          empties.push([i, z]);
        }
      }
    }
    if (empties.length) {
      return empties.sort((a, b) => shorter(a[0], b[0]) || a[1] - b[1])[0];
    }
    // 2. Overlapping layers of nearby walls: the short wall between (or the shorter of two adjacent
    //    walls) gives up that layer. Only walls shorter than twice the combined depth of the two
    //    overlapping walls can be swallowed; anything else is left for the global overlap flag.
    const ps: Array<{i: number; z: number; poly: Vec2[]}> = [];
    for (let z = 0; z < ZONE_COUNT; z++) {
      for (const [i, polys] of current[z]) {
        for (const poly of polys) {
          ps.push({i, z, poly});
        }
      }
    }
    for (let a = 0; a < ps.length; a++) {
      for (let b = a + 1; b < ps.length; b++) {
        const pieceA = ps[a];
        const pieceB = ps[b];
        if (pieceA.i === pieceB.i || !overlaps([pieceA.poly], [pieceB.poly])) {
          continue;
        }
        const limit = 2 * (depth(pieceA.i) + depth(pieceB.i));
        if (adjacent(pieceA.i, pieceB.i) || adjacent(pieceB.i, pieceA.i)) {
          const opts2 = (
            [
              [pieceA.i, pieceA.z],
              [pieceB.i, pieceB.z],
            ] as Array<[number, number]>
          )
            .filter(([i, z]) => canRemove(i, z) && fr[i]!.len < limit)
            .sort((p, q) => shorter(p[0], q[0]));
          if (opts2.length) {
            return opts2[0];
          }
        } else {
          const mids = between(pieceA.i, pieceB.i)
            .filter(k => fr[k] && fr[k]!.len < limit)
            .sort((ka, kb) => shorter(ka, kb));
          for (const k of mids) {
            if (canRemove(k, pieceA.z)) {
              return [k, pieceA.z];
            }
            if (canRemove(k, pieceB.z)) {
              return [k, pieceB.z];
            }
          }
        }
      }
    }
    return null;
  };

  let unresolved = false;
  for (let iter = 0; ; iter++) {
    const c = findCandidate();
    if (!c) {
      break;
    }
    // Each step removes one wall from one zone, so this cap only guards against looping forever.
    if (iter >= n * ZONE_COUNT) {
      unresolved = true;
      break;
    }
    alive[c[1]] = alive[c[1]].filter(i => i !== c[0]);
    computeZone(c[1]);
  }
  if (unresolved) {
    flags.push({
      kind: 'collapse-unresolved',
      severity: 'error',
      at: nodePos(plan, chain.nodes[0]),
      wallIds: [...chain.walls],
      message: 'short walls could not be resolved here',
    });
  }
  for (let z = 0; z < ZONE_COUNT; z++) {
    for (const [i, polys] of current[z]) {
      // pieces was created with an entry for every wall of the chain.
      pieces.get(chain.walls[i])![z] = polys;
    }
  }
  return {pieces, flags};
}

/**
 * Any real overlap inside a chain triggers a collapse. Using the same tiny tolerance as for empty
 * pieces (not the 1 mm² of the global check) keeps collapse monotonic: a sliver that still overlaps
 * its neighbour by a fraction of a mm² must not reappear as the wall gets shorter.
 */
function overlaps(a: Vec2[][], b: Vec2[][]): boolean {
  for (const p of a) {
    for (const q of b) {
      if (Math.abs(area(convexIntersection(p, q))) > AREA_EPS) {
        return true;
      }
    }
  }
  return false;
}

/** The degree-2 rule between two walls that are no longer adjacent because walls between them collapsed. */
function virtualJoin(
  plan: Plan,
  fi: WallFrame,
  ni: NodeId,
  fj: WallFrame,
  nj: NodeId,
  opts: SolveOptions,
): {ci: ZoneCuts; cj: ZoneCuts; flags: Flag[]} {
  // The two walls share no node. joinPair uses `node` only for square and bisector cuts and to
  // place flags; mitres and butts come from boundary-line intersections. Square and bisector cuts
  // are for folded or near-straight walls, whose location lines meet far away or not at all, so
  // the midpoint of the collapsed gap is used instead: it always exists and favours neither wall.
  const node = lerp(nodePos(plan, ni), nodePos(plan, nj), 0.5);
  const ui = outgoing(fi, ni);
  const uj = outgoing(fj, nj);
  const agree = extRightOfOutgoing(fi.wall, ni) !== extRightOfOutgoing(fj.wall, nj);
  let ei: JoinEnd = {frame: fi, uOut: ui, mirrored: false};
  let ej: JoinEnd = {frame: fj, uOut: uj, mirrored: false};
  if (!agree) {
    if (isSymmetric(fj.buildUp)) {
      ej = {...ej, mirrored: true};
    } else if (isSymmetric(fi.buildUp)) {
      ei = {...ei, mirrored: true};
    } else {
      const cap = (u: Vec2): ZoneCuts =>
        Array.from({length: ZONE_COUNT}, () => [[freeEndCut(node, u)]]);
      return {
        ci: cap(ui),
        cj: cap(uj),
        flags: [
          {
            kind: 'sides-disagree',
            severity: 'error',
            at: node,
            wallIds: [fi.wall.id, fj.wall.id],
            message: 'exterior sides disagree, flip one',
          },
        ],
      };
    }
  }
  // No node has id -1, so a plan override never applies at a virtual join.
  const r = joinPair(ei, ej, node, opts, choosePrimary(plan, -1, fi, fj));
  return {ci: r.a, cj: r.b, flags: r.flags};
}

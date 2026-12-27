import {type Vec2, lerp} from '../geom2d/vec';
import {AREA_EPS, aabb, area, convexIntersection} from '../geom2d/polygon';
import {nodePos, otherNode} from '../model/plan';
import {zoneThicknesses} from '../model/zones';
import type {NodeId, Plan, Wall, WallId} from '../model/types';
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
  // The walls at each node in ascending id, as incidentWalls lists them, built once per call rather
  // than scanning every wall at every step of every walk.
  const atNode = new Map<NodeId, Wall[]>();
  for (const w of [...plan.walls.values()].sort((p, q) => p.id - q.id)) {
    for (const n of w.a === w.b ? [w.a] : [w.a, w.b]) {
      const list = atNode.get(n);
      if (list) {
        list.push(w);
      } else {
        atNode.set(n, [w]);
      }
    }
  }
  const deg = (n: NodeId) => atNode.get(n)?.length ?? 0;
  // Only called at degree-2 nodes, so the other wall exists.
  const across = (n: NodeId, from: WallId) => atNode.get(n)!.find(w => w.id !== from)!;
  const visited = new Set<WallId>();
  const chains: Chain[] = [];
  // Every id looked up below comes from plan.walls, directly or through chain.walls.
  for (const id of [...plan.walls.keys()].sort((a, b) => a - b)) {
    if (visited.has(id)) {
      continue;
    }
    const first = plan.walls.get(id)!;
    // Walk backwards to the chain's start (or detect a closed loop).
    let start = first;
    let startNode = first.a;
    let closed = false;
    while (deg(startNode) === 2) {
      const prev = across(startNode, start.id);
      if (prev.id === first.id) {
        closed = true;
        break;
      }
      start = prev;
      startNode = otherNode(prev, startNode);
    }
    const chain: Chain = closed
      ? {walls: [first.id], nodes: [first.a], closed}
      : {walls: [start.id], nodes: [startNode], closed};
    let wall = closed ? first : start;
    let node = closed ? first.b : otherNode(start, startNode);
    if (!closed) {
      chain.nodes.push(node);
    }
    while (deg(node) === 2) {
      const next = across(node, wall.id);
      if (closed && next.id === first.id) {
        break;
      }
      chain.walls.push(next.id);
      node = otherNode(next, node);
      if (!closed) {
        chain.nodes.push(node);
      } else if (node !== first.a) {
        chain.nodes.push(node);
      }
      wall = next;
    }
    if (closed) {
      // nodes[i] must precede walls[i]: rebuild from the walls' shared nodes.
      chain.nodes = chain.walls.map((wid, i) => {
        const prev = plan.walls.get(
          chain.walls[(i - 1 + chain.walls.length) % chain.walls.length],
        )!;
        const thisWall = plan.walls.get(wid)!;
        return thisWall.a === prev.a || thisWall.a === prev.b ? thisWall.a : thisWall.b;
      });
    }
    chain.walls.forEach(wallId => {
      visited.add(wallId);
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
  // Walls shorter than MIN_WALL_LEN have no frame and are never alive, so chainFrames[i]! is safe
  // for any i taken from alive.
  const chainFrames = chain.walls.map(id => frames.get(id) ?? null);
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
    let cached = virtualCache.get(key);
    if (!cached) {
      const joined = virtualJoin(plan, chainFrames[i]!, after(i), chainFrames[j]!, before(j), opts);
      flags.push(...joined.flags);
      cached = {ci: joined.ci, cj: joined.cj};
      virtualCache.set(key, cached);
    }
    return cached;
  };

  const thick = (i: number, z: number) => zoneThicknesses(chainFrames[i]!.buildUp)[z] > 0;
  const depth = (i: number) => zoneThicknesses(chainFrames[i]!.buildUp).reduce((a, b) => a + b, 0);
  const alive: number[][] = Array.from({length: ZONE_COUNT}, () =>
    Array.from({length: n}, (_, i) => i).filter(i => chainFrames[i]),
  );
  const current: Array<Map<number, Vec2[][]>> = [];

  const computeZone = (z: number) => {
    const out = new Map<number, Vec2[][]>();
    const zoneAlive = alive[z];
    const aliveCount = zoneAlive.length;
    zoneAlive.forEach((i, pos) => {
      const frame = chainFrames[i]!;
      const hasPrev = chain.closed ? aliveCount > 1 : pos > 0;
      const hasNext = chain.closed ? aliveCount > 1 : pos < aliveCount - 1;
      const prev = zoneAlive[(pos - 1 + aliveCount) % aliveCount];
      const next = zoneAlive[(pos + 1) % aliveCount];
      // An alive neighbour that isn't adjacent means the walls between have collapsed in this zone,
      // so the two are joined directly across the gap.
      const startCut =
        !hasPrev || adjacent(prev, i) ? realCut(i, before(i), z) : virtual(prev, i).cj[z];
      const endCut =
        !hasNext || adjacent(i, next) ? realCut(i, after(i), z) : virtual(i, next).ci[z];
      const aIsStart = frame.wall.a === before(i);
      const cutsAtA: ZoneCuts = [];
      const cutsAtB: ZoneCuts = [];
      cutsAtA[z] = aIsStart ? startCut : endCut;
      cutsAtB[z] = aIsStart ? endCut : startCut;
      out.set(i, thick(i, z) ? zonePieces(frame, z, cutsAtA, cutsAtB) : []);
    });
    current[z] = out;
  };
  for (let z = 0; z < ZONE_COUNT; z++) {
    computeZone(z);
  }

  const canRemove = (i: number, z: number) =>
    removable(i) && alive[z].includes(i) && !(chain.closed && alive[z].length <= 2);
  const byLength = (a: number, b: number) =>
    chainFrames[a]!.len - chainFrames[b]!.len || chain.walls[a] - chain.walls[b];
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
      return empties.sort((a, b) => byLength(a[0], b[0]) || a[1] - b[1])[0];
    }
    // 2. Overlapping layers of nearby walls: the short wall between (or the shorter of two adjacent
    //    walls) gives up that layer. Only walls shorter than twice the combined depth of the two
    //    overlapping walls can be swallowed; anything else is left for the global overlap flag.
    const pieceList: Array<{i: number; z: number; poly: Vec2[]; box: ReturnType<typeof aabb>}> = [];
    for (let z = 0; z < ZONE_COUNT; z++) {
      for (const [i, polys] of current[z]) {
        for (const poly of polys) {
          pieceList.push({i, z, poly, box: aabb(poly)});
        }
      }
    }
    for (let a = 0; a < pieceList.length; a++) {
      for (let b = a + 1; b < pieceList.length; b++) {
        const pieceA = pieceList[a];
        const pieceB = pieceList[b];
        // Pieces with disjoint boxes can't overlap: clipping noise is far below AREA_EPS.
        const apart =
          pieceA.box.maxX < pieceB.box.minX ||
          pieceB.box.maxX < pieceA.box.minX ||
          pieceA.box.maxY < pieceB.box.minY ||
          pieceB.box.maxY < pieceA.box.minY;
        if (pieceA.i === pieceB.i || apart || !overlaps([pieceA.poly], [pieceB.poly])) {
          continue;
        }
        const limit = 2 * (depth(pieceA.i) + depth(pieceB.i));
        if (adjacent(pieceA.i, pieceB.i) || adjacent(pieceB.i, pieceA.i)) {
          const pair: Array<[number, number]> = [
            [pieceA.i, pieceA.z],
            [pieceB.i, pieceB.z],
          ];
          const candidates = pair
            .filter(([i, z]) => canRemove(i, z) && chainFrames[i]!.len < limit)
            .sort((p, q) => byLength(p[0], q[0]));
          if (candidates.length) {
            return candidates[0];
          }
        } else {
          const mids = between(pieceA.i, pieceB.i)
            .filter(k => chainFrames[k] && chainFrames[k]!.len < limit)
            .sort((ka, kb) => byLength(ka, kb));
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
    const candidate = findCandidate();
    if (!candidate) {
      break;
    }
    // Every step removes one wall from one zone's alive list, so findCandidate runs out of
    // candidates before this bound. It is defensive only.
    if (iter >= n * ZONE_COUNT) {
      unresolved = true;
      break;
    }
    alive[candidate[1]] = alive[candidate[1]].filter(i => i !== candidate[0]);
    computeZone(candidate[1]);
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
  const joined = joinPair(ei, ej, node, opts, choosePrimary(plan, -1, fi, fj));
  return {ci: joined.a, cj: joined.b, flags: joined.flags};
}

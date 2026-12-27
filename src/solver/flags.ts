import {type Vec2, dot} from '../geom2d/vec';
import {halfPlaneFacing} from '../geom2d/halfplane';
import {lineThrough} from '../geom2d/line';
import {aabb, area, convexIntersection, ensureCcw, segmentsIntersect} from '../geom2d/polygon';
import type {Plan, WallId} from '../model/types';
import type {WallFrame} from './frame';
import type {Flag, Solution} from './types';

/**
 * Location lines that cross without sharing a node. Not solved, only flagged. `_plan` is unused:
 * the frames already carry each wall's end points and node ids.
 */
export function detectCrossings(_plan: Plan, frames: Map<WallId, WallFrame | null>): Flag[] {
  const liveFrames = [...frames.values()]
    .filter((f): f is WallFrame => !!f)
    .sort((a, b) => a.wall.id - b.wall.id);
  const flags: Flag[] = [];
  for (let i = 0; i < liveFrames.length; i++) {
    for (let j = i + 1; j < liveFrames.length; j++) {
      const frameA = liveFrames[i];
      const frameB = liveFrames[j];
      if (
        frameA.wall.a === frameB.wall.a ||
        frameA.wall.a === frameB.wall.b ||
        frameA.wall.b === frameB.wall.a ||
        frameA.wall.b === frameB.wall.b
      ) {
        continue;
      }
      const crossing = segmentsIntersect(frameA.a, frameA.b, frameB.a, frameB.b);
      if (crossing) {
        flags.push({
          kind: 'crossing',
          severity: 'error',
          at: crossing,
          wallIds: [frameA.wall.id, frameB.wall.id],
          message: 'walls cross without a junction',
        });
      }
    }
  }
  return flags;
}

const OVERLAP_MM2 = 1;

/**
 * The fail-loud safety net: every overlap between any two pieces gets an error flag,
 * unless an existing error flag already names both walls.
 */
export function detectOverlaps(sol: Solution): Flag[] {
  const pieces: Array<{wallId: WallId; poly: Vec2[]; box: ReturnType<typeof aabb>}> = [];
  // Each wall's pieces are contiguous in `pieces`; its box bounds all of their boxes.
  const walls: Array<{start: number; end: number; box: ReturnType<typeof aabb>}> = [];
  for (const ws of [...sol.walls.values()].sort((a, b) => a.wallId - b.wallId)) {
    const start = pieces.length;
    for (const zone of ws.zones) {
      for (const poly of zone) {
        pieces.push({wallId: ws.wallId, poly, box: aabb(poly)});
      }
    }
    if (pieces.length > start) {
      walls.push({start, end: pieces.length, box: aabb(ws.zones.flat(2))});
    }
  }
  const disjoint = (p: ReturnType<typeof aabb>, q: ReturnType<typeof aabb>) =>
    p.maxX < q.minX || q.maxX < p.minX || p.maxY < q.minY || q.maxY < p.minY;
  // `extra` takes the overlap flags raised so far, so each pair of walls is flagged only once.
  const covered = (a: WallId, b: WallId, extra: Flag[]) =>
    [...sol.flags, ...extra].some(
      f => f.severity === 'error' && f.wallIds.includes(a) && f.wallIds.includes(b),
    );
  const out: Flag[] = [];
  // Pairs are visited in (i, j) order, which decides the first-flagged pair (and so `at`) for each
  // pair of walls. Skipping walls whose boxes are disjoint only drops pairs the piece box test would
  // reject anyway, so it keeps that order.
  for (let w = 0; w < walls.length; w++) {
    const near = walls.slice(w).filter(other => !disjoint(walls[w].box, other.box));
    for (let i = walls[w].start; i < walls[w].end; i++) {
      for (const other of near) {
        for (let j = Math.max(other.start, i + 1); j < other.end; j++) {
          const pieceP = pieces[i];
          const pieceQ = pieces[j];
          if (disjoint(pieceP.box, pieceQ.box)) {
            continue;
          }
          if (covered(pieceP.wallId, pieceQ.wallId, out)) {
            continue;
          }
          if (edgeSeparates(pieceP.poly, pieceQ.poly) || edgeSeparates(pieceQ.poly, pieceP.poly)) {
            continue;
          }
          const overlap = convexIntersection(pieceP.poly, pieceQ.poly);
          if (Math.abs(area(overlap)) <= OVERLAP_MM2) {
            continue;
          }
          const at = overlap.reduce(
            (s, p) => ({x: s.x + p.x / overlap.length, y: s.y + p.y / overlap.length}),
            {x: 0, y: 0},
          );
          out.push({
            kind: 'overlap',
            severity: 'error',
            at,
            wallIds:
              pieceP.wallId === pieceQ.wallId ? [pieceP.wallId] : [pieceP.wallId, pieceQ.wallId],
            message:
              pieceP.wallId === pieceQ.wallId
                ? 'layers of this wall overlap'
                : 'walls overlap here',
          });
        }
      }
    }
  }
  return out;
}

/**
 * True when one edge of `b` has every vertex of `a` on or outside it, using the same half-plane
 * convexIntersection would clip by. The pieces can then only touch, and whatever sliver rounding
 * leaves in their intersection is many orders of magnitude below OVERLAP_MM2.
 */
function edgeSeparates(a: Vec2[], b: Vec2[]): boolean {
  const bb = ensureCcw(b);
  for (let i = 0; i < bb.length; i++) {
    const l = lineThrough(bb[i], bb[(i + 1) % bb.length]);
    const h = halfPlaneFacing(l, {x: -l.d.y, y: l.d.x});
    if (a.every(p => dot(h.n, p) - h.c >= 0)) {
      return true;
    }
  }
  return false;
}

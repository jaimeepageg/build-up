import type {Vec2} from '../geom2d/vec';
import {aabb, area, convexIntersection, segmentsIntersect} from '../geom2d/polygon';
import type {Plan, WallId} from '../model/types';
import type {WallFrame} from './frame';
import type {Flag, Solution} from './types';

/**
 * Location lines that cross without sharing a node. Not solved, only flagged. `_plan` is unused:
 * the frames already carry each wall's end points and node ids.
 */
export function detectCrossings(_plan: Plan, frames: Map<WallId, WallFrame | null>): Flag[] {
  const fs = [...frames.values()]
    .filter((f): f is WallFrame => !!f)
    .sort((a, b) => a.wall.id - b.wall.id);
  const flags: Flag[] = [];
  for (let i = 0; i < fs.length; i++) {
    for (let j = i + 1; j < fs.length; j++) {
      const frameA = fs[i];
      const frameB = fs[j];
      if (
        frameA.wall.a === frameB.wall.a ||
        frameA.wall.a === frameB.wall.b ||
        frameA.wall.b === frameB.wall.a ||
        frameA.wall.b === frameB.wall.b
      ) {
        continue;
      }
      const x = segmentsIntersect(frameA.a, frameA.b, frameB.a, frameB.b);
      if (x) {
        flags.push({
          kind: 'crossing',
          severity: 'error',
          at: x,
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
  const ps: Array<{w: WallId; poly: Vec2[]; box: ReturnType<typeof aabb>}> = [];
  for (const ws of [...sol.walls.values()].sort((a, b) => a.wallId - b.wallId)) {
    for (const zone of ws.zones) {
      for (const poly of zone) {
        ps.push({w: ws.wallId, poly, box: aabb(poly)});
      }
    }
  }
  // `extra` takes the overlap flags raised so far, so each pair of walls is flagged only once.
  const covered = (a: WallId, b: WallId, extra: Flag[]) =>
    [...sol.flags, ...extra].some(
      f => f.severity === 'error' && f.wallIds.includes(a) && f.wallIds.includes(b),
    );
  const out: Flag[] = [];
  for (let i = 0; i < ps.length; i++) {
    for (let j = i + 1; j < ps.length; j++) {
      const pieceP = ps[i];
      const pieceQ = ps[j];
      if (
        pieceP.box.maxX < pieceQ.box.minX ||
        pieceQ.box.maxX < pieceP.box.minX ||
        pieceP.box.maxY < pieceQ.box.minY ||
        pieceQ.box.maxY < pieceP.box.minY
      ) {
        continue;
      }
      if (covered(pieceP.w, pieceQ.w, out)) {
        continue;
      }
      const x = convexIntersection(pieceP.poly, pieceQ.poly);
      if (Math.abs(area(x)) <= OVERLAP_MM2) {
        continue;
      }
      const at = x.reduce((s, p) => ({x: s.x + p.x / x.length, y: s.y + p.y / x.length}), {
        x: 0,
        y: 0,
      });
      out.push({
        kind: 'overlap',
        severity: 'error',
        at,
        wallIds: pieceP.w === pieceQ.w ? [pieceP.w] : [pieceP.w, pieceQ.w],
        message: pieceP.w === pieceQ.w ? 'layers of this wall overlap' : 'walls overlap here',
      });
    }
  }
  return out;
}

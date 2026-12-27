import type {Vec2} from '../geom2d/vec';
import {aabb, area, convexIntersection, segmentsIntersect} from '../geom2d/polygon';
import type {Plan, WallId} from '../model/types';
import type {WallFrame} from './frame';
import type {Flag, Solution} from './types';

/** Location lines that cross without sharing a node. Not solved, only flagged. */
export function detectCrossings(plan: Plan, frames: Map<WallId, WallFrame | null>): Flag[] {
  const fs = [...frames.values()]
    .filter((f): f is WallFrame => !!f)
    .sort((a, b) => a.wall.id - b.wall.id);
  const flags: Flag[] = [];
  for (let i = 0; i < fs.length; i++) {
    for (let j = i + 1; j < fs.length; j++) {
      const A = fs[i];
      const B = fs[j];
      if (
        A.wall.a === B.wall.a ||
        A.wall.a === B.wall.b ||
        A.wall.b === B.wall.a ||
        A.wall.b === B.wall.b
      ) {
        continue;
      }
      const x = segmentsIntersect(A.a, A.b, B.a, B.b);
      if (x) {
        flags.push({
          kind: 'crossing',
          severity: 'error',
          at: x,
          wallIds: [A.wall.id, B.wall.id],
          message: 'walls cross without a junction',
        });
      }
    }
  }
  void plan;
  return flags;
}

const OVERLAP_MM2 = 1;

/**
 * The safety net for fail-loud (spec §4): every overlap between any two pieces gets an error flag,
 * unless an existing error flag already names both walls.
 */
export function detectOverlaps(sol: Solution): Flag[] {
  const ps: {w: WallId; poly: Vec2[]; box: ReturnType<typeof aabb>}[] = [];
  for (const ws of [...sol.walls.values()].sort((a, b) => a.wallId - b.wallId)) {
    for (const zone of ws.zones) {
      for (const poly of zone) {
        ps.push({w: ws.wallId, poly, box: aabb(poly)});
      }
    }
  }
  const covered = (a: WallId, b: WallId, extra: Flag[]) =>
    [...sol.flags, ...extra].some(
      f => f.severity === 'error' && f.wallIds.includes(a) && f.wallIds.includes(b),
    );
  const out: Flag[] = [];
  for (let i = 0; i < ps.length; i++) {
    for (let j = i + 1; j < ps.length; j++) {
      const P = ps[i];
      const Q = ps[j];
      if (
        P.box.maxX < Q.box.minX ||
        Q.box.maxX < P.box.minX ||
        P.box.maxY < Q.box.minY ||
        Q.box.maxY < P.box.minY
      ) {
        continue;
      }
      if (covered(P.w, Q.w, out)) {
        continue;
      }
      const x = convexIntersection(P.poly, Q.poly);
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
        wallIds: P.w === Q.w ? [P.w] : [P.w, Q.w],
        message: P.w === Q.w ? 'layers of this wall overlap' : 'walls overlap here',
      });
    }
  }
  return out;
}

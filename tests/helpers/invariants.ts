import {type Vec2, cross, dot, sub, len} from '../../src/geom2d/vec';
import {area, convexIntersection, isConvex, aabb, AREA_EPS} from '../../src/geom2d/polygon';
import type {Flag, Solution} from '../../src/solver/types';
import type {WallId} from '../../src/model/types';

export interface PieceRef {
  wallId: WallId;
  zone: number;
  poly: Vec2[];
}

export function allPieces(sol: Solution): PieceRef[] {
  const out: PieceRef[] = [];
  for (const w of [...sol.walls.values()].sort((a, b) => a.wallId - b.wallId)) {
    w.zones.forEach((polys, zone) => {
      polys.forEach(poly => {
        out.push({wallId: w.wallId, zone, poly});
      });
    });
  }
  return out;
}

/** Invariant 1: every outline is convex with positive area. */
export function assertConvex(sol: Solution): void {
  for (const p of allPieces(sol)) {
    if (!isConvex(p.poly) || area(p.poly) < AREA_EPS) {
      throw new Error(
        `wall ${p.wallId} zone ${p.zone}: not a convex positive-area polygon: ${JSON.stringify(p.poly)}`,
      );
    }
  }
}

/** Every pair of pieces (any walls, any zones) overlapping by more than 1 mm². */
export function overlappingPairs(sol: Solution): Array<[string, string, number]> {
  const ps = allPieces(sol);
  const boxes = ps.map(p => aabb(p.poly));
  const out: Array<[string, string, number]> = [];
  for (let i = 0; i < ps.length; i++) {
    for (let j = i + 1; j < ps.length; j++) {
      const a = boxes[i];
      const b = boxes[j];
      if (a.maxX < b.minX || b.maxX < a.minX || a.maxY < b.minY || b.maxY < a.minY) {
        continue;
      }
      const ov = Math.abs(area(convexIntersection(ps[i].poly, ps[j].poly)));
      if (ov > 1) {
        out.push([
          `w${ps[i].wallId}z${ps[i].zone}`,
          `w${ps[j].wallId}z${ps[j].zone}`,
          Math.round(ov),
        ]);
      }
    }
  }
  return out;
}

/** Invariant 2: any overlap must be covered by a flag naming both walls. */
export function assertNoUnflaggedOverlap(sol: Solution): void {
  for (const [a, b] of overlappingPairs(sol)) {
    const wa = Number(a.slice(1, a.indexOf('z')));
    const wb = Number(b.slice(1, b.indexOf('z')));
    const covered = sol.flags.some(
      f => f.severity === 'error' && f.wallIds.includes(wa) && f.wallIds.includes(wb),
    );
    if (!covered) {
      throw new Error(`unflagged overlap between ${a} and ${b}`);
    }
  }
}

export function zoneArea(sol: Solution, wallIds: WallId[], zone: number): number {
  let s = 0;
  for (const id of wallIds) {
    for (const p of sol.walls.get(id)!.zones[zone]) {
      s += Math.abs(area(p));
    }
  }
  return s;
}

/** True if some edge of p and some edge of q are collinear and overlap by at least minLen. */
export function sharesEdge(p: Vec2[], q: Vec2[], minLen = 0.5): boolean {
  if (!p || !q) {
    return false;
  }
  for (let i = 0; i < p.length; i++) {
    const a = p[i];
    const b = p[(i + 1) % p.length];
    const d = sub(b, a);
    const edgeLen = len(d);
    if (edgeLen < 1e-9) {
      continue;
    }
    const u = {x: d.x / edgeLen, y: d.y / edgeLen};
    for (let j = 0; j < q.length; j++) {
      const c = q[j];
      const e = q[(j + 1) % q.length];
      if (Math.abs(cross(u, sub(c, a))) > 1e-6 || Math.abs(cross(u, sub(e, a))) > 1e-6) {
        continue;
      }
      const t0 = dot(u, sub(c, a));
      const t1 = dot(u, sub(e, a));
      const lo = Math.max(0, Math.min(t0, t1));
      const hi = Math.min(edgeLen, Math.max(t0, t1));
      if (hi - lo >= minLen) {
        return true;
      }
    }
  }
  return false;
}

export function errorFlags(sol: Solution): Flag[] {
  return sol.flags.filter(f => f.severity === 'error');
}

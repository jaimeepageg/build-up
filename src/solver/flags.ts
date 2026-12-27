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
  for (const ws of [...sol.walls.values()].sort((a, b) => a.wallId - b.wallId)) {
    for (const zone of ws.zones) {
      for (const poly of zone) {
        pieces.push({wallId: ws.wallId, poly, box: aabb(poly)});
      }
    }
  }
  // `extra` takes the overlap flags raised so far, so each pair of walls is flagged only once.
  const covered = (a: WallId, b: WallId, extra: Flag[]) =>
    [...sol.flags, ...extra].some(
      f => f.severity === 'error' && f.wallIds.includes(a) && f.wallIds.includes(b),
    );
  const out: Flag[] = [];
  for (let i = 0; i < pieces.length; i++) {
    for (let j = i + 1; j < pieces.length; j++) {
      const pieceP = pieces[i];
      const pieceQ = pieces[j];
      if (
        pieceP.box.maxX < pieceQ.box.minX ||
        pieceQ.box.maxX < pieceP.box.minX ||
        pieceP.box.maxY < pieceQ.box.minY ||
        pieceQ.box.maxY < pieceP.box.minY
      ) {
        continue;
      }
      if (covered(pieceP.wallId, pieceQ.wallId, out)) {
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
        wallIds: pieceP.wallId === pieceQ.wallId ? [pieceP.wallId] : [pieceP.wallId, pieceQ.wallId],
        message:
          pieceP.wallId === pieceQ.wallId ? 'layers of this wall overlap' : 'walls overlap here',
      });
    }
  }
  return out;
}

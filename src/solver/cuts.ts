import {type Vec2, add, dist, dot, len, norm, perpLeft, scale} from '../geom2d/vec';
import {boundaryLine, effectiveNormal} from './frame';
import type {JoinEnd} from './join';
import {type HalfPlane, halfPlaneFacing} from '../geom2d/halfplane';
import {type Line, intersectLines, lineThrough} from '../geom2d/line';
import {LEN_EPS} from '../geom2d/polygon';

/** Square end through the node. */
export function freeEndCut(node: Vec2, uOut: Vec2): HalfPlane {
  return halfPlaneFacing({p: node, d: perpLeft(uOut)}, uOut);
}

/** Cut along the bisector of the two outgoing directions (perpendicular when they are opposite). */
export function bisectorCut(node: Vec2, uA: Vec2, uB: Vec2, uSelf: Vec2): HalfPlane {
  const s = add(uA, uB);
  const d = len(s) < 1e-6 ? perpLeft(uA) : norm(s);
  return halfPlaneFacing({p: node, d}, uSelf);
}

/** Zone mitre: the line through the zone's two boundary-intersection points. */
export function mitreCut(pOut: Vec2, pIn: Vec2, uSelf: Vec2): HalfPlane {
  if (dist(pOut, pIn) < LEN_EPS) {
    return halfPlaneFacing({p: pOut, d: perpLeft(uSelf)}, uSelf);
  }
  return halfPlaneFacing(lineThrough(pOut, pIn), uSelf);
}

/**
 * Butt joint in zone z (spec §6.5). The primary runs through to whichever of the secondary's zone
 * faces lies FARTHER along the primary's direction towards the node; the secondary stops at
 * whichever of the primary's faces lies NEARER along its own direction towards the node.
 * Together they fill exactly the region a mitre would.
 */
export function buttCuts(
  primary: JoinEnd,
  secondary: JoinEnd,
  z: number,
): {primary: HalfPlane; secondary: HalfPlane} {
  const pick = (self: JoinEnd, other: JoinEnd, farther: boolean): Line => {
    const mid = (self.frame.offsets[z] + self.frame.offsets[z + 1]) / 2;
    const midLine: Line = {
      p: add(self.frame.a, scale(effectiveNormal(self.frame, self.mirrored), mid)),
      d: self.frame.u,
    };
    const towards = scale(self.uOut, -1);
    let best: Line | null = null;
    let bestT = 0;
    for (const k of [z, z + 1]) {
      const l = boundaryLine(other.frame, k, other.mirrored);
      const x = intersectLines(midLine, l);
      if (!x) {
        continue;
      }
      const t = dot(x, towards);
      if (!best || (farther ? t > bestT : t < bestT)) {
        best = l;
        bestT = t;
      }
    }
    if (!best) {
      throw new Error('butt joint between parallel walls');
    }
    return best;
  };
  return {
    primary: halfPlaneFacing(pick(primary, secondary, true), primary.uOut),
    secondary: halfPlaneFacing(pick(secondary, primary, false), secondary.uOut),
  };
}

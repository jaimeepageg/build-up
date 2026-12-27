import {nodePos, incidentWalls} from '../model/plan';
import type {NodeId, Plan, WallId} from '../model/types';
import {type WallFrame, boundaryLine, extRightOfOutgoing, outgoing, sidesAgree} from './frame';
import {type Vec2, dot, perpLeft, perpRight} from '../geom2d/vec';
import {type HalfPlane, complement, halfPlaneFacing} from '../geom2d/halfplane';
import {freeEndCut} from './cuts';
import {type JoinEnd, joinPair} from './join';
import {isExternal, isSymmetric} from '../model/buildups';
import {zoneThicknesses} from '../model/zones';
import {STRUCTURE_ZONE} from '../model/types';
import {type Cut, type NodeJunction, type SolveOptions, uniformCuts} from './types';

/** Cuts for every (non-collapsed) wall at a node, dispatched by the node's degree. */
export function solveJunction(
  plan: Plan,
  nodeId: NodeId,
  frames: Map<WallId, WallFrame | null>,
  opts: SolveOptions,
): NodeJunction {
  const node = nodePos(plan, nodeId);
  const fs = incidentWalls(plan, nodeId)
    .map(w => frames.get(w.id))
    .filter((f): f is WallFrame => !!f);
  const j: NodeJunction = {nodeId, cuts: new Map(), flags: []};
  if (fs.length === 1) {
    j.cuts.set(fs[0].wall.id, uniformCuts([[freeEndCut(node, outgoing(fs[0], nodeId))]]));
  } else if (fs.length === 2) {
    joinTwo(plan, j, fs[0], fs[1], node, nodeId, opts);
  } else if (fs.length > 2) {
    const [T1, T2] = chooseThroughPair(fs, nodeId);
    joinTwo(plan, j, T1, T2, node, nodeId, opts);
    for (const st of fs) {
      if (st === T1 || st === T2) {
        continue;
      }
      j.cuts.set(st.wall.id, uniformCuts(stemCut(T1, T2, st, node, nodeId)));
    }
    if (fs.length > 3) {
      j.flags.push({
        kind: 'degree-4',
        severity: 'error',
        at: node,
        nodeId,
        wallIds: fs.map(f => f.wall.id),
        message: 'four or more walls meet here; overlaps between them are not solved',
      });
    }
  }
  return j;
}

/** Apply the degree-2 rule to two walls at a node (with mirroring and primary), or cap and flag them. */
function joinTwo(
  plan: Plan,
  j: NodeJunction,
  A: WallFrame,
  B: WallFrame,
  node: Vec2,
  nodeId: NodeId,
  opts: SolveOptions,
) {
  const ends = orientPair(A, B, nodeId);
  if (!ends) {
    j.cuts.set(A.wall.id, uniformCuts([[freeEndCut(node, outgoing(A, nodeId))]]));
    j.cuts.set(B.wall.id, uniformCuts([[freeEndCut(node, outgoing(B, nodeId))]]));
    j.flags.push({
      kind: 'sides-disagree',
      severity: 'error',
      at: node,
      nodeId,
      wallIds: [A.wall.id, B.wall.id],
      message: 'exterior sides disagree, flip one',
    });
    return;
  }
  j.primary = choosePrimary(plan, nodeId, A, B);
  const r = joinPair(ends[0], ends[1], node, opts, j.primary);
  j.cuts.set(A.wall.id, r.a);
  j.cuts.set(B.wall.id, r.b);
  j.flags.push(...r.flags.map(f => ({...f, nodeId})));
}

const TIE_DEG = 0.5;

/**
 * The pair of walls that runs through at a node of degree 3+ (spec §6.5): the envelope wins when
 * exactly two walls are external (degree 3 only); otherwise the pair closest to collinear, with
 * near-ties broken by the lowest sum of wall ids.
 */
export function chooseThroughPair(fs: WallFrame[], nodeId: NodeId): [WallFrame, WallFrame] {
  if (fs.length === 3) {
    const ext = fs.filter(f => isExternal(f.buildUp));
    if (ext.length === 2) {
      return [ext[0], ext[1]];
    }
  }
  const pairs: {p: [WallFrame, WallFrame]; dev: number; ids: number}[] = [];
  for (let i = 0; i < fs.length; i++) {
    for (let k = i + 1; k < fs.length; k++) {
      const c = Math.max(-1, Math.min(1, dot(outgoing(fs[i], nodeId), outgoing(fs[k], nodeId))));
      pairs.push({
        p: [fs[i], fs[k]],
        dev: 180 - (Math.acos(c) * 180) / Math.PI,
        ids: fs[i].wall.id + fs[k].wall.id,
      });
    }
  }
  const best = Math.min(...pairs.map(p => p.dev));
  const near = pairs
    .filter(p => p.dev <= best + TIE_DEG)
    .sort((a, b) => a.ids - b.ids || a.dev - b.dev);
  return near[0].p;
}

/**
 * Clip a stem by the through pair's outermost faces on the stem's side. If the through pair bends
 * towards the stem the allowed region is the intersection of the two face half-planes (convex);
 * if it bends away it is their union, split into two disjoint convex regions.
 */
export function stemCut(
  T1: WallFrame,
  T2: WallFrame,
  stem: WallFrame,
  node: Vec2,
  nodeId: NodeId,
): Cut {
  const us = outgoing(stem, nodeId);
  const ang = (d: Vec2) => Math.atan2(d.y, d.x);
  const mod = (x: number) => ((x % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI);
  const a1 = ang(outgoing(T1, nodeId));
  const d12 = mod(ang(outgoing(T2, nodeId)) - a1);
  const d1s = mod(ang(us) - a1);
  // The stem sits in the angular sector between T1 and T2. Deciding each wall's side from that
  // sector (not from the stem's direction) stays correct when the stem is collinear with one of them.
  const sectorIsCCWFromT1 = d1s < d12;
  const stemSide = sectorIsCCWFromT1 ? d12 : 2 * Math.PI - d12;
  const faceHalf = (T: WallFrame, sectorLeft: boolean): HalfPlane => {
    const ut = outgoing(T, nodeId);
    const onExterior = sectorLeft !== extRightOfOutgoing(T.wall, nodeId);
    const face = boundaryLine(T, onExterior ? 0 : 8);
    return halfPlaneFacing(face, sectorLeft ? perpLeft(ut) : perpRight(ut));
  };
  const H1 = faceHalf(T1, sectorIsCCWFromT1);
  const H2 = faceHalf(T2, !sectorIsCCWFromT1);
  const back = freeEndCut(node, us);
  if (stemSide <= Math.PI + 1e-9) {
    return [[H1, H2, back]];
  }
  return [
    [H1, back],
    [H2, complement(H1), back],
  ];
}

/**
 * Join ends for two walls at a node, mirroring a symmetric wall if that makes the exterior sides
 * agree. Null when the sides disagree and neither wall can be mirrored.
 */
export function orientPair(A: WallFrame, B: WallFrame, nodeId: NodeId): [JoinEnd, JoinEnd] | null {
  const end = (f: WallFrame, mirrored: boolean): JoinEnd => ({
    frame: f,
    uOut: outgoing(f, nodeId),
    mirrored,
  });
  if (sidesAgree(A.wall, B.wall, nodeId)) {
    return [end(A, false), end(B, false)];
  }
  if (isSymmetric(B.buildUp)) {
    return [end(A, false), end(B, true)];
  }
  if (isSymmetric(A.buildUp)) {
    return [end(A, true), end(B, false)];
  }
  return null;
}

/** Which wall's structure runs through: override, else the thicker structure, else the lower id. */
export function choosePrimary(plan: Plan, nodeId: NodeId, A: WallFrame, B: WallFrame): WallId {
  const o = plan.primaryOverride.get(nodeId);
  if (o === A.wall.id || o === B.wall.id) {
    return o;
  }
  const ta = zoneThicknesses(A.buildUp)[STRUCTURE_ZONE];
  const tb = zoneThicknesses(B.buildUp)[STRUCTURE_ZONE];
  if (ta !== tb) {
    return ta > tb ? A.wall.id : B.wall.id;
  }
  return Math.min(A.wall.id, B.wall.id);
}

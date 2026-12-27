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
    const [t1, t2] = chooseThroughPair(fs, nodeId);
    joinTwo(plan, j, t1, t2, node, nodeId, opts);
    for (const st of fs) {
      if (st === t1 || st === t2) {
        continue;
      }
      j.cuts.set(st.wall.id, uniformCuts(stemCut(t1, t2, st, node, nodeId)));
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
  frameA: WallFrame,
  frameB: WallFrame,
  node: Vec2,
  nodeId: NodeId,
  opts: SolveOptions,
) {
  const ends = orientPair(frameA, frameB, nodeId);
  if (!ends) {
    j.cuts.set(frameA.wall.id, uniformCuts([[freeEndCut(node, outgoing(frameA, nodeId))]]));
    j.cuts.set(frameB.wall.id, uniformCuts([[freeEndCut(node, outgoing(frameB, nodeId))]]));
    j.flags.push({
      kind: 'sides-disagree',
      severity: 'error',
      at: node,
      nodeId,
      wallIds: [frameA.wall.id, frameB.wall.id],
      message: 'exterior sides disagree, flip one',
    });
    return;
  }
  j.primary = choosePrimary(plan, nodeId, frameA, frameB);
  const r = joinPair(ends[0], ends[1], node, opts, j.primary);
  j.cuts.set(frameA.wall.id, r.a);
  j.cuts.set(frameB.wall.id, r.b);
  j.flags.push(...r.flags.map(f => ({...f, nodeId})));
}

const TIE_DEG = 0.5;

/**
 * The pair of walls that runs through at a node of degree 3+: the envelope wins when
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
  const pairs: Array<{p: [WallFrame, WallFrame]; dev: number; ids: number}> = [];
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
  t1: WallFrame,
  t2: WallFrame,
  stem: WallFrame,
  node: Vec2,
  nodeId: NodeId,
): Cut {
  const us = outgoing(stem, nodeId);
  const ang = (d: Vec2) => Math.atan2(d.y, d.x);
  const mod = (x: number) => ((x % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI);
  const a1 = ang(outgoing(t1, nodeId));
  const d12 = mod(ang(outgoing(t2, nodeId)) - a1);
  const d1s = mod(ang(us) - a1);
  // The stem sits in the angular sector between t1 and t2. Deciding each wall's side from that
  // sector (not from the stem's direction) stays correct when the stem is collinear with one of them.
  const sectorIsCcwFromT1 = d1s < d12;
  const stemSide = sectorIsCcwFromT1 ? d12 : 2 * Math.PI - d12;
  const faceHalf = (t: WallFrame, sectorLeft: boolean): HalfPlane => {
    const ut = outgoing(t, nodeId);
    const onExterior = sectorLeft !== extRightOfOutgoing(t.wall, nodeId);
    const face = boundaryLine(t, onExterior ? 0 : 8);
    return halfPlaneFacing(face, sectorLeft ? perpLeft(ut) : perpRight(ut));
  };
  const h1 = faceHalf(t1, sectorIsCcwFromT1);
  const h2 = faceHalf(t2, !sectorIsCcwFromT1);
  const back = freeEndCut(node, us);
  if (stemSide <= Math.PI + 1e-9) {
    return [[h1, h2, back]];
  }
  // complement(h1) keeps the two regions disjoint, so the stem's pieces don't overlap each other.
  return [
    [h1, back],
    [h2, complement(h1), back],
  ];
}

/**
 * Join ends for two walls at a node, mirroring a symmetric wall if that makes the exterior sides
 * agree. Null when the sides disagree and neither wall can be mirrored.
 */
export function orientPair(
  frameA: WallFrame,
  frameB: WallFrame,
  nodeId: NodeId,
): [JoinEnd, JoinEnd] | null {
  const end = (f: WallFrame, mirrored: boolean): JoinEnd => ({
    frame: f,
    uOut: outgoing(f, nodeId),
    mirrored,
  });
  if (sidesAgree(frameA.wall, frameB.wall, nodeId)) {
    return [end(frameA, false), end(frameB, false)];
  }
  if (isSymmetric(frameB.buildUp)) {
    return [end(frameA, false), end(frameB, true)];
  }
  if (isSymmetric(frameA.buildUp)) {
    return [end(frameA, true), end(frameB, false)];
  }
  return null;
}

/** Which wall's structure runs through: override, else the thicker structure, else the lower id. */
export function choosePrimary(
  plan: Plan,
  nodeId: NodeId,
  frameA: WallFrame,
  frameB: WallFrame,
): WallId {
  const o = plan.primaryOverride.get(nodeId);
  if (o === frameA.wall.id || o === frameB.wall.id) {
    return o;
  }
  const ta = zoneThicknesses(frameA.buildUp)[STRUCTURE_ZONE];
  const tb = zoneThicknesses(frameB.buildUp)[STRUCTURE_ZONE];
  if (ta !== tb) {
    return ta > tb ? frameA.wall.id : frameB.wall.id;
  }
  return Math.min(frameA.wall.id, frameB.wall.id);
}

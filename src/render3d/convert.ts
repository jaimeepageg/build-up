import {type Vec2, scale} from '../geom2d/vec';
import {type Plane, type Vec3, norm3} from '../geom3d/solid';
import type {MaterialId, Plan} from '../model/types';
import type {WallFrame} from '../solver/frame';

/** Below this squared horizontal length of its normal, a plane counts as a plan cut: no trace. */
const PLAN_CUT_NN = 1e-12;

/** Plan is millimetres with Z up; Three.js scenes here are metres with Y up. */
export function toThree(p: Vec3): [number, number, number] {
  return [p.x / 1000, p.z / 1000, -p.y / 1000];
}

export interface SectionParams {
  /** Millimetres from the plan centre along the plane normal. */
  offset: number;
  azimuthDeg: number;
  /** 0 = vertical plane, 90 = horizontal plan cut. */
  tiltDeg: number;
}

export interface ViewState {
  /** Number of zones hidden from the exterior side (0–8). */
  extPeel: number;
  /** Number of zones hidden from the interior side (0–8). */
  intPeel: number;
  /** Millimetres each zone step moves away from the structure. */
  explode: number;
  hiddenMaterials: Set<MaterialId>;
  section: SectionParams | null;
}

export function zoneVisible(zone: number, extPeel: number, intPeel: number): boolean {
  return zone >= extPeel && zone <= 7 - intPeel;
}

/** Structure stays put; each zone moves out (or in) by one step per zone it sits from the structure. */
export function explodeOffset(f: WallFrame, zone: number, explode: number): Vec2 {
  return scale(f.nExt, explode * (4 - zone));
}

export function planCentre(plan: Plan): Vec2 {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const n of plan.nodes.values()) {
    minX = Math.min(minX, n.x);
    maxX = Math.max(maxX, n.x);
    minY = Math.min(minY, n.y);
    maxY = Math.max(maxY, n.y);
  }
  return plan.nodes.size ? {x: (minX + maxX) / 2, y: (minY + maxY) / 2} : {x: 0, y: 0};
}

/** The section plane; the kept side is dot(n, p) <= d. */
export function sectionPlane(s: SectionParams, centre: Vec2): Plane {
  const az = (s.azimuthDeg * Math.PI) / 180;
  const t = (s.tiltDeg * Math.PI) / 180;
  const n = norm3({x: Math.cos(az) * Math.cos(t), y: Math.sin(az) * Math.cos(t), z: Math.sin(t)});
  return {n, d: n.x * centre.x + n.y * centre.y + s.offset};
}

/**
 * A vertical section square across the wall a→b through its middle, for `sectionPlane(…, anchor)`.
 * Given `facing`, the cut face of the kept half looks that way, towards a camera there.
 */
export function sectionAcross(a: Vec2, b: Vec2, anchor: Vec2, facing?: Vec2): SectionParams {
  // The plane's normal runs a→b and the kept half's cut face looks along it.
  if (facing && (b.x - a.x) * facing.x + (b.y - a.y) * facing.y < 0) {
    return sectionAcross(b, a, anchor);
  }
  const az = Math.atan2(b.y - a.y, b.x - a.x);
  const mid = scale({x: a.x + b.x, y: a.y + b.y}, 0.5);
  const offset = Math.cos(az) * (mid.x - anchor.x) + Math.sin(az) * (mid.y - anchor.y);
  const deg = ((((az * 180) / Math.PI) % 360) + 360) % 360;
  return {offset, azimuthDeg: deg, tiltDeg: 0};
}

/**
 * Where the plane crosses the horizontal plane at height z, as a plan line of length 2 · halfLen
 * centred on the point nearest the anchor. Null for a horizontal plane, which has no such line.
 */
export function planeTrace(
  plane: Plane,
  z: number,
  anchor: Vec2,
  halfLen: number,
): [Vec2, Vec2] | null {
  const nn = plane.n.x * plane.n.x + plane.n.y * plane.n.y;
  if (nn < PLAN_CUT_NN) {
    return null;
  }
  // In plan the trace is n.x·x + n.y·y = d − n.z·z; step from the anchor along (n.x, n.y) onto it.
  const k = (plane.d - plane.n.z * z - plane.n.x * anchor.x - plane.n.y * anchor.y) / nn;
  const mid = {x: anchor.x + k * plane.n.x, y: anchor.y + k * plane.n.y};
  const len = Math.sqrt(nn);
  const dir = {x: -plane.n.y / len, y: plane.n.x / len};
  return [
    {x: mid.x - dir.x * halfLen, y: mid.y - dir.y * halfLen},
    {x: mid.x + dir.x * halfLen, y: mid.y + dir.y * halfLen},
  ];
}

/** The plan direction you look in at a section: into the half it keeps. Null for a plan cut. */
export function sectionKeptSide(plane: Plane): Vec2 | null {
  const nn = plane.n.x * plane.n.x + plane.n.y * plane.n.y;
  if (nn < PLAN_CUT_NN) {
    return null;
  }
  // The kept side is n·p ≤ d, so look against the normal.
  const len = Math.sqrt(nn);
  return {x: -plane.n.x / len, y: -plane.n.y / len};
}

/** The section's trace at height z, spanning the points along it plus `margin` at each end. */
export function traceOver(
  plane: Plane,
  z: number,
  pts: Vec2[],
  margin: number,
): [Vec2, Vec2] | null {
  const unit = pts.length ? planeTrace(plane, z, pts[0], 1) : null;
  if (!unit) {
    return null;
  }
  const mid = scale({x: unit[0].x + unit[1].x, y: unit[0].y + unit[1].y}, 0.5);
  const dir = {x: unit[1].x - mid.x, y: unit[1].y - mid.y};
  const ts = pts.map(p => (p.x - mid.x) * dir.x + (p.y - mid.y) * dir.y);
  const lo = Math.min(...ts) - margin;
  const hi = Math.max(...ts) + margin;
  return [
    {x: mid.x + dir.x * lo, y: mid.y + dir.y * lo},
    {x: mid.x + dir.x * hi, y: mid.y + dir.y * hi},
  ];
}

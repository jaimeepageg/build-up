import {type Vec2, scale} from '../geom2d/vec';
import {type Plane, type Vec3, norm3} from '../geom3d/solid';
import type {MaterialId, Plan} from '../model/types';
import type {WallFrame} from '../solver/frame';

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

/** A vertical section square across the wall a→b through its middle, for `sectionPlane(…, anchor)`. */
export function sectionAcross(a: Vec2, b: Vec2, anchor: Vec2): SectionParams {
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
  if (nn < 1e-12) {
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

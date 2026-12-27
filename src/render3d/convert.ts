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

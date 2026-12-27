import type {Vec2} from '../geom2d/vec';
import {ensureCcw} from '../geom2d/polygon';

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export function add3(a: Vec3, b: Vec3): Vec3 {
  return {x: a.x + b.x, y: a.y + b.y, z: a.z + b.z};
}
export function sub3(a: Vec3, b: Vec3): Vec3 {
  return {x: a.x - b.x, y: a.y - b.y, z: a.z - b.z};
}
export function scale3(a: Vec3, s: number): Vec3 {
  return {x: a.x * s, y: a.y * s, z: a.z * s};
}
export function dot3(a: Vec3, b: Vec3): number {
  return a.x * b.x + a.y * b.y + a.z * b.z;
}
export function cross3(a: Vec3, b: Vec3): Vec3 {
  return {
    x: a.y * b.z - a.z * b.y,
    y: a.z * b.x - a.x * b.z,
    z: a.x * b.y - a.y * b.x,
  };
}
export function norm3(a: Vec3): Vec3 {
  const l = Math.hypot(a.x, a.y, a.z);
  return l === 0 ? {x: 0, y: 0, z: 0} : scale3(a, 1 / l);
}

/** The kept side of a plane is dot3(n, p) <= d. n is unit length. */
export interface Plane {
  n: Vec3;
  d: number;
}

/** Closed convex polyhedron; each face is a convex polygon, counter-clockwise seen from outside. */
export interface ConvexSolid {
  faces: Vec3[][];
}

export function prism(poly: Vec2[], z0: number, z1: number): ConvexSolid {
  const p = ensureCcw(poly);
  const bottom = p.map(q => ({x: q.x, y: q.y, z: z0})).reverse();
  const top = p.map(q => ({x: q.x, y: q.y, z: z1}));
  const sides = p.map((a, i) => {
    const b = p[(i + 1) % p.length];
    return [
      {x: a.x, y: a.y, z: z0},
      {x: b.x, y: b.y, z: z0},
      {x: b.x, y: b.y, z: z1},
      {x: a.x, y: a.y, z: z1},
    ];
  });
  return {faces: [bottom, top, ...sides]};
}

/** Volume via the divergence theorem (sum of signed tetrahedra from the origin). */
export function volume(s: ConvexSolid): number {
  let v = 0;
  for (const f of s.faces) {
    for (let i = 1; i + 1 < f.length; i++) {
      v += dot3(f[0], cross3(f[i], f[i + 1]));
    }
  }
  return v / 6;
}

/** Orthonormal basis of a plane with cross3(e1, e2) === n. Deterministic. */
export function planeBasis(n: Vec3): {e1: Vec3; e2: Vec3} {
  const zAxis = {x: 0, y: 0, z: 1};
  const c = cross3(n, zAxis);
  const e1 = Math.hypot(c.x, c.y, c.z) < 1e-9 ? {x: 1, y: 0, z: 0} : norm3(c);
  return {e1, e2: cross3(n, e1)};
}

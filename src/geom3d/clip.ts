import {AREA_EPS} from '../geom2d/polygon';
import {
  type ConvexSolid,
  type Plane,
  type Vec3,
  add3,
  dot3,
  planeBasis,
  scale3,
  sub3,
  cross3,
} from './solid';

const ON_EPS = 1e-6;

/**
 * Cut a convex solid by a plane, keeping the side dot3(n, p) <= d.
 * Returns the kept solid (closed with the cap) and the cap polygon facing +n.
 */
export function clipByPlane(
  s: ConvexSolid,
  p: Plane,
): {kept: ConvexSolid | null; cap: Vec3[] | null} {
  const dist = (q: Vec3) => dot3(p.n, q) - p.d;
  let max = -Infinity;
  let min = Infinity;
  for (const f of s.faces) {
    for (const q of f) {
      const t = dist(q);
      if (t > max) {
        max = t;
      }
      if (t < min) {
        min = t;
      }
    }
  }
  if (max <= ON_EPS) {
    return {kept: s, cap: null};
  }
  if (min >= -ON_EPS) {
    return {kept: null, cap: null};
  }

  const faces: Vec3[][] = [];
  const onPlane: Vec3[] = [];
  for (const f of s.faces) {
    const out: Vec3[] = [];
    for (let i = 0; i < f.length; i++) {
      const a = f[i];
      const b = f[(i + 1) % f.length];
      const da = dist(a);
      const db = dist(b);
      if (da <= ON_EPS) {
        out.push(a);
      }
      if (Math.abs(da) <= ON_EPS) {
        onPlane.push(a);
      }
      if ((da < -ON_EPS && db > ON_EPS) || (da > ON_EPS && db < -ON_EPS)) {
        const x = add3(a, scale3(sub3(b, a), da / (da - db)));
        out.push(x);
        onPlane.push(x);
      }
    }
    if (out.length >= 3) {
      faces.push(out);
    }
  }

  const cap = buildCap(onPlane, p);
  if (cap) {
    faces.push(cap);
  }
  return {kept: {faces}, cap};
}

function buildCap(points: Vec3[], p: Plane): Vec3[] | null {
  const pts: Vec3[] = [];
  for (const q of points) {
    if (
      !pts.some(
        r =>
          Math.abs(r.x - q.x) <= ON_EPS &&
          Math.abs(r.y - q.y) <= ON_EPS &&
          Math.abs(r.z - q.z) <= ON_EPS,
      )
    ) {
      pts.push(q);
    }
  }
  if (pts.length < 3) {
    return null;
  }
  const c = scale3(
    pts.reduce((sum, q) => add3(sum, q), {x: 0, y: 0, z: 0}),
    1 / pts.length,
  );
  const {e1, e2} = planeBasis(p.n);
  // Counter-clockwise in (e1, e2) is counter-clockwise about n, because cross3(e1, e2) = n.
  const angle = (q: Vec3) => Math.atan2(dot3(sub3(q, c), e2), dot3(sub3(q, c), e1));
  pts.sort((a, b) => angle(a) - angle(b));
  let s = {x: 0, y: 0, z: 0};
  for (let i = 0; i < pts.length; i++) {
    s = add3(s, cross3(pts[i], pts[(i + 1) % pts.length]));
  }
  if (Math.abs(dot3(s, p.n)) / 2 < AREA_EPS) {
    return null;
  }
  return pts;
}

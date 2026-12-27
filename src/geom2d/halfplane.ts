import {type Vec2, dot, perpLeft, lerp} from './vec';
import type {Line} from './line';
import {LEN_EPS} from './polygon';

/** Keeps the points p with dot(n, p) <= c. */
export interface HalfPlane {
  n: Vec2;
  c: number;
}

/** The half-plane bounded by l on the side that `inward` points towards. */
export function halfPlaneFacing(l: Line, inward: Vec2): HalfPlane {
  let n = perpLeft(l.d);
  if (dot(n, inward) > 0) {
    n = {x: -n.x, y: -n.y};
  }
  return {n, c: dot(n, l.p)};
}

export function complement(h: HalfPlane): HalfPlane {
  return {n: {x: -h.n.x, y: -h.n.y}, c: -h.c};
}

/** Sutherland–Hodgman clip of a convex polygon by one half-plane. */
export function clipConvex(poly: Vec2[], h: HalfPlane): Vec2[] {
  const out: Vec2[] = [];
  const push = (p: Vec2) => {
    const last = out[out.length - 1];
    if (!last || Math.abs(last.x - p.x) > LEN_EPS || Math.abs(last.y - p.y) > LEN_EPS) {
      out.push(p);
    }
  };
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i];
    const b = poly[(i + 1) % poly.length];
    const da = dot(h.n, a) - h.c;
    const db = dot(h.n, b) - h.c;
    if (da <= 0) {
      push(a);
    }
    if ((da < 0 && db > 0) || (da > 0 && db < 0)) {
      push(lerp(a, b, da / (da - db)));
    }
  }
  if (out.length > 1) {
    const f = out[0];
    const l = out[out.length - 1];
    if (Math.abs(f.x - l.x) <= LEN_EPS && Math.abs(f.y - l.y) <= LEN_EPS) {
      out.pop();
    }
  }
  return out.length >= 3 ? out : [];
}

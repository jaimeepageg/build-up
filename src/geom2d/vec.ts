export interface Vec2 {
  x: number;
  y: number;
}

export function v(x: number, y: number): Vec2 {
  return {x, y};
}
export function add(a: Vec2, b: Vec2): Vec2 {
  return {x: a.x + b.x, y: a.y + b.y};
}
export function sub(a: Vec2, b: Vec2): Vec2 {
  return {x: a.x - b.x, y: a.y - b.y};
}
export function scale(a: Vec2, s: number): Vec2 {
  return {x: a.x * s, y: a.y * s};
}
export function dot(a: Vec2, b: Vec2): number {
  return a.x * b.x + a.y * b.y;
}
/** z component of the 3D cross product; positive when b is counter-clockwise from a. */
export function cross(a: Vec2, b: Vec2): number {
  return a.x * b.y - a.y * b.x;
}
export function len(a: Vec2): number {
  return Math.hypot(a.x, a.y);
}
export function dist(a: Vec2, b: Vec2): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}
export function norm(a: Vec2): Vec2 {
  const l = len(a);
  return l === 0 ? {x: 0, y: 0} : {x: a.x / l, y: a.y / l};
}
export function perpLeft(a: Vec2): Vec2 {
  return {x: -a.y, y: a.x};
}
export function perpRight(a: Vec2): Vec2 {
  return {x: a.y, y: -a.x};
}
export function lerp(a: Vec2, b: Vec2, t: number): Vec2 {
  return {
    x: a.x + (b.x - a.x) * t,
    y: a.y + (b.y - a.y) * t,
  };
}

import {type Vec3, cross3, sub3, norm3} from '../../src/geom3d/solid';

/** Unsigned area of a planar polygon in 3D. */
export function polyArea3(poly: Vec3[]): number {
  let sx = 0;
  let sy = 0;
  let sz = 0;
  for (let i = 0; i < poly.length; i++) {
    const c = cross3(poly[i], poly[(i + 1) % poly.length]);
    sx += c.x;
    sy += c.y;
    sz += c.z;
  }
  return Math.hypot(sx, sy, sz) / 2;
}

/** Unit normal of a planar polygon, right-handed with its vertex order. */
export function faceNormal(poly: Vec3[]): Vec3 {
  let n = {x: 0, y: 0, z: 0};
  for (let i = 1; i + 1 < poly.length; i++) {
    const c = cross3(sub3(poly[i], poly[0]), sub3(poly[i + 1], poly[0]));
    n = {x: n.x + c.x, y: n.y + c.y, z: n.z + c.z};
  }
  return norm3(n);
}

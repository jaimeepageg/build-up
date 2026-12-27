import {type Vec3, cross3, norm3, sub3} from './solid';

/** Fan-triangulate convex faces with flat normals, in plan coordinates (no axis swap). */
export function toTriangles(faces: Vec3[][]): {positions: Float32Array; normals: Float32Array} {
  let tris = 0;
  for (const f of faces) {
    tris += Math.max(0, f.length - 2);
  }
  const positions = new Float32Array(tris * 9);
  const normals = new Float32Array(tris * 9);
  let offset = 0;
  for (const f of faces) {
    if (f.length < 3) {
      continue;
    }
    let n = {x: 0, y: 0, z: 0};
    for (let i = 1; i + 1 < f.length; i++) {
      const c = cross3(sub3(f[i], f[0]), sub3(f[i + 1], f[0]));
      n = {x: n.x + c.x, y: n.y + c.y, z: n.z + c.z};
    }
    n = norm3(n);
    for (let i = 1; i + 1 < f.length; i++) {
      for (const q of [f[0], f[i], f[i + 1]]) {
        positions[offset] = q.x;
        positions[offset + 1] = q.y;
        positions[offset + 2] = q.z;
        normals[offset] = n.x;
        normals[offset + 1] = n.y;
        normals[offset + 2] = n.z;
        offset += 3;
      }
    }
  }
  return {positions, normals};
}

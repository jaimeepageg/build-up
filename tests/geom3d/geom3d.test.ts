import { v } from '../../src/geom2d/vec';
import { prism, volume, dot3, norm3 } from '../../src/geom3d/solid';
import { clipByPlane } from '../../src/geom3d/clip';
import { toTriangles } from '../../src/geom3d/triangulate';
import { polyArea3, faceNormal } from '../helpers/geom3';

// clipByPlane is the one 3D operation the section plane (and later eaves) depends on.
const cube = prism([v(0, 0), v(1000, 0), v(1000, 1000), v(0, 1000)], 0, 1000);

test('prism volume', () => expect(volume(cube)).toBeCloseTo(1e9, 0));

test('prism faces all point outwards', () => {
  for (const f of cube.faces) {
    const c = f.reduce((s, p) => ({ x: s.x + p.x / f.length, y: s.y + p.y / f.length, z: s.z + p.z / f.length }), { x: 0, y: 0, z: 0 });
    const out = { x: c.x - 500, y: c.y - 500, z: c.z - 500 };
    expect(dot3(faceNormal(f), out)).toBeGreaterThan(0);
  }
});

test('diagonal cut halves the cube; cap is the diagonal rectangle facing the plane normal', () => {
  const n = norm3({ x: 1, y: 1, z: 0 });
  const r = clipByPlane(cube, { n, d: dot3(n, { x: 500, y: 500, z: 0 }) });
  expect(volume(r.kept!)).toBeCloseTo(5e8, -2);
  expect(polyArea3(r.cap!)).toBeCloseTo(Math.SQRT2 * 1e6, -1);
  expect(dot3(faceNormal(r.cap!), n)).toBeGreaterThan(0.99);
});

test('plane misses solid', () => {
  const up = { x: 0, y: 0, z: 1 };
  expect(clipByPlane(cube, { n: up, d: 5000 })).toEqual({ kept: cube, cap: null });
  expect(clipByPlane(cube, { n: up, d: -5000 })).toEqual({ kept: null, cap: null });
});

// Section offsets are often round numbers, so a plane landing exactly on a face is common.
test('plane coincident with a face: whole solid kept, no degenerate cap, no NaN', () => {
  const r = clipByPlane(cube, { n: { x: 0, y: 0, z: 1 }, d: 1000 });
  expect(r.kept).toBe(cube);
  expect(r.cap).toBeNull();
  const r2 = clipByPlane(cube, { n: { x: 0, y: 0, z: -1 }, d: 0 }); // keeps z >= 0: everything
  expect(r2.kept).toBe(cube);
});

test('plane coincident with the far face drops the solid without a cap', () => {
  const r = clipByPlane(cube, { n: { x: 0, y: 0, z: -1 }, d: -1000 }); // keeps z >= 1000
  expect(r).toEqual({ kept: null, cap: null });
});

test('toTriangles: 6 faces x 2 triangles', () => {
  const t = toTriangles(cube.faces);
  expect(t.positions.length).toBe(6 * 2 * 3 * 3);
  expect(t.normals.length).toBe(t.positions.length);
});

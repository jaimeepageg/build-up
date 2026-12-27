import { v, dot } from '../../src/geom2d/vec';
import { intersectLines } from '../../src/geom2d/line';
import { halfPlaneFacing, clipConvex } from '../../src/geom2d/halfplane';
import { area, convexIntersection, isConvex, segmentsIntersect, AREA_EPS } from '../../src/geom2d/polygon';

// These primitives carry every junction in the solver: if line intersection or half-plane
// clipping is off, every layer outline is off.

test('intersectLines: perpendicular and parallel', () => {
  expect(intersectLines({ p: v(0, 0), d: v(1, 0) }, { p: v(5, -3), d: v(0, 1) })).toEqual(v(5, 0));
  expect(intersectLines({ p: v(0, 0), d: v(1, 0) }, { p: v(0, 1), d: v(1, 0) })).toBeNull();
});

test('halfPlaneFacing keeps the inward side', () => {
  const h = halfPlaneFacing({ p: v(0, 0), d: v(0, 1) }, v(1, 0));
  expect(dot(h.n, v(5, 0)) <= h.c).toBe(true);
  expect(dot(h.n, v(-5, 0)) <= h.c).toBe(false);
});

test('clipConvex: square cut in half, and fully removed', () => {
  const sq = [v(0, 0), v(10, 0), v(10, 10), v(0, 10)];
  const h = halfPlaneFacing({ p: v(5, 0), d: v(0, 1) }, v(-1, 0));
  expect(area(clipConvex(sq, h))).toBeCloseTo(50);
  const far = halfPlaneFacing({ p: v(20, 0), d: v(0, 1) }, v(1, 0));
  expect(clipConvex(sq, far)).toEqual([]);
});

test('convexIntersection area of overlapping squares', () => {
  const a = [v(0, 0), v(10, 0), v(10, 10), v(0, 10)];
  const b = [v(5, 5), v(15, 5), v(15, 15), v(5, 15)];
  expect(area(convexIntersection(a, b))).toBeCloseTo(25);
});

// Neighbouring layers share edges; the overlap check must not report touching pieces.
test('touching squares have zero intersection area', () => {
  const a = [v(0, 0), v(10, 0), v(10, 10), v(0, 10)];
  const b = [v(10, 0), v(20, 0), v(20, 10), v(10, 10)];
  expect(Math.abs(area(convexIntersection(a, b)))).toBeLessThan(AREA_EPS);
});

test('isConvex rejects a dart', () => {
  expect(isConvex([v(0, 0), v(10, 0), v(10, 10), v(0, 10)])).toBe(true);
  expect(isConvex([v(0, 0), v(10, 5), v(0, 10), v(3, 5)])).toBe(false);
});

// Walls that meet at a shared node are not "crossing"; only proper intersections are.
test('segmentsIntersect ignores shared endpoints', () => {
  expect(segmentsIntersect(v(0, 0), v(10, 10), v(0, 10), v(10, 0))).toEqual(v(5, 5));
  expect(segmentsIntersect(v(0, 0), v(10, 0), v(10, 0), v(10, 10))).toBeNull();
});

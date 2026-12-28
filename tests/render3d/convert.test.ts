import {v, len, dist} from '../../src/geom2d/vec';
import {wallFrame} from '../../src/solver/frame';
import {
  toThree,
  zoneVisible,
  explodeOffset,
  sectionPlane,
  planCentre,
  planeTrace,
  sectionAcross,
  sectionKeptSide,
  traceOver,
} from '../../src/render3d/convert';
import {sampleHouse} from '../../src/model/sample';
import {rect} from '../helpers/plans';

// Peel works from the outside in (and the inside out), so you can see what each layer hides.
test('peel: exterior peel 2 hides cladding and cavity, keeps the membrane', () => {
  expect([0, 1, 2].map(z => zoneVisible(z, 2, 0))).toEqual([false, false, true]);
  expect(zoneVisible(7, 0, 1)).toBe(false);
  expect(zoneVisible(6, 0, 1)).toBe(true);
});

test('explode: structure stays, outer layers move out, inner layers move in', () => {
  const f = wallFrame(rect(6000, 4000, 'tf140-larch'), 1)!; // wall 1 runs east; exterior is south
  expect(len(explodeOffset(f, 4, 100))).toBeCloseTo(0);
  expect(explodeOffset(f, 0, 100).y).toBeCloseTo(-400);
  expect(explodeOffset(f, 7, 100).y).toBeCloseTo(300);
});

test('plan-cut preset keeps everything below 1200 mm', () => {
  const p = sectionPlane({offset: 1200, azimuthDeg: 0, tiltDeg: 90}, v(5000, 3500));
  expect(p.n.z).toBeCloseTo(1);
  expect(p.d).toBeCloseTo(1200);
});

test('a vertical section at azimuth 0 through the centre keeps the west half', () => {
  const p = sectionPlane({offset: 0, azimuthDeg: 0, tiltDeg: 0}, v(5000, 3500));
  expect(p.n.x).toBeCloseTo(1);
  expect(p.d).toBeCloseTo(5000);
});

test('toThree maps plan Z-up to Three Y-up, in metres', () => {
  expect(toThree({x: 1000, y: 2000, z: 3000})).toEqual([1, 3, -2]);
});

test("planCentre is the middle of the nodes' bounding box", () => {
  expect(planCentre(sampleHouse())).toEqual(v(5000, 3200));
});

// The plan view draws where the section cuts the plan. The line must lie on the plane the 3D view
// cut, or it would show a cut somewhere the model isn't cut; a horizontal plan cut has no line.
test('planeTrace lies on the section plane at the given height, centred on the anchor', () => {
  const centre = v(5000, 3500);
  const plane = sectionPlane({offset: 400, azimuthDeg: 35, tiltDeg: 30}, centre);
  const trace = planeTrace(plane, 1350, centre, 8000);
  expect(trace).not.toBeNull();
  const [p, q] = trace!;
  for (const r of [p, q]) {
    expect(plane.n.x * r.x + plane.n.y * r.y + plane.n.z * 1350 - plane.d).toBeCloseTo(0, 6);
  }
  expect(dist(p, q)).toBeCloseTo(16000);
  // Its middle is the point of the trace nearest the anchor, so the line is centred on the plan.
  const mid = v((p.x + q.x) / 2, (p.y + q.y) / 2);
  const dir = v(q.x - p.x, q.y - p.y);
  expect((centre.x - mid.x) * dir.x + (centre.y - mid.y) * dir.y).toBeCloseTo(0, 3);
  const planCut = sectionPlane({offset: 1200, azimuthDeg: 0, tiltDeg: 90}, centre);
  expect(planeTrace(planCut, 1350, centre, 8000)).toBeNull();
});

// "Through wall" must cut square across the wall at its middle, wherever the anchor is, or the
// section misses the wall it was asked for.
test('sectionAcross gives a vertical plane through the wall midpoint, normal along the wall', () => {
  const a = v(1000, 2000);
  const b = v(4000, 6000);
  const anchor = v(-500, 700);
  const s = sectionAcross(a, b, anchor);
  expect(s.tiltDeg).toBe(0);
  expect(s.azimuthDeg).toBeGreaterThanOrEqual(0);
  expect(s.azimuthDeg).toBeLessThan(360);
  const plane = sectionPlane(s, anchor);
  const mid = v(2500, 4000);
  expect(plane.n.x * mid.x + plane.n.y * mid.y - plane.d).toBeCloseTo(0, 6);
  expect(plane.n.x * 3 + plane.n.y * 4).toBeCloseTo(5, 6);
  // A wall pointing into the third quadrant still gets an azimuth in [0, 360).
  expect(sectionAcross(b, a, anchor).azimuthDeg).toBeCloseTo(180 + s.azimuthDeg, 6);
});

// The plan's section mark points the way you look at the cut, which is into the half the 3D view
// keeps; arrows pointing the other way would send you to the wrong side of the model.
test('sectionKeptSide points into the half the section keeps', () => {
  const centre = v(2000, 1000);
  // Azimuth 0 keeps the west half (see above), so the mark points west.
  const west = sectionKeptSide(sectionPlane({offset: 0, azimuthDeg: 0, tiltDeg: 0}, centre))!;
  expect(west.x).toBeCloseTo(-1, 9);
  expect(west.y).toBeCloseTo(0, 9);
  for (const s of [
    {offset: 300, azimuthDeg: 90, tiltDeg: 30},
    {offset: -500, azimuthDeg: 210, tiltDeg: 60},
  ]) {
    const plane = sectionPlane(s, centre);
    const k = sectionKeptSide(plane)!;
    expect(len(k)).toBeCloseTo(1, 9);
    // A point on the trace, then one step along k at the same height, is on the kept side.
    const [a] = planeTrace(plane, 1350, centre, 8000)!;
    const p = {x: a.x + 1000 * k.x, y: a.y + 1000 * k.y, z: 1350};
    expect(plane.n.x * p.x + plane.n.y * p.y + plane.n.z * p.z).toBeLessThan(plane.d);
  }
  // A plan cut has no trace on the plan, so there is no mark to point.
  expect(
    sectionKeptSide(sectionPlane({offset: 1200, azimuthDeg: 0, tiltDeg: 90}, centre)),
  ).toBeNull();
});

// "Across selected wall" has to show its cut face to the camera; cutting the other way keeps the
// half whose cut face points away, and the user has to orbit round to find it.
test('sectionAcross with a facing direction turns the cut face towards it, either wall direction', () => {
  const anchor = v(0, 0);
  const facing = v(-0.55, -0.95);
  for (const [a, b] of [
    [v(1000, 2000), v(4000, 2000)],
    [v(4000, 2000), v(1000, 2000)],
    [v(0, 0), v(0, 5000)],
  ]) {
    const plane = sectionPlane(sectionAcross(a, b, anchor, facing), anchor);
    // The kept side is n·p ≤ d, so its cut face looks along +n.
    expect(plane.n.x * facing.x + plane.n.y * facing.y).toBeGreaterThan(0);
    const mid = v((a.x + b.x) / 2, (a.y + b.y) / 2);
    expect(plane.n.x * mid.x + plane.n.y * mid.y - plane.d).toBeCloseTo(0, 6);
  }
});

// The plan's section mark ends just outside the building, so its arrows are on screen next to the
// plan rather than metres away.
test('traceOver spans the points along the trace, plus the margin at each end', () => {
  const pts = [v(0, 0), v(8000, 0), v(8000, 5000), v(0, 5000)];
  const plane = sectionPlane({offset: 0, azimuthDeg: 0, tiltDeg: 0}, v(3000, 2500));
  const [a, b] = traceOver(plane, 1350, pts, 600)!;
  // A vertical cut at x = 3000 runs north–south, from 600 below the plan to 600 above it.
  expect(a.x).toBeCloseTo(3000, 6);
  expect(b.x).toBeCloseTo(3000, 6);
  expect(Math.min(a.y, b.y)).toBeCloseTo(-600, 6);
  expect(Math.max(a.y, b.y)).toBeCloseTo(5600, 6);
  const tilted = sectionPlane({offset: 200, azimuthDeg: 35, tiltDeg: 20}, v(3000, 2500));
  const [c, d] = traceOver(tilted, 1350, pts, 600)!;
  const u = v((d.x - c.x) / dist(c, d), (d.y - c.y) / dist(c, d));
  const ts = pts.map(p => (p.x - c.x) * u.x + (p.y - c.y) * u.y);
  expect(Math.min(...ts)).toBeCloseTo(600, 6);
  expect(Math.max(...ts)).toBeCloseTo(dist(c, d) - 600, 6);
  expect(
    traceOver(sectionPlane({offset: 1200, azimuthDeg: 0, tiltDeg: 90}, v(0, 0)), 1350, pts, 600),
  ).toBeNull();
});

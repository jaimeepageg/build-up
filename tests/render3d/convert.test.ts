import { v, len } from '../../src/geom2d/vec';
import { wallFrame } from '../../src/solver/frame';
import { toThree, zoneVisible, explodeOffset, sectionPlane, planCentre } from '../../src/render3d/convert';
import { sampleHouse } from '../../src/model/sample';
import { rect } from '../helpers/plans';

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
  const p = sectionPlane({ offset: 1200, azimuthDeg: 0, tiltDeg: 90 }, v(5000, 3500));
  expect(p.n.z).toBeCloseTo(1);
  expect(p.d).toBeCloseTo(1200);
});

test('a vertical section at azimuth 0 through the centre keeps the west half', () => {
  const p = sectionPlane({ offset: 0, azimuthDeg: 0, tiltDeg: 0 }, v(5000, 3500));
  expect(p.n.x).toBeCloseTo(1);
  expect(p.d).toBeCloseTo(5000);
});

test('toThree maps plan Z-up to Three Y-up, in metres', () => {
  expect(toThree({ x: 1000, y: 2000, z: 3000 })).toEqual([1, 3, -2]);
});

test('planCentre is the middle of the nodes\' bounding box', () => {
  expect(planCentre(sampleHouse())).toEqual(v(5000, 3200));
});

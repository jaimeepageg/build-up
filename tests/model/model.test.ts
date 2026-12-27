import {
  BUILDUPS,
  getBuildUp,
  validateBuildUp,
  isExternal,
  isSymmetric,
} from '../../src/model/buildups';
import {zoneOffsets, zoneThicknesses} from '../../src/model/zones';
import {
  incidentWalls,
  serializePlan,
  deserializePlan,
  loadPlan,
  savePlan,
} from '../../src/model/plan';
import {sampleHouse} from '../../src/model/sample';

// Zone offsets are what make "match layers by what they do" work: every build-up is laid out
// on the same 8 zones, so the airtight zone of one wall lines up with the airtight zone of another.

test('zone offsets: TF-140 larch, structure-outer reference', () => {
  expect(zoneOffsets(getBuildUp('tf140-larch'))).toEqual([
    56, 36, 11, 9, 0, -140, -142, -167, -179.5,
  ]);
});

test('zone offsets: TF-140 render has zero-thick cavity and weather zones at the sheathing face', () => {
  expect(zoneOffsets(getBuildUp('tf140-render'))).toEqual([
    70, 60, 60, 60, 0, -140, -142, -167, -179.5,
  ]);
});

test('zone offsets: partition is centred on its structure', () => {
  expect(zoneOffsets(getBuildUp('partition-89'))).toEqual([
    57, 44.5, 44.5, 44.5, 44.5, -44.5, -44.5, -44.5, -57,
  ]);
});

test('TF-200 differs from TF-140 only in structure depth', () => {
  expect(zoneThicknesses(getBuildUp('tf200-larch'))).toEqual([20, 25, 2, 9, 200, 2, 25, 12.5]);
});

test('all presets are valid; external/symmetric classification', () => {
  for (const b of BUILDUPS) {
    expect(validateBuildUp(b)).toEqual([]);
  }
  expect(isExternal(getBuildUp('tf140-render'))).toBe(true);
  expect(isExternal(getBuildUp('partition-89'))).toBe(false);
  expect(isSymmetric(getBuildUp('partition-89'))).toBe(true);
  expect(isSymmetric(getBuildUp('tf140-larch'))).toBe(false);
});

test('validateBuildUp rejects out-of-order functions and non-positive thickness', () => {
  const base = getBuildUp('tf140-larch');
  expect(validateBuildUp({...base, layers: [...base.layers].reverse()}).length).toBeGreaterThan(0);
  expect(
    validateBuildUp({...base, layers: [{...base.layers[0], thickness: 0}]}).length,
  ).toBeGreaterThan(0);
});

test('getBuildUp throws on an unknown id', () => {
  expect(() => getBuildUp('nope')).toThrow();
});

test('sample house: 14 walls, every node degree 2 or 3, round-trips through JSON', () => {
  const p = sampleHouse();
  expect(p.walls.size).toBe(14);
  for (const n of p.nodes.values()) {
    expect([2, 3]).toContain(incidentWalls(p, n.id).length);
  }
  expect(serializePlan(deserializePlan(serializePlan(p)))).toBe(serializePlan(p));
});

test('sample house loop runs counter-clockwise so flip=false puts the exterior outside', () => {
  const p = sampleHouse();
  // The first wall runs east along y=0; its right-hand (exterior) side is south, i.e. outside the house.
  const w = p.walls.get(Math.min(...p.walls.keys()))!;
  const a = p.nodes.get(w.a)!;
  const b = p.nodes.get(w.b)!;
  expect([a.y, b.y, b.x > a.x, w.flip]).toEqual([0, 0, true, false]);
});

function fakeStorage(init: Record<string, string> = {}) {
  const store = new Map(Object.entries(init));
  // Only the two methods loadPlan and savePlan call are implemented.
  return {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, val: string) => void store.set(k, val),
  } as unknown as Storage;
}

test('loadPlan falls back to sample on garbage', () => {
  expect(loadPlan(fakeStorage({'build-up:plan:v1': '{"nodes": 42'})).walls.size).toBe(14);
});

test('loadPlan falls back to sample when a wall references a missing node', () => {
  const bad = JSON.stringify({
    nodes: [],
    walls: [{id: 1, a: 1, b: 2, buildUp: 'tf140-larch', flip: false}],
    primaryOverride: [],
    wallHeight: 2700,
    nextId: 3,
  });
  expect(loadPlan(fakeStorage({'build-up:plan:v1': bad})).walls.size).toBe(14);
});

test('savePlan then loadPlan restores the same plan', () => {
  const s = fakeStorage();
  const p = sampleHouse();
  p.nodes.get(1)!.x = -250;
  savePlan(p, s);
  expect(serializePlan(loadPlan(s))).toBe(serializePlan(p));
});

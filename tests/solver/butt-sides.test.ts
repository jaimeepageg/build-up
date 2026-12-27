import {solveAll} from '../../src/solver/solve';
import type {Solution} from '../../src/solver/types';
import {area} from '../../src/geom2d/polygon';
import {makePlan, corner} from '../helpers/plans';
import {
  assertConvex,
  assertNoUnflaggedOverlap,
  overlappingPairs,
  sharesEdge,
  zoneArea,
} from '../helpers/invariants';

// No gaps at corners: a butt only moves the split line inside the corner region a mitre would fill,
// so per-zone totals must be identical between the two joint types.
test.each([[90], [-90], [135], [60]])('butt fills the same region as mitre at %s°', ang => {
  const plan = corner(ang, 'tf140-larch', 'tf200-larch');
  const butt = solveAll(plan);
  const mitre = solveAll(plan, {structureJoint: 'mitre'});
  for (let z = 0; z < 8; z++) {
    expect(zoneArea(butt, [1, 2], z)).toBeCloseTo(zoneArea(mitre, [1, 2], z), 0);
  }
  expect(overlappingPairs(butt)).toEqual([]);
  assertConvex(butt);
});

test('the thicker structure runs through by default; override swaps it', () => {
  const plan = corner(90, 'tf140-larch', 'tf200-larch');
  expect(solveAll(plan).junctions.get(2)!.primary).toBe(2); // tf200 wall
  plan.primaryOverride.set(2, 1);
  expect(solveAll(plan).junctions.get(2)!.primary).toBe(1);
});

test('equal structures: the lower wall id runs through', () => {
  expect(solveAll(corner(90, 'tf140-larch', 'tf140-render')).junctions.get(2)!.primary).toBe(1);
});

// "Runs through" must be visible in the geometry, not just recorded: the primary's structure piece
// gets longer than a mitre would make it, and the secondary's shorter.
test('the primary structure piece is longer along its wall than with a mitre', () => {
  const plan = corner(90, 'tf140-larch', 'tf200-larch');
  const lenAlong = (s: Solution, w: number, t: number) =>
    Math.abs(area(s.walls.get(w)!.zones[4][0])) / t;
  const butt = solveAll(plan);
  const mitre = solveAll(plan, {structureJoint: 'mitre'});
  expect(lenAlong(butt, 2, 200)).toBeGreaterThan(lenAlong(mitre, 2, 200));
  expect(lenAlong(butt, 1, 140)).toBeLessThan(lenAlong(mitre, 1, 140));
  // The secondary butts against the primary's face, so their structure pieces share an edge.
  expect(sharesEdge(butt.walls.get(1)!.zones[4][0], butt.walls.get(2)!.zones[4][0])).toBe(true);
});

test('flipped external wall at a corner: flagged, no unflagged overlap', () => {
  const plan = corner(90, 'tf140-larch', 'tf140-larch');
  plan.walls.get(2)!.flip = true;
  const sol = solveAll(plan);
  expect(sol.flags.some(f => f.kind === 'sides-disagree' && f.severity === 'error')).toBe(true);
  assertNoUnflaggedOverlap(sol);
});

test('partitions drawn in opposite directions are mirrored silently', () => {
  // Wall 2 is drawn 3→2, so its sides disagree with wall 1's at node 2 unless the solver mirrors it.
  const plan = makePlan(
    [
      [0, 0],
      [3000, 0],
      [3000, 3000],
    ],
    [
      [1, 2, 'partition-89'],
      [3, 2, 'partition-89'],
    ],
  );
  for (const structureJoint of ['butt', 'mitre'] as const) {
    const sol = solveAll(plan, {structureJoint});
    expect(sol.flags).toEqual([]);
    expect(overlappingPairs(sol)).toEqual([]);
    expect(sharesEdge(sol.walls.get(1)!.zones[4][0], sol.walls.get(2)!.zones[4][0])).toBe(true);
  }
});

test('a partition meeting an external wall with opposite sides is mirrored, not flagged', () => {
  const plan = makePlan(
    [
      [0, 0],
      [3000, 0],
      [3000, 3000],
    ],
    [
      [1, 2, 'tf140-larch'],
      [3, 2, 'partition-89'],
    ],
  );
  const sol = solveAll(plan);
  expect(sol.flags).toEqual([]);
  expect(overlappingPairs(sol)).toEqual([]);
});

// Found by the fuzz test: at a shallow joint (2–3° off straight) the secondary's structure faces are
// nearly parallel to the primary, so a butt sends the primary's studs metres past the corner.
// Shallow and very acute corners therefore mitre their structure too.
test.each([[177.7], [165], [20]])(
  'a %s° joint keeps structure within the corner (no runaway butt)',
  ang => {
    const plan = corner(ang, 'tf140-larch', 'tf140-larch');
    const sol = solveAll(plan);
    const mitre = solveAll(plan, {structureJoint: 'mitre'});
    expect(zoneArea(sol, [1], 4)).toBeCloseTo(zoneArea(mitre, [1], 4), 0);
    expect(zoneArea(sol, [2], 4)).toBeCloseTo(zoneArea(mitre, [2], 4), 0);
  },
);

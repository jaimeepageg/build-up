import {solveAll} from '../../src/solver/solve';
import {makePlan} from '../helpers/plans';
import {
  assertConvex,
  assertNoUnflaggedOverlap,
  overlappingPairs,
  sharesEdge,
} from '../helpers/invariants';

// South external wall in two halves (CCW, exterior south) with a partition going north at x=5000.
function tPlan() {
  return makePlan(
    [
      [0, 0],
      [5000, 0],
      [10000, 0],
      [5000, 3000],
    ],
    [
      [1, 2, 'tf140-larch'],
      [2, 3, 'tf140-larch'],
      [2, 4, 'partition-89'],
    ],
  );
}

// "Which layer runs through" at a T: the envelope does, so its airtight layer stays unbroken.
test('T: the external wall runs through; its airtight layer is continuous across the node', () => {
  const sol = solveAll(tPlan());
  expect(sharesEdge(sol.walls.get(1)!.zones[5][0], sol.walls.get(2)!.zones[5][0])).toBe(true);
  expect(overlappingPairs(sol)).toEqual([]);
  expect(sol.flags).toEqual([]);
});

test("T: every stem layer stops at the through wall's interior face (y = 179.5)", () => {
  const sol = solveAll(tPlan());
  const stem = sol.walls.get(3)!;
  expect(stem.zones.flat().length).toBe(3); // plasterboard, studs, plasterboard all present
  for (const zone of stem.zones) {
    for (const poly of zone) {
      for (const p of poly) {
        expect(p.y).toBeGreaterThanOrEqual(179.5 - 1e-6);
      }
    }
  }
  // ...and reaches it: the stem's studs touch the face.
  expect(Math.min(...stem.zones[4][0].map(p => p.y))).toBeCloseTo(179.5, 6);
});

test('L-house re-entrant corner: external walls stay the through pair even when a partition is collinear', () => {
  // node (5000,5000): external wall 1 runs north into it, wall 2 leaves east (a right turn, so a reflex
  // corner, exterior to the south-east); a partition continues wall 1's line north into the interior.
  const plan = makePlan(
    [
      [5000, 0],
      [5000, 5000],
      [9000, 5000],
      [5000, 9000],
    ],
    [
      [1, 2, 'tf140-larch'],
      [2, 3, 'tf140-larch'],
      [2, 4, 'partition-89'],
    ],
  );
  const sol = solveAll(plan);
  expect(sharesEdge(sol.walls.get(1)!.zones[5][0], sol.walls.get(2)!.zones[5][0])).toBe(true);
  expect(overlappingPairs(sol)).toEqual([]);
  expect(sol.flags).toEqual([]);
});

test('Y with the stem on the convex side: pieces stay convex and disjoint', () => {
  const plan = makePlan(
    [
      [0, 0],
      [-5000, 500],
      [5000, 500],
      [0, -4000],
    ],
    [
      [2, 1, 'partition-89'],
      [1, 3, 'partition-89'],
      [1, 4, 'partition-89'],
    ],
  );
  const sol = solveAll(plan);
  assertConvex(sol);
  expect(overlappingPairs(sol)).toEqual([]);
  expect(sol.walls.get(3)!.zones[4].length).toBeGreaterThan(0);
  expect(sol.flags).toEqual([]);
});

test('Y with the stem on the concave side: pieces stay convex and disjoint', () => {
  const plan = makePlan(
    [
      [0, 0],
      [-5000, -500],
      [5000, -500],
      [0, -4000],
    ],
    [
      [2, 1, 'partition-89'],
      [1, 3, 'partition-89'],
      [1, 4, 'partition-89'],
    ],
  );
  const sol = solveAll(plan);
  assertConvex(sol);
  expect(overlappingPairs(sol)).toEqual([]);
  expect(sol.walls.get(3)!.zones[4].length).toBe(1);
});

test('degree 4 is flagged and never produces an unflagged overlap', () => {
  const plan = makePlan(
    [
      [0, 0],
      [3000, 0],
      [-3000, 0],
      [0, 3000],
      [0, -3000],
    ],
    [
      [1, 2, 'partition-89'],
      [1, 3, 'partition-89'],
      [1, 4, 'partition-89'],
      [1, 5, 'partition-89'],
    ],
  );
  const sol = solveAll(plan);
  expect(sol.flags.some(f => f.kind === 'degree-4')).toBe(true);
  assertNoUnflaggedOverlap(sol);
});

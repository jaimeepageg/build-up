import {solveAll} from '../../src/solver/solve';
import {findChains} from '../../src/solver/chains';
import {sampleHouse} from '../../src/model/sample';
import {makePlan, bayPlan} from '../helpers/plans';
import {assertConvex, overlappingPairs, errorFlags} from '../helpers/invariants';

// The review's case: without re-joining, the bay's side walls overshoot into each other once the
// front is shorter than ~150 mm (their service layers overlapped by ~625 mm²).
test("the reviewer's case: 45° bay with a 100 mm front has no overlaps", () => {
  const sol = solveAll(bayPlan(100));
  expect(overlappingPairs(sol)).toEqual([]);
  expect(errorFlags(sol)).toEqual([]);
});

// Invariant 6: shortening the front to zero never produces invalid geometry, and layers
// drop out one by one: once a zone of the front wall vanishes it never comes back.
test('bay front shrinking to zero: always valid, zones vanish monotonically', () => {
  let alive = 8;
  for (let front = 1800; front >= 0; front -= 10) {
    const sol = solveAll(bayPlan(front));
    assertConvex(sol);
    expect([front, overlappingPairs(sol)]).toEqual([front, []]);
    expect(errorFlags(sol)).toEqual([]);
    const n = sol.walls.get(3)!.zones.filter(z => z.length > 0).length;
    expect([front, n <= alive]).toEqual([front, true]);
    alive = n;
  }
  expect(alive).toBe(0);
});

test('two structure-primary neighbours of a short zig-zag wall never both run across', () => {
  const plan = makePlan(
    [
      [0, 0],
      [3000, 0],
      [3000, -150],
      [6000, -150],
      [6000, 4000],
      [0, 4000],
    ],
    [
      [1, 2, 'tf200-larch'],
      [2, 3, 'tf140-larch'],
      [3, 4, 'tf200-larch'],
      [4, 5, 'tf140-larch'],
      [5, 6, 'tf140-larch'],
      [6, 1, 'tf140-larch'],
    ],
  );
  expect(overlappingPairs(solveAll(plan))).toEqual([]);
});

test('zero-length wall mid-drag: no NaN, no throw, wall fully collapsed', () => {
  const sol = solveAll(bayPlan(0.5));
  expect(sol.walls.get(3)!.zones.every(z => z.length === 0)).toBe(true);
  expect(JSON.stringify([...sol.walls])).not.toContain('null');
  expect(overlappingPairs(sol)).toEqual([]);
});

test('findChains: every wall is in exactly one chain; the sample house splits at its T nodes', () => {
  const plan = sampleHouse();
  const chains = findChains(plan);
  expect(chains.flatMap(c => c.walls).sort((a, b) => a - b)).toEqual(
    [...plan.walls.keys()].sort((a, b) => a - b),
  );
  expect(chains.every(c => !c.closed)).toBe(true);
});

test('findChains: a plain rectangle is one closed chain starting at its lowest wall id', () => {
  const plan = makePlan(
    [
      [0, 0],
      [10, 0],
      [10, 10],
      [0, 10],
    ],
    [
      [3, 4, 'tf140-larch'],
      [1, 2, 'tf140-larch'],
      [2, 3, 'tf140-larch'],
      [4, 1, 'tf140-larch'],
    ],
  );
  const chains = findChains(plan);
  expect(chains.length).toBe(1);
  expect(chains[0].closed).toBe(true);
  expect(chains[0].walls[0]).toBe(1);
  expect([...chains[0].walls].sort()).toEqual([1, 2, 3, 4]);
});

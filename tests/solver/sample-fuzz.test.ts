import {v} from '../../src/geom2d/vec';
import {solveAll} from '../../src/solver/solve';
import {sampleHouse} from '../../src/model/sample';
import {nodePos} from '../../src/model/plan';
import {addNode, addWall, moveNode} from '../../src/model/edit';
import {makePlan} from '../helpers/plans';
import {mulberry32} from '../helpers/rng';
import {assertConvex, assertNoUnflaggedOverlap} from '../helpers/invariants';

// Spec §6.8: on the supported case nothing may be flagged — a flag on the sample house is a solver bug.
test('sample house solves with no flags at all (invariant 2 on the supported case)', () => {
  const sol = solveAll(sampleHouse());
  expect(sol.flags).toEqual([]);
  assertConvex(sol);
  assertNoUnflaggedOverlap(sol);
});

test('crossing walls are flagged', () => {
  const plan = sampleHouse();
  const a = addNode(plan, v(2000, -1000));
  const b = addNode(plan, v(2000, 2000));
  addWall(plan, a, b, 'partition-89', false);
  const sol = solveAll(plan);
  expect(sol.flags.some(f => f.kind === 'crossing' && f.severity === 'error')).toBe(true);
  assertNoUnflaggedOverlap(sol);
});

test('a partition dragged into a parallel wall is flagged as overlap, not drawn silently', () => {
  const plan = sampleHouse();
  const n = [...plan.nodes.values()].find(n => n.x === 7500 && n.y === 3500)!;
  moveNode(plan, n.id, v(9950, 3500));
  const sol = solveAll(plan);
  expect(sol.flags.some(f => f.severity === 'error')).toBe(true);
  assertNoUnflaggedOverlap(sol);
});

test('two separate walls laid over each other get an overlap flag naming both', () => {
  const plan = makePlan(
    [
      [0, 0],
      [3000, 0],
      [1000, 50],
      [4000, 50],
    ],
    [
      [1, 2, 'tf140-larch'],
      [3, 4, 'tf140-larch'],
    ],
  );
  const sol = solveAll(plan);
  expect(
    sol.flags.some(f => f.kind === 'overlap' && f.wallIds.includes(1) && f.wallIds.includes(2)),
  ).toBe(true);
});

test('fuzz: 300 random small moves keep invariants 1, 2 and 7', () => {
  const rnd = mulberry32(42);
  const plan = sampleHouse();
  const ids = [...plan.nodes.keys()];
  for (let i = 0; i < 300; i++) {
    const id = ids[Math.floor(rnd() * ids.length)];
    const p = nodePos(plan, id);
    moveNode(plan, id, v(p.x + (rnd() - 0.5) * 400, p.y + (rnd() - 0.5) * 400));
    const sol = solveAll(plan);
    assertConvex(sol);
    assertNoUnflaggedOverlap(sol);
    expect(JSON.stringify([...solveAll(plan).walls])).toBe(JSON.stringify([...sol.walls]));
  }
});

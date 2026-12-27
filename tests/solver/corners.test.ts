import {solveAll} from '../../src/solver/solve';
import {zoneOffsets} from '../../src/model/zones';
import {getBuildUp} from '../../src/model/buildups';
import {makePlan, rect, corner} from '../helpers/plans';
import {assertConvex, overlappingPairs, zoneArea, sharesEdge} from '../helpers/invariants';

// Convex pieces, no overlaps and no corner gaps, against an analytic answer: a closed rectangle
// loop with identical build-ups has, for each zone, total area = 2·(W + H + 4c)·t, where
// c = zone centre offset and t = zone thickness. Any gap or overlap at a corner changes this
// number.
test('closed rectangle: per-zone area matches the analytic value (no gaps, no overlaps)', () => {
  const sol = solveAll(rect(6000, 4000, 'tf140-larch'), {structureJoint: 'mitre'});
  const o = zoneOffsets(getBuildUp('tf140-larch'));
  for (let z = 0; z < 8; z++) {
    const t = o[z] - o[z + 1];
    if (t === 0) {
      continue;
    }
    const c = (o[z] + o[z + 1]) / 2;
    expect(zoneArea(sol, [1, 2, 3, 4], z)).toBeCloseTo(2 * (6000 + 4000 + 4 * c) * t, 0);
  }
  assertConvex(sol);
  expect(overlappingPairs(sol)).toEqual([]);
  expect(sol.flags).toEqual([]);
});

// Membrane continuity is the reason layers are matched by function. TF-140 and TF-200 put their
// airtight layers at different offsets (−140 and −200). A single plain mitre line would leave the
// two airtight pieces meeting along the same line but at different places, sharing no edge. The
// test fails in that case.
test.each([[90], [135], [-90], [45]])(
  'membrane continuity at a %s° corner between TF-140 and TF-200',
  ang => {
    const sol = solveAll(corner(ang, 'tf140-larch', 'tf200-larch'), {structureJoint: 'mitre'});
    const [a] = sol.walls.get(1)!.zones[5];
    const [b] = sol.walls.get(2)!.zones[5];
    expect(sharesEdge(a, b)).toBe(true);
    assertConvex(sol);
    expect(overlappingPairs(sol)).toEqual([]);
  },
);

test('membrane continuity between larch and render (different outer zones)', () => {
  const sol = solveAll(corner(90, 'tf140-larch', 'tf140-render'), {structureJoint: 'mitre'});
  expect(sharesEdge(sol.walls.get(1)!.zones[5][0], sol.walls.get(2)!.zones[5][0])).toBe(true);
  expect(sol.walls.get(2)!.zones[1]).toEqual([]); // render has no cavity
  expect(sol.walls.get(1)!.zones[1].length).toBe(1); // larch cavity tapers out but still exists
  expect(overlappingPairs(sol)).toEqual([]);
});

test('straight joint between TF-140 and TF-200: clean step + airtight-step info flag', () => {
  const sol = solveAll(
    makePlan(
      [
        [0, 0],
        [5000, 0],
        [10000, 0],
      ],
      [
        [1, 2, 'tf140-larch'],
        [2, 3, 'tf200-larch'],
      ],
    ),
  );
  expect(sol.flags.map(f => [f.kind, f.severity])).toEqual([['airtight-step', 'info']]);
  expect(overlappingPairs(sol)).toEqual([]);
});

test('a straight joint between identical build-ups is seamless and unflagged', () => {
  const sol = solveAll(
    makePlan(
      [
        [0, 0],
        [5000, 0],
        [10000, 0],
      ],
      [
        [1, 2, 'tf140-larch'],
        [2, 3, 'tf140-larch'],
      ],
    ),
  );
  expect(sol.flags).toEqual([]);
  expect(sharesEdge(sol.walls.get(1)!.zones[5][0], sol.walls.get(2)!.zones[5][0])).toBe(true);
});

test('a 10° bend between different build-ups is treated as straight (within 15°)', () => {
  const sol = solveAll(corner(170, 'tf140-larch', 'tf200-larch'));
  expect(sol.flags.some(f => f.kind === 'airtight-step')).toBe(true);
  expect(overlappingPairs(sol)).toEqual([]);
});

test('free ends are square; fold-back is flagged', () => {
  const sol = solveAll(
    makePlan(
      [
        [0, 0],
        [3000, 0],
      ],
      [[1, 2, 'tf140-larch']],
    ),
  );
  expect(zoneArea(sol, [1], 4)).toBeCloseTo(3000 * 140, 0);
  const fold = solveAll(
    makePlan(
      [
        [0, 0],
        [3000, 0],
        [0, 10],
      ],
      [
        [1, 2, 'tf140-larch'],
        [2, 3, 'tf140-larch'],
      ],
    ),
  );
  expect(fold.flags.some(f => f.kind === 'fold-back' && f.severity === 'error')).toBe(true);
});

test('determinism: identical plans give identical output', () => {
  expect(JSON.stringify([...solveAll(rect(6000, 4000, 'tf140-larch')).walls])).toBe(
    JSON.stringify([...solveAll(rect(6000, 4000, 'tf140-larch')).walls]),
  );
});

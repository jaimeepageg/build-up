import {v} from '../../src/geom2d/vec';
import {solveAll} from '../../src/solver/solve';
import {solveIncremental, dirtyWalls} from '../../src/solver/incremental';
import type {Solution} from '../../src/solver/types';
import {sampleHouse} from '../../src/model/sample';
import {nodePos} from '../../src/model/plan';
import {deleteWall, moveNode} from '../../src/model/edit';
import {mulberry32} from '../helpers/rng';
import {bayPlan, makePlan} from '../helpers/plans';

function canon(s: Solution) {
  return JSON.stringify([[...s.walls].sort((a, b) => a[0] - b[0]), s.flags]);
}

// The real guarantee that the dirty set is big enough (spec §6.9): a drag must look exactly like
// a full rebuild, or stale layers would be left behind on screen.
test('fuzz: incremental after every move equals a full rebuild', () => {
  for (const seed of [7, 1]) {
    const rnd = mulberry32(seed);
    const plan = sampleHouse();
    const ids = [...plan.nodes.keys()];
    let sol = solveAll(plan);
    for (let i = 0; i < 300; i++) {
      const id = ids[Math.floor(rnd() * ids.length)];
      const p = nodePos(plan, id);
      moveNode(plan, id, v(p.x + (rnd() - 0.5) * 400, p.y + (rnd() - 0.5) * 400));
      sol = solveIncremental(plan, sol, [id]).solution;
      expect(canon(sol)).toBe(canon(solveAll(plan)));
    }
  }
});

// Collapse reaches past direct neighbours, so this is where a too-small dirty set would show.
// `changed` drives which meshes the 3D view rebuilds: a wall whose layers changed but is missing
// from it would stay stale on screen.
test('incremental equals full while a bay front is dragged to nothing, and `changed` covers every changed wall', () => {
  const plan = bayPlan(1800);
  let sol = solveAll(plan);
  for (let x = 5900; x >= 4100; x -= 20) {
    moveNode(plan, 4, v(x, -600));
    const before = sol;
    const r = solveIncremental(plan, sol, [4]);
    sol = r.solution;
    expect(canon(sol)).toBe(canon(solveAll(plan)));
    for (const [id, w] of sol.walls) {
      if (JSON.stringify(w) !== JSON.stringify(before.walls.get(id))) {
        expect([x, id, r.changed.has(id)]).toEqual([x, id, true]);
      }
    }
  }
});

test('incremental after delete equals full', () => {
  const plan = sampleHouse();
  const partition = [...plan.walls.values()].find(w => w.buildUp === 'partition-89')!;
  deleteWall(plan, partition.id);
  let sol = solveAll(plan);
  for (const n of [...plan.nodes.keys()]) {
    moveNode(plan, n, v(nodePos(plan, n).x - 200, nodePos(plan, n).y + 50));
    sol = solveIncremental(plan, sol, [n]).solution;
    expect(canon(sol)).toBe(canon(solveAll(plan)));
  }
});

test('moving one corner does not touch walls on the far side of the house', () => {
  const plan = sampleHouse();
  const corner = [...plan.nodes.values()].find(n => n.x === 10000 && n.y === 0)!;
  const {changed} = solveIncremental(plan, solveAll(plan), [corner.id]);
  expect(changed.size).toBeLessThan(plan.walls.size);
  expect(dirtyWalls(plan, [corner.id])).toEqual(changed);
});

// Two short walls in a row: when both collapse, the bay side (wall 2) re-joins a wall three hops
// from the dragged node. Only the chain step of dirtyWalls puts wall 2 in `changed`.
test('`changed` reaches along a chain of collapsing walls', () => {
  const plan = makePlan(
    [
      [0, 0],
      [3500, 0],
      [4100, -600],
      [4160, -600],
      [5900, -600],
      [6500, 0],
      [10000, 0],
      [10000, 7000],
      [0, 7000],
    ],
    [
      [1, 2, 'tf140-larch'],
      [2, 3, 'tf140-larch'],
      [3, 4, 'tf140-larch'],
      [4, 5, 'tf140-larch'],
      [5, 6, 'tf140-larch'],
      [6, 7, 'tf140-larch'],
      [7, 8, 'tf140-larch'],
      [8, 9, 'tf140-larch'],
      [9, 1, 'tf140-larch'],
    ],
  );
  let sol = solveAll(plan);
  let sawFarChange = false;
  for (let x = 5900; x >= 4170; x -= 10) {
    moveNode(plan, 5, v(x, -600));
    const before = sol;
    const r = solveIncremental(plan, sol, [5]);
    sol = r.solution;
    expect(canon(sol)).toBe(canon(solveAll(plan)));
    for (const [id, w] of sol.walls) {
      if (JSON.stringify(w) === JSON.stringify(before.walls.get(id))) {
        continue;
      }
      if (id === 2) {
        sawFarChange = true;
      }
      expect([x, id, r.changed.has(id)]).toEqual([x, id, true]);
    }
  }
  expect(sawFarChange).toBe(true); // the scenario really exercises the long reach
});

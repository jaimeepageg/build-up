import {v} from '../../src/geom2d/vec';
import {createPlan, incidentWalls, nodePos, serializePlan} from '../../src/model/plan';
import {sampleHouse} from '../../src/model/sample';
import {type ChangeEvent, PlanController} from '../../src/plan/controller';
import {sidesAgree} from '../../src/solver/frame';
import {solveIncremental} from '../../src/solver/incremental';
import {solveAll} from '../../src/solver/solve';
import type {Solution} from '../../src/solver/types';
import {makePlan} from '../helpers/plans';

function click(c: PlanController, x: number, y: number, tol = 50): void {
  c.pointerDown(v(x, y), tol);
  c.pointerUp(v(x, y), tol);
}

function canon(s: Solution): string {
  return JSON.stringify([[...s.walls].sort((a, b) => a[0] - b[0]), s.flags]);
}

/** Every wall end sits on a node that exists, and no two walls join the same pair of nodes. */
function expectWellFormed(plan: ReturnType<typeof createPlan>): void {
  const pairs = new Set<string>();
  for (const w of plan.walls.values()) {
    expect(plan.nodes.has(w.a) && plan.nodes.has(w.b)).toBe(true);
    expect(w.a).not.toBe(w.b);
    const key = w.a < w.b ? `${w.a}-${w.b}` : `${w.b}-${w.a}`;
    expect(pairs.has(key)).toBe(false);
    pairs.add(key);
  }
}

// A drop onto a node is how walls get joined: the drag must be reported as it happens (so the 3D
// view follows), and the drop must merge the nodes so the solver sees a real junction.
test('dragging a node emits drag events, then merges on drop onto another node', () => {
  const plan = makePlan(
    [
      [0, 0],
      [1000, 0],
      [1000, 1000],
    ],
    [
      [1, 2, 'tf140-larch'],
      [2, 3, 'tf140-larch'],
    ],
  );
  const events: ChangeEvent[] = [];
  const c = new PlanController(plan, e => events.push(e));
  c.pointerDown(v(1000, 1000), 50);
  c.pointerMove(v(500, 500), 50);
  c.pointerUp(v(0, 5), 50);
  expect(events[0]).toEqual({kind: 'drag', movedNodes: [3]});
  expect(events.at(-1)).toEqual({kind: 'topology'});
  expect(plan.nodes.has(3)).toBe(false);
});

// The drag event is what the incremental rebuild runs on. If it left out a moved node, the 3D view
// would show stale layers; feeding it to solveIncremental must match a full solve.
test('drag events name every moved node, so the incremental rebuild matches a full solve', () => {
  const plan = sampleHouse();
  let sol = solveAll(plan);
  const drags: number[][] = [];
  const c = new PlanController(plan, e => {
    if (e.kind === 'drag') {
      drags.push(e.movedNodes);
      sol = solveIncremental(plan, sol, e.movedNodes).solution;
    } else {
      sol = solveAll(plan);
    }
  });
  // Node 12 is the partition junction at (7500, 3500).
  c.pointerDown(v(7500, 3500), 50);
  c.pointerMove(v(7300, 3300), 50);
  c.pointerMove(v(7012, 2990), 50);
  c.pointerUp(v(7012, 2990), 50);
  expect(nodePos(plan, 12)).toEqual(v(7000, 3000));
  expect(canon(sol)).toBe(canon(solveAll(plan)));

  // Translating the south wall (nodes 1 and 2) moves both its nodes; both must be reported.
  drags.length = 0;
  c.pointerDown(v(2000, 0), 50);
  c.pointerMove(v(2000, 160), 50);
  c.pointerUp(v(2010, 240), 50);
  expect(drags.length).toBeGreaterThan(0);
  expect(drags.every(m => m.length === 2 && m.includes(1) && m.includes(2))).toBe(true);
  expect(nodePos(plan, 1)).toEqual(v(0, 250));
  expect(nodePos(plan, 2)).toEqual(v(3500, 250));
  expect(canon(sol)).toBe(canon(solveAll(plan)));
});

// Dragging a node onto its neighbour makes their wall zero length mid-drag. That must not crash
// the solver, and the drop must remove the zero-length wall rather than leave it in the plan.
test('dropping a node onto its neighbour removes the wall between them', () => {
  const plan = makePlan(
    [
      [0, 0],
      [1000, 0],
      [1000, 1000],
    ],
    [
      [1, 2, 'tf140-larch'],
      [2, 3, 'tf140-larch'],
    ],
  );
  let sol = solveAll(plan);
  const c = new PlanController(plan, e => {
    sol = e.kind === 'drag' ? solveIncremental(plan, sol, e.movedNodes).solution : solveAll(plan);
  });
  c.pointerDown(v(1000, 1000), 50);
  c.pointerMove(v(1000, 500), 50);
  c.pointerMove(v(1000, 20), 50);
  expect(nodePos(plan, 3)).toEqual(v(1000, 0));
  c.pointerUp(v(1000, 20), 50);
  expect(plan.nodes.has(3)).toBe(false);
  expect([...plan.walls.keys()]).toEqual([1]);
  expect(sol.walls.size).toBe(1);
  expectWellFormed(plan);
});

// Walls only meet at nodes, so a node dropped on another wall's span must split that wall there.
test('dropping a node onto a wall span splits the wall and joins the node into it', () => {
  // An external wall along y = 0 and a free-standing partition from (2000, 3000) to (2000, 1500).
  const plan = makePlan(
    [
      [0, 0],
      [4000, 0],
      [2000, 3000],
      [2000, 1500],
    ],
    [
      [1, 2, 'tf140-larch'],
      [3, 4, 'partition-89'],
    ],
  );
  const events: ChangeEvent[] = [];
  const c = new PlanController(plan, e => events.push(e));
  c.pointerDown(v(2000, 1500), 50);
  c.pointerMove(v(2000, 600), 50);
  c.pointerUp(v(2010, 30), 50);
  expect(events.at(-1)).toEqual({kind: 'topology'});
  expect(plan.walls.size).toBe(3);
  const junction = plan.walls.get(2)!.b;
  // splitWall re-projects with lerp, so x carries float noise along the wall; y is exact.
  expect(nodePos(plan, junction).x).toBeCloseTo(2010, 9);
  expect(nodePos(plan, junction).y).toBe(0);
  expect(incidentWalls(plan, junction).length).toBe(3);
  expectWellFormed(plan);
});

// A dragged node must not snap to its own walls: dropping onto its own span would split the wall it
// belongs to and replace the node, losing what the user was holding.
test('a dragged node ignores its own walls when snapping', () => {
  const plan = makePlan(
    [
      [0, 0],
      [4000, 0],
    ],
    [[1, 2, 'tf140-larch']],
  );
  const c = new PlanController(plan, () => {});
  c.pointerDown(v(4000, 0), 50);
  c.pointerMove(v(3000, 10), 50);
  c.pointerUp(v(2010, 10), 50);
  expect(plan.nodes.has(2)).toBe(true);
  expect(nodePos(plan, 2)).toEqual(v(2000, 0));
  expect(plan.walls.size).toBe(1);
});

// A click is not a drag: selecting a node that is off the grid, or next to another node, must not
// The app hands the controller each new solution, so a click on any drawn layer of a wall selects
// it, not only a click near the location line.
test("with a solution set, clicking a wall's plasterboard selects that wall", () => {
  const plan = sampleHouse();
  const c = new PlanController(plan, () => {});
  c.solution = solveAll(plan);
  const south = [...plan.walls.values()].find(w => w.a === 1)!.id;
  // The plasterboard, on the inner face, is far from the location line on the structure's outer face.
  const piece = c.solution.walls.get(south)!.zones[7][0];
  const x = piece.reduce((s, p) => s + p.x, 0) / piece.length;
  const y = piece.reduce((s, p) => s + p.y, 0) / piece.length;
  click(c, x, y, 50);
  expect(c.selection).toEqual({kind: 'wall', id: south});
});

// move or merge it. Only the selection changes.
test('clicking a node selects it without moving or merging it', () => {
  const plan = makePlan(
    [
      [0, 0],
      [1013, 7],
      [1040, 7],
    ],
    [
      [1, 2, 'tf140-larch'],
      [2, 3, 'tf140-larch'],
    ],
  );
  const events: ChangeEvent[] = [];
  const c = new PlanController(plan, e => events.push(e));
  click(c, 1013, 7, 10);
  expect(c.selection).toEqual({kind: 'node', id: 2});
  expect(nodePos(plan, 2)).toEqual(v(1013, 7));
  expect(plan.nodes.size).toBe(3);
  expect(events).toEqual([{kind: 'selection'}]);
});

// Each new wall's flip follows the one before it, so a drawn chain has its exterior on one side
// throughout; otherwise every corner would get a sides-disagree error.
test('drawing a chain keeps exterior sides consistent', () => {
  const plan = createPlan();
  const c = new PlanController(plan, () => {});
  c.tool = 'draw';
  c.currentBuildUp = 'tf140-larch';
  c.pointerDown(v(0, 0), 50);
  c.pointerUp(v(0, 0), 50);
  c.pointerDown(v(3000, 0), 50);
  c.pointerUp(v(3000, 0), 50);
  c.pointerDown(v(3000, 3000), 50);
  c.pointerUp(v(3000, 3000), 50);
  c.keyDown('Escape');
  const [w1, w2] = [...plan.walls.values()];
  expect(sidesAgree(w1, w2, w1.b)).toBe(true);
});

// Closing a loop must reuse the start node, so the house is one closed loop with its exterior on
// the same side all the way round, including at the node where it closed.
test('drawing a closed loop reuses the start node and agrees at every corner', () => {
  const plan = createPlan();
  const c = new PlanController(plan, () => {});
  c.tool = 'draw';
  c.currentBuildUp = 'tf140-render';
  for (const [x, y] of [
    [0, 0],
    [4000, 0],
    [4000, 3000],
    [0, 3000],
    [20, -10],
  ]) {
    click(c, x, y);
  }
  c.keyDown('Escape');
  expect(plan.nodes.size).toBe(4);
  expect(plan.walls.size).toBe(4);
  for (const n of plan.nodes.keys()) {
    const [p, q] = incidentWalls(plan, n);
    expect(sidesAgree(p, q, n)).toBe(true);
  }
  expect([...plan.walls.values()].every(w => w.buildUp === 'tf140-render')).toBe(true);
});

// A chain starting on another wall's span must split it, so the new wall begins at a real junction
// instead of floating against the wall.
test('a chain starting on a wall span splits that wall', () => {
  const plan = makePlan(
    [
      [0, 0],
      [4000, 0],
    ],
    [[1, 2, 'tf140-larch']],
  );
  const c = new PlanController(plan, () => {});
  c.tool = 'draw';
  click(c, 2000, 10);
  click(c, 2000, 3000);
  expect(plan.walls.size).toBe(3);
  const start = [...plan.nodes.values()].find(n => n.x === 2000 && n.y === 0);
  expect(start).toBeDefined();
  expect(incidentWalls(plan, start!.id).length).toBe(3);
});

// A chain ending on another wall's span must split it too, or the new wall would end mid-span.
test('a chain ending on a wall span splits that wall', () => {
  const plan = makePlan(
    [
      [0, 0],
      [4000, 0],
    ],
    [[1, 2, 'tf140-larch']],
  );
  const c = new PlanController(plan, () => {});
  c.tool = 'draw';
  click(c, 1500, 3000);
  click(c, 1500, 20);
  expect(plan.walls.size).toBe(3);
  const end = [...plan.nodes.values()].find(n => n.x === 1500 && n.y === 0);
  expect(end).toBeDefined();
  expect(incidentWalls(plan, end!.id).length).toBe(3);
});

// Escape straight after the first click must not leave a node with no walls behind in the plan.
test('ending a chain after one click leaves no orphan node', () => {
  const plan = createPlan();
  const c = new PlanController(plan, () => {});
  c.tool = 'draw';
  click(c, 1000, 1000);
  expect(c.drawFrom).not.toBeNull();
  c.keyDown('Escape');
  expect(c.drawFrom).toBeNull();
  expect(plan.nodes.size).toBe(0);
});

// Leaving the draw tool ends the chain too; otherwise coming back would continue an old chain.
test('switching to the select tool ends the chain', () => {
  const plan = createPlan();
  const c = new PlanController(plan, () => {});
  c.tool = 'draw';
  click(c, 0, 0);
  click(c, 3000, 0);
  c.tool = 'select';
  expect(c.drawFrom).toBeNull();
  c.tool = 'draw';
  click(c, 0, 3000);
  expect(plan.walls.size).toBe(1);
});

// A double click, or a click back on the chain's own end, must not throw or make a zero-length or
// duplicate wall.
test('clicking the same point twice while drawing adds no wall', () => {
  const plan = createPlan();
  const c = new PlanController(plan, () => {});
  c.tool = 'draw';
  click(c, 0, 0);
  click(c, 3000, 0);
  expect(() => click(c, 3000, 0)).not.toThrow();
  expect(() => click(c, 3010, 10)).not.toThrow();
  click(c, 0, 0);
  expect(plan.walls.size).toBe(1);
  expectWellFormed(plan);
});

// The angle snap makes drawn walls run at clean angles, which is how a user draws square rooms.
test('drawing snaps the next wall to 15° steps from the previous node', () => {
  const plan = createPlan();
  const c = new PlanController(plan, () => {});
  c.tool = 'draw';
  click(c, 0, 0);
  c.pointerMove(v(2990, 120), 50);
  expect(c.hover).toEqual({kind: 'angle', p: v(3000, 0)});
  click(c, 2990, 120);
  expect([...plan.nodes.values()].map(n => [n.x, n.y])).toEqual([
    [0, 0],
    [3000, 0],
  ]);
});

// Deleting the wall a chain is drawing from must not leave the chain pointing at a node or wall
// that no longer exists: the next click would throw.
test('deleting a wall while a chain is open ends the chain', () => {
  const plan = makePlan(
    [
      [0, 0],
      [4000, 0],
    ],
    [[1, 2, 'tf140-larch']],
  );
  const c = new PlanController(plan, () => {});
  click(c, 2000, 0);
  c.tool = 'draw';
  click(c, 4000, 0);
  c.keyDown('Backspace');
  expect(plan.walls.size).toBe(0);
  expect(c.drawFrom).toBeNull();
  expect(() => click(c, 1000, 3000)).not.toThrow();
  expectWellFormed(plan);
});

// The same holds for a wall drag: releasing after the wall was deleted must not touch its nodes.
test('deleting a wall mid-drag drops the drag', () => {
  const plan = makePlan(
    [
      [0, 0],
      [4000, 0],
    ],
    [[1, 2, 'tf140-larch']],
  );
  const c = new PlanController(plan, () => {});
  c.pointerDown(v(2000, 0), 50);
  c.pointerMove(v(2000, 300), 50);
  c.keyDown('Delete');
  expect(() => c.pointerMove(v(2000, 600), 50)).not.toThrow();
  expect(() => c.pointerUp(v(2000, 600), 50)).not.toThrow();
  expect(plan.nodes.size).toBe(0);
});

// A drawn wall whose angle-snapped end lands exactly on an existing node must end on that node,
// not on a new node placed on top of it.
test('a drawn wall ending exactly on a node joins it', () => {
  const plan = makePlan(
    [
      [0, 0],
      [3000, 0],
      [6000, 0],
    ],
    [[2, 3, 'tf140-larch']],
  );
  const c = new PlanController(plan, () => {});
  c.tool = 'draw';
  click(c, 0, 0);
  click(c, 2990, 120);
  expect(plan.nodes.size).toBe(3);
  expect(incidentWalls(plan, 2).length).toBe(2);
});

// The same for a node drag released beside a node by less than the hit tolerance: the grid puts it
// on the node, and the drop must merge them.
test('a dragged node gridded onto another node merges with it', () => {
  // An open three-wall chain; dropping its free end (node 4) on node 1 closes it into a loop.
  const plan = makePlan(
    [
      [0, 0],
      [3000, 0],
      [3000, 3000],
      [0, 3000],
    ],
    [
      [1, 2, 'tf140-larch'],
      [2, 3, 'tf140-larch'],
      [3, 4, 'tf140-larch'],
    ],
  );
  const c = new PlanController(plan, () => {});
  c.pointerDown(v(0, 3000), 10);
  c.pointerMove(v(1000, 1000), 10);
  c.pointerUp(v(20, 20), 10);
  expect(plan.nodes.has(4)).toBe(false);
  expect(incidentWalls(plan, 1).length).toBe(2);
  expectWellFormed(plan);
});

// Delete and Backspace (the delete key on Mac keyboards) both remove the selected wall. Afterwards
// the selection must not point at a wall that no longer exists.
test.each(['Delete', 'Backspace'])(
  '%s deletes the selected wall, emits topology and clears the selection',
  key => {
    const plan = makePlan(
      [
        [0, 0],
        [4000, 0],
        [4000, 3000],
      ],
      [
        [1, 2, 'tf140-larch'],
        [2, 3, 'tf140-larch'],
      ],
    );
    const events: ChangeEvent[] = [];
    const c = new PlanController(plan, e => events.push(e));
    click(c, 4000, 1500);
    c.keyDown(key);
    expect([...plan.walls.keys()]).toEqual([1]);
    expect(c.selection).toBeNull();
    expect(events.at(-1)).toEqual({kind: 'topology'});
    // With a node selected, the key removes nothing: deleting nodes is not an operation.
    click(c, 0, 0);
    c.keyDown(key);
    expect(plan.walls.size).toBe(1);
  },
);

// After the app loads a different plan, ids from the old plan mean nothing and must be dropped.
test('setPlan clears the selection and any chain in progress', () => {
  const c = new PlanController(sampleHouse(), () => {});
  click(c, 0, 0);
  expect(c.selection).not.toBeNull();
  c.tool = 'draw';
  click(c, 20000, 20000);
  c.setPlan(createPlan());
  expect(c.selection).toBeNull();
  expect(c.drawFrom).toBeNull();
  expect(c.hover).toBeNull();
});

// The panel's Delete wall button goes through the same path as the key, so both leave the
// controller in the same state; with nothing selected it does nothing and says so.
test('deleteSelected removes the selected wall and reports whether it did', () => {
  const plan = makePlan(
    [
      [0, 0],
      [4000, 0],
      [4000, 3000],
    ],
    [
      [1, 2, 'tf140-larch'],
      [2, 3, 'tf140-larch'],
    ],
  );
  const events: ChangeEvent[] = [];
  const c = new PlanController(plan, e => events.push(e));
  expect(c.deleteSelected()).toBe(false);
  click(c, 4000, 1500);
  expect(c.deleteSelected()).toBe(true);
  expect([...plan.walls.keys()]).toEqual([1]);
  expect(c.selection).toBeNull();
  expect(events.at(-1)).toEqual({kind: 'topology'});
});

// Undo records finished edits. A run's first click only places its start (splitting a wall if it
// lands on one), so the app waits for the first wall: undoing a drawn wall then takes one step.
test('startingChain is true only between the first click of a run and its first wall', () => {
  const plan = makePlan(
    [
      [0, 0],
      [4000, 0],
    ],
    [[1, 2, 'tf140-larch']],
  );
  const c = new PlanController(plan, () => {});
  c.tool = 'draw';
  expect(c.startingChain).toBe(false);
  click(c, 2000, 0);
  expect(c.startingChain).toBe(true);
  click(c, 2000, 3000);
  expect(c.startingChain).toBe(false);
  click(c, 0, 3000);
  expect(c.startingChain).toBe(false);
  c.keyDown('Escape');
  click(c, 4000, 0);
  expect(c.startingChain).toBe(true);
  c.keyDown('Escape');
  expect(c.startingChain).toBe(false);
});

// Undo compares saved plans to tell an edit from no edit. A run abandoned after its first click
// in empty space changed nothing, so the plan must serialize exactly as before, id counter included;
// otherwise it records an empty undo step and throws away the redo steps.
test('a run ended after one click in empty space leaves the plan exactly as it was', () => {
  const plan = makePlan(
    [
      [0, 0],
      [4000, 0],
    ],
    [[1, 2, 'tf140-larch']],
  );
  const before = serializePlan(plan);
  const c = new PlanController(plan, () => {});
  c.tool = 'draw';
  click(c, 2000, 3000);
  c.keyDown('Escape');
  expect(serializePlan(plan)).toBe(before);
});

// The review's reproduction, through the controller as a user would do it: two runs laid along
// the same line, a stub off the middle, then the stub deleted. No two walls may end up joining the
// same pair of nodes, or the solver gives them layers running out to its band extension.
test('deleting a stub off walls drawn along each other leaves no duplicate walls', () => {
  const plan = createPlan();
  const c = new PlanController(plan, () => {});
  c.tool = 'draw';
  click(c, 0, 0);
  click(c, 4000, 0);
  c.keyDown('Escape');
  click(c, 0, 0);
  click(c, 2000, 0);
  click(c, 4000, 0);
  c.keyDown('Escape');
  click(c, 2000, 0);
  click(c, 2000, 2000);
  c.keyDown('Escape');
  c.tool = 'select';
  click(c, 2000, 1000);
  expect(c.deleteSelected()).toBe(true);
  const pairs = [...plan.walls.values()].map(w => [w.a, w.b].sort().join('-'));
  expect(new Set(pairs).size).toBe(pairs.length);
});

// A drag whose release never arrives (another button released instead, or the browser cancelling
// the pointer) must not stay live: otherwise the node follows the cursor with no button held, and
// the next click anywhere moves it there.
test('a new press, or cancelDrag, ends a drag whose release never came, leaving the node where it was dragged', () => {
  const plan = makePlan(
    [
      [0, 0],
      [4000, 0],
      [4000, 3000],
    ],
    [
      [1, 2, 'tf140-larch'],
      [2, 3, 'tf140-larch'],
    ],
  );
  const c = new PlanController(plan, () => {});
  c.gridOn = false;
  c.pointerDown(v(4000, 3000), 50);
  c.pointerMove(v(4500, 3500), 50);
  expect(c.dragging).toBe(true);
  c.pointerDown(v(9000, 9000), 50); // empty space, with no pointerUp before it
  expect(c.dragging).toBe(false);
  c.pointerMove(v(9000, 9000), 50);
  c.pointerUp(v(9000, 9000), 50);
  expect(nodePos(plan, 3)).toEqual(v(4500, 3500));

  c.pointerDown(v(4500, 3500), 50);
  c.pointerMove(v(5000, 3500), 50);
  c.cancelDrag();
  expect(c.dragging).toBe(false);
  c.pointerMove(v(7000, 7000), 50);
  expect(nodePos(plan, 3)).toEqual(v(5000, 3500));
});

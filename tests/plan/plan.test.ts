import {type Vec2, dist, v} from '../../src/geom2d/vec';
import {MATERIALS, getBuildUp} from '../../src/model/buildups';
import {createPlan} from '../../src/model/plan';
import {sampleHouse} from '../../src/model/sample';
import {ZONES} from '../../src/model/types';
import {HIGHLIGHT_FILL, type PlanUi, SELECTION_FILL, drawPlan} from '../../src/plan/draw';
import {hitTest} from '../../src/plan/hit';
import {snapPoint} from '../../src/plan/snap';
import {PlanView, scaleBar} from '../../src/plan/view';
import {solveAll} from '../../src/solver/solve';
import type {Flag, Solution} from '../../src/solver/types';
import {makePlan} from '../helpers/plans';

// Screen Y points down and world Y up; getting the flip wrong mirrors the plan, so the exterior
// side the user sees would be the interior.
test('PlanView round-trips and flips Y', () => {
  const view = new PlanView();
  view.scale = 0.1;
  view.panX = 50;
  view.panY = 400;
  const s = view.toScreen(v(1000, 2000));
  expect(s.y).toBeLessThan(400);
  expect(view.toWorld(s).x).toBeCloseTo(1000);
  expect(view.toWorld(s).y).toBeCloseTo(2000);
});

// Zooming with the wheel must keep the point under the cursor still, or the plan slides away
// from what the user is looking at.
test('zoomAt keeps the world point under the cursor fixed', () => {
  const view = new PlanView();
  view.scale = 0.1;
  view.panX = 30;
  view.panY = 500;
  const cursor = v(320, 210);
  const before = view.toWorld(cursor);
  view.zoomAt(cursor, 1.7);
  expect(view.scale).toBeCloseTo(0.17);
  const after = view.toWorld(cursor);
  expect(after.x).toBeCloseTo(before.x);
  expect(after.y).toBeCloseTo(before.y);
});

// Fit is how the user finds the house again: every node must land on screen, centred.
test('fit puts every node on screen with the plan centred', () => {
  const plan = sampleHouse();
  const view = new PlanView();
  view.fit(plan, 800, 600);
  const xs: number[] = [];
  const ys: number[] = [];
  for (const n of plan.nodes.values()) {
    const s = view.toScreen(v(n.x, n.y));
    expect(s.x).toBeGreaterThan(0);
    expect(s.x).toBeLessThan(800);
    expect(s.y).toBeGreaterThan(0);
    expect(s.y).toBeLessThan(600);
    xs.push(s.x);
    ys.push(s.y);
  }
  expect((Math.min(...xs) + Math.max(...xs)) / 2).toBeCloseTo(400);
  expect((Math.min(...ys) + Math.max(...ys)) / 2).toBeCloseTo(300);
});

// Clicking a warning zooms to the walls involved, so the whole box must be on screen and centred.
test('fitBox shows the whole box, centred, with a margin', () => {
  const view = new PlanView();
  view.fitBox(v(1000, 2000), v(3000, 2500), 800, 600);
  const c = view.toScreen(v(2000, 2250));
  expect(c.x).toBeCloseTo(400, 9);
  expect(c.y).toBeCloseTo(300, 9);
  for (const p of [v(1000, 2000), v(3000, 2500)]) {
    const s = view.toScreen(p);
    expect(s.x).toBeGreaterThan(0);
    expect(s.x).toBeLessThan(800);
    expect(s.y).toBeGreaterThan(0);
    expect(s.y).toBeLessThan(600);
  }
  // The margin is kept: the box does not touch the edges.
  expect(view.toScreen(v(1000, 2000)).x).toBeGreaterThan(50);
});

// The scale bar must state a round length and draw it at exactly that length on screen, or the
// plan's sense of size is a lie; it picks the longest round length that fits the space.
test('scaleBar picks the longest round length that fits, drawn at its true size', () => {
  // Zoomed right in on a corner the bar shows centimetres; zoomed out, tens of metres.
  const steps = [50, 100, 200, 500, 1000, 2000, 5000, 10000, 20000];
  for (const scale of [0.02, 0.05, 0.08, 0.2, 1, 2]) {
    const bar = scaleBar(scale, 120);
    expect(steps).toContain(bar.mm);
    expect(bar.px).toBeCloseTo(bar.mm * scale, 9);
    expect(bar.px).toBeLessThanOrEqual(120);
    const next = steps.find(m => m > bar.mm);
    if (next) {
      expect(next * scale).toBeGreaterThan(120);
    }
  }
});

// An empty plan has no extent; fit must still give a usable view rather than NaN or Infinity.
test('fit on an empty plan gives a finite view', () => {
  const view = new PlanView();
  view.fit(createPlan(), 800, 600);
  expect(Number.isFinite(view.scale) && view.scale > 0).toBe(true);
  expect(Number.isFinite(view.panX) && Number.isFinite(view.panY)).toBe(true);
});

// Grabbing a node must win over grabbing the walls that end there, or nodes could never be dragged.
test('hitTest prefers nodes over walls', () => {
  const plan = sampleHouse();
  expect(hitTest(plan, v(10, 5), 100)?.kind).toBe('node');
  expect(hitTest(plan, v(2000, 20), 100)?.kind).toBe('wall');
  expect(hitTest(plan, v(2000, 2000), 100)).toBeNull();
});

// Walls are drawn at their full build-up thickness, so a click anywhere on a drawn layer must
// select that wall, not only a click near its location line.
test('hitTest with a solution selects the wall whose layer is under the point', () => {
  const plan = sampleHouse();
  const sol = solveAll(plan);
  const south = [...plan.walls.values()].find(w => w.a === 1)!.id;
  const piece = sol.walls.get(south)!.zones[7][0];
  const c = v(
    piece.reduce((s, p) => s + p.x, 0) / piece.length,
    piece.reduce((s, p) => s + p.y, 0) / piece.length,
  );
  // The location line runs along the structure's outer face, so the plasterboard on the inner face
  // is too far from it for the line test alone.
  expect(hitTest(plan, c, 50)).toBeNull();
  expect(hitTest(plan, c, 50, sol)).toMatchObject({kind: 'wall', id: south});
  // Nodes still win, and the empty floor still hits nothing.
  expect(hitTest(plan, v(10, 5), 100, sol)?.kind).toBe('node');
  expect(hitTest(plan, v(2000, 2000), 100, sol)).toBeNull();
});

// The wall hit reports where along the wall it landed (t from a to b), and picks the nearest wall
// when two are within tolerance, so a click selects what is under the cursor.
test('hitTest on a wall reports the nearest wall and its parameter', () => {
  const plan = makePlan(
    [
      [0, 0],
      [4000, 0],
      [0, 60],
      [4000, 60],
    ],
    [
      [1, 2, 'tf140-larch'],
      [3, 4, 'tf140-larch'],
    ],
  );
  expect(hitTest(plan, v(1000, 40), 100)).toEqual({kind: 'wall', id: 2, t: 0.25});
});

// Snapping to a node joins walls and snapping to a span splits one, so those must win over the
// grid, or a click near a node would leave a gap of a few millimetres instead of a junction.
test('snap priority: node beats wall beats grid', () => {
  const plan = sampleHouse();
  expect(snapPoint(plan, v(30, -20), {grid: 50, tolMm: 100}).kind).toBe('node');
  expect(snapPoint(plan, v(2010, 40), {grid: 50, tolMm: 100})).toMatchObject({
    kind: 'wall',
    p: v(2010, 0),
  });
  expect(snapPoint(plan, v(2012, 2038), {grid: 50, tolMm: 10})).toMatchObject({
    kind: 'grid',
    p: v(2000, 2050),
  });
});

// With the grid off, the same ladder holds and a free point stays exactly where the user put it.
test('snap priority with the grid off: node, wall, then the point itself', () => {
  const plan = sampleHouse();
  // Nodes and walls share one id counter, so look up the south wall from (0,0) rather than guess.
  const south = [...plan.walls.values()].find(w => w.a === 1)!.id;
  expect(snapPoint(plan, v(30, -20), {grid: null, tolMm: 100})).toMatchObject({
    kind: 'node',
    nodeId: 1,
    p: v(0, 0),
  });
  expect(snapPoint(plan, v(2010, 40), {grid: null, tolMm: 100})).toMatchObject({
    kind: 'wall',
    wallId: south,
    p: v(2010, 0),
  });
  expect(snapPoint(plan, v(2012, 2038), {grid: null, tolMm: 10})).toEqual({
    kind: 'none',
    p: v(2012, 2038),
  });
});

// A wall snap names the wall so the caller can split it, and lands on the span, not near an end.
test('wall snap names the wall and projects onto its span', () => {
  const plan = makePlan(
    [
      [0, 0],
      [3000, 3000],
    ],
    [[1, 2, 'tf140-larch']],
  );
  const r = snapPoint(plan, v(1000, 1200), {grid: 50, tolMm: 200});
  expect(r.kind).toBe('wall');
  expect(r.wallId).toBe(1);
  expect(r.p.x).toBeCloseTo(1100);
  expect(r.p.y).toBeCloseTo(1100);
});

// A dragged node must not snap to itself or to its own walls, or it could never leave its spot.
test('excluded nodes and walls are skipped by snapping', () => {
  const plan = makePlan(
    [
      [0, 0],
      [4000, 0],
    ],
    [[1, 2, 'tf140-larch']],
  );
  const opts = {grid: 50, tolMm: 100, excludeNodes: new Set([1]), excludeWalls: new Set([1])};
  expect(snapPoint(plan, v(10, 10), opts)).toMatchObject({kind: 'grid', p: v(0, 0)});
  expect(snapPoint(plan, v(2010, 30), opts)).toMatchObject({kind: 'grid', p: v(2000, 50)});
});

// While drawing, the angle snap applies however far the cursor is off the step, so a wall drawn
// roughly horizontal comes out exactly horizontal.
test('angle snap holds 15° steps from the draw origin', () => {
  const r = snapPoint(createPlan(), v(1000, 30), {grid: null, tolMm: 10, from: v(0, 0)});
  expect(r.kind).toBe('angle');
  expect(r.p.y).toBeCloseTo(0);
});

// While drawing, the angle wins over the grid, keeps the length the user dragged out, and with the
// grid on the length is rounded along the ray so walls come out in whole grid steps.
test('angle snap keeps the length, rounded to the grid along the ray', () => {
  const from = v(100, 100);
  const off = snapPoint(createPlan(), v(100 + 700, 100 + 740), {grid: null, tolMm: 10, from});
  expect(off.kind).toBe('angle');
  const l = Math.hypot(700, 740);
  expect(dist(off.p, from)).toBeCloseTo(l);
  expect(off.p.x - from.x).toBeCloseTo(off.p.y - from.y);

  const on = snapPoint(createPlan(), v(100 + 700, 100 + 740), {grid: 50, tolMm: 10, from});
  expect(on.kind).toBe('angle');
  expect(dist(on.p, from)).toBeCloseTo(Math.round(l / 50) * 50);
  expect(on.p.x - from.x).toBeCloseTo(on.p.y - from.y);
});

// A vertical wall drawn with the angle snap must be exactly vertical: floating-point noise would
// make the solver see a slightly skewed wall.
test('angle snap on the axes gives exact coordinates', () => {
  const r = snapPoint(createPlan(), v(1020, 3010), {grid: 50, tolMm: 10, from: v(1000, 0)});
  expect(r).toEqual({kind: 'angle', p: v(1000, 3000)});
});

// A grid or angle point that lands exactly on a node or a wall must join it, not sit on top of it
// as a separate node: two nodes in one place would look joined but not be a junction.
test('a grid or angle point landing on a node or wall span snaps to it', () => {
  const plan = makePlan(
    [
      [0, 0],
      [3000, 0],
      [6000, 0],
      [0, 4000],
    ],
    [[1, 4, 'tf140-larch']],
  );
  const angle = snapPoint(plan, v(2990, 120), {grid: 50, tolMm: 50, from: v(-3000, 0)});
  expect(angle).toMatchObject({kind: 'node', nodeId: 2, p: v(3000, 0)});
  const grid = snapPoint(plan, v(5980, 20), {grid: 50, tolMm: 10});
  expect(grid).toMatchObject({kind: 'node', nodeId: 3, p: v(6000, 0)});
  const span = snapPoint(plan, v(20, 1010), {grid: 50, tolMm: 10});
  expect(span).toMatchObject({kind: 'wall', wallId: 1, p: v(0, 1000)});
});

// Nodes and walls still beat the angle snap, so a chain can close onto an existing node.
test('node and wall snaps beat the angle snap', () => {
  const plan = makePlan(
    [
      [0, 0],
      [3000, 0],
      [3000, 3000],
    ],
    [[2, 3, 'tf140-larch']],
  );
  const from = v(0, 0);
  const opts = {grid: 50, tolMm: 100, from, excludeNodes: new Set([1])};
  expect(snapPoint(plan, v(2950, 2960), opts)).toMatchObject({kind: 'node', nodeId: 3});
  expect(snapPoint(plan, v(2960, 1234), opts)).toMatchObject({kind: 'wall', wallId: 1});
});

// The cursor sitting on the draw origin has no direction, so the angle snap steps aside for the grid.
test('angle snap at the origin itself falls back to the grid', () => {
  const r = snapPoint(createPlan(), v(1010, 990), {grid: 50, tolMm: 10, from: v(1010, 990)});
  expect(r).toEqual({kind: 'grid', p: v(1000, 1000)});
});

interface Call {
  op: string;
  args: unknown[];
  fillStyle: unknown;
  strokeStyle: unknown;
  path: Vec2[];
}

/** A canvas context that records what is drawn; vitest runs in node, where there is no canvas. */
function recordingContext(): {ctx: CanvasRenderingContext2D; calls: Call[]} {
  const calls: Call[] = [];
  let path: Vec2[] = [];
  const state: Record<string, unknown> = {
    fillStyle: '#000',
    strokeStyle: '#000',
    canvas: {width: 800, height: 600},
  };
  const ctx = new Proxy(state, {
    get(target, key: string) {
      if (key in target) {
        return target[key];
      }
      return (...args: unknown[]) => {
        if (key === 'beginPath') {
          path = [];
        } else if (key === 'moveTo' || key === 'lineTo') {
          path.push(v(args[0] as number, args[1] as number));
        }
        calls.push({
          op: key,
          args,
          fillStyle: target.fillStyle,
          strokeStyle: target.strokeStyle,
          path: [...path],
        });
      };
    },
    set(target, key: string, value) {
      target[key] = value;
      return true;
    },
  });
  return {ctx: ctx as unknown as CanvasRenderingContext2D, calls};
}

function hex(c: number): string {
  return `#${c.toString(16).padStart(6, '0')}`;
}

const NO_UI: PlanUi = {
  selection: null,
  hover: null,
  drawFrom: null,
  cursor: null,
  sectionLine: null,
  sectionLook: null,
  highlight: [],
  grid: null,
};

// The plan draws the same solver pieces as the 3D view, so plan and 3D always agree: every
// non-empty piece is filled once, in its layer's material colour.
test('drawPlan fills every layer piece with its material colour', () => {
  const plan = sampleHouse();
  const sol = solveAll(plan);
  const view = new PlanView();
  view.fit(plan, 800, 600);
  const expected = new Map<string, number>();
  for (const [id, ws] of sol.walls) {
    const bu = getBuildUp(plan.walls.get(id)!.buildUp);
    ws.zones.forEach((pieces, z) => {
      const m = bu.layers.find(l => l.fn === ZONES[z])?.material;
      const n = pieces.filter(p => p.length >= 3).length;
      if (m && n) {
        const c = hex(MATERIALS[m].color);
        expected.set(c, (expected.get(c) ?? 0) + n);
      }
    });
  }
  const {ctx, calls} = recordingContext();
  drawPlan(ctx, plan, sol, view, NO_UI);
  const fills = new Map<string, number>();
  // Polygon fills only; node dots are arcs and are not layer pieces.
  for (const c of calls.filter(c => c.op === 'fill' && c.path.length >= 3)) {
    fills.set(String(c.fillStyle), (fills.get(String(c.fillStyle)) ?? 0) + 1);
  }
  expect(fills).toEqual(expected);
});

// Errors and notes must look different, so the user can tell what is broken from what is merely
// worth knowing: red rings for errors, amber for info, each centred on its flag.
test('drawPlan rings error flags in red and info flags in amber', () => {
  const plan = createPlan();
  const flag = (severity: Flag['severity'], at: Vec2): Flag => ({
    kind: 'crossing',
    severity,
    at,
    wallIds: [],
    message: '',
  });
  const sol: Solution = {
    walls: new Map(),
    junctions: new Map(),
    chainFlags: new Map(),
    flags: [flag('error', v(1000, 0)), flag('info', v(0, 1000))],
  };
  const view = new PlanView();
  view.scale = 0.1;
  view.panX = 100;
  view.panY = 500;
  const {ctx, calls} = recordingContext();
  drawPlan(ctx, plan, sol, view, NO_UI);
  const arcs = calls.filter(c => c.op === 'arc');
  const at = (p: Vec2) => arcs.find(c => c.args[0] === p.x && c.args[1] === p.y);
  const err = at(view.toScreen(v(1000, 0)));
  const info = at(view.toScreen(v(0, 1000)));
  expect(err).toBeDefined();
  expect(info).toBeDefined();
  const strokeAfter = (arc: Call) =>
    calls.slice(calls.indexOf(arc)).find(c => c.op === 'stroke')?.strokeStyle;
  expect(strokeAfter(err!)).toBe('#c62828');
  expect(strokeAfter(info!)).toBe('#b7791f');
});

// The draw preview shows where the next wall will go, and the section line where the cut is, so
// both must be drawn between the points they were given.
test('drawPlan draws the drawing preview and the section line', () => {
  const plan = createPlan();
  const sol = solveAll(plan);
  const view = new PlanView();
  view.scale = 0.1;
  view.panX = 100;
  view.panY = 500;
  const {ctx, calls} = recordingContext();
  drawPlan(ctx, plan, sol, view, {
    ...NO_UI,
    drawFrom: v(0, 0),
    cursor: v(2000, 0),
    sectionLine: [v(-1000, 500), v(3000, 500)],
  });
  const strokedPaths = calls.filter(c => c.op === 'stroke').map(c => c.path);
  const has = (p: Vec2, q: Vec2) =>
    strokedPaths.some(
      path =>
        path.length === 2 &&
        dist(path[0], view.toScreen(p)) < 1e-9 &&
        dist(path[1], view.toScreen(q)) < 1e-9,
    );
  expect(has(v(0, 0), v(2000, 0))).toBe(true);
  expect(has(v(-1000, 500), v(3000, 500))).toBe(true);
});

function piecesOf(plan: ReturnType<typeof sampleHouse>, wallId: number, view: PlanView) {
  const ws = solveAll(plan).walls.get(wallId)!;
  return ws.zones
    .flat()
    .filter(p => p.length >= 3)
    .map(p => p.map(q => view.toScreen(q)));
}

function filledWith(calls: Call[], style: string): Vec2[][] {
  return calls.filter(c => c.op === 'fill' && String(c.fillStyle) === style).map(c => c.path);
}

// A selected wall must read as one object whatever its materials, so every one of its layer
// pieces is washed in the selection colour, and nothing else is.
test('drawPlan washes every piece of the selected wall in the selection colour', () => {
  const plan = sampleHouse();
  const sol = solveAll(plan);
  const wallId = [...plan.walls.keys()][0];
  const view = new PlanView();
  view.fit(plan, 800, 600);
  const {ctx, calls} = recordingContext();
  drawPlan(ctx, plan, sol, view, {...NO_UI, selection: {kind: 'wall', id: wallId}});
  const washed = filledWith(calls, SELECTION_FILL);
  expect(washed).toEqual(piecesOf(plan, wallId, view));
});

// Hovering a warning or a corner row lights up the walls it names, so ids in the panel can be
// found in the plan.
test('drawPlan highlights the walls named in ui.highlight', () => {
  const plan = sampleHouse();
  const sol = solveAll(plan);
  const [w1, w2] = [...plan.walls.keys()];
  const view = new PlanView();
  view.fit(plan, 800, 600);
  const {ctx, calls} = recordingContext();
  drawPlan(ctx, plan, sol, view, {
    ...NO_UI,
    highlight: [
      {kind: 'wall', id: w1},
      {kind: 'wall', id: w2},
    ],
  });
  const lit = filledWith(calls, HIGHLIGHT_FILL);
  expect(lit).toEqual([...piecesOf(plan, w1, view), ...piecesOf(plan, w2, view)]);
});

function gridLines(calls: Call[], view: PlanView): number[] {
  // Grid lines are the vertical strokes that run the full canvas height.
  return calls
    .filter(c => c.op === 'stroke' && c.path.length === 2)
    .filter(c => c.path[0].x === c.path[1].x && c.path[0].y === 0 && c.path[1].y === 600)
    .map(c => view.toWorld(c.path[0]).x);
}

// The grid drawn is the grid points snap to: lines only on multiples of the snap step, thinned
// out when zoomed out so they never crowd closer than 12 px, and none when snapping is off.
test('drawPlan draws grid lines on the snap grid, at least 12 px apart', () => {
  const plan = createPlan();
  const sol = solveAll(plan);
  const view = new PlanView();
  view.scale = 0.05;
  view.panX = 37;
  view.panY = 300;
  const {ctx, calls} = recordingContext();
  drawPlan(ctx, plan, sol, view, {...NO_UI, grid: 50});
  const xs = gridLines(calls, view);
  expect(xs.length).toBeGreaterThan(10);
  for (const x of xs) {
    expect(Math.abs(x / 50 - Math.round(x / 50))).toBeLessThan(1e-6);
  }
  for (let i = 1; i < xs.length; i++) {
    expect((xs[i] - xs[i - 1]) * view.scale).toBeGreaterThanOrEqual(12);
  }
  const off = recordingContext();
  drawPlan(off.ctx, plan, sol, view, NO_UI);
  expect(gridLines(off.calls, view)).toEqual([]);
});

// The section mark's end ticks point the way you look at the cut, so the plan says which half of
// the model is kept.
test('drawPlan points both section end marks towards the kept side', () => {
  const plan = createPlan();
  const sol = solveAll(plan);
  const view = new PlanView();
  view.scale = 0.1;
  view.panX = 100;
  view.panY = 500;
  const a = v(-1000, 500);
  const b = v(3000, 500);
  const {ctx, calls} = recordingContext();
  drawPlan(ctx, plan, sol, view, {...NO_UI, sectionLine: [a, b], sectionLook: v(0, -1)});
  for (const end of [a, b]) {
    const s = view.toScreen(end);
    const tick = calls.find(
      c =>
        c.op === 'stroke' &&
        c.path.length === 2 &&
        dist(c.path[0], s) < 1e-9 &&
        Math.abs(c.path[1].x - s.x) < 1e-9,
    );
    expect(tick).toBeDefined();
    // Plan south is screen down.
    expect(tick!.path[1].y).toBeGreaterThan(s.y);
  }
});

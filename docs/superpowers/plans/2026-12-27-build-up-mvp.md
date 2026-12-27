# Build-up MVP Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A browser app where a single-storey house plan becomes a live 3D model with every wall layer as its own solid, junctions solved by layer function, with peel, explode and a hatched section plane at any angle.

**Architecture:** "A+" from the spec. Junctions are solved in 2D plan: each wall zone's outline is its band intersected with half-planes (cuts) produced at each node, so outlines are always convex. Each outline is extruded to a `ConvexSolid` that can be cut by any plane. Three.js only draws the triangles we produce; meshes are updated in place.

**Tech Stack:** TypeScript (strict), Vite, Vitest, Three.js (+ OrbitControls). No other runtime dependencies.

**Spec:** `docs/superpowers/specs/2026-12-27-build-up-mvp-design.md` — read it before any task. Section numbers below (§6.5 etc.) refer to it.

## Global Constraints

- No geometry, CSG, polygon-clipping or triangulation library (no three-bvh-csg, earcut, clipper, Three `ExtrudeGeometry`/`ShapeGeometry`). Three.js is for drawing triangles and camera controls only.
- Units are millimetres. Plan = XY, Z up. Convert to Three's Y-up only in `src/render3d/` via `toThree` (Task 11).
- Wall height: one global value, default `2700`.
- Grid snap default `50` mm; angle snap `15°` while drawing.
- Exterior side is to the RIGHT of a→b when `flip === false`.
- Zone order (exterior → interior), index 0..7: `ext-finish, ext-cavity, weather, sheathing, structure, airtight, service, int-finish`. Boundary index 0..8; boundary k sits between zone k−1 and zone k. Offsets are positive towards the exterior.
- Thresholds: near-straight `1°` (identical build-ups) / `15°` (different build-ups); fold-back within `1°` of overlapping; through-pair tie `0.5°`; collapsed wall when node distance `< 1` mm.
- Epsilons: `AREA_EPS = 0.01` mm², `LEN_EPS = 1e-6` mm (geometric degeneracy), parallel test `|cross| < 1e-9`.
- Ids are positive integers (`NodeId = number`, `WallId = number`), so "lowest sum of wall ids" (§6.5) is well defined. This deviates from the spec's `string` sketch; the spec's sketch was illustrative.
- Fail loud: unsupported or invalid states produce a `Flag`, never silent wrong geometry. An overlap without a covering flag is a bug.
- Mesh objects are never recreated during a drag; vanished layers are hidden.
- Total size target 5–10k lines including tests.
- Not a git repo yet: Task 1 runs `git init`. Commit after every task.

## Review Focus

1. **Dragging a node onto its neighbour** (a wall becomes zero length mid-drag): no crash, no NaN; the wall is treated as fully collapsed; on drop the nodes merge and the zero-length wall is removed. Tests: Task 8 (`zero-length wall mid-drag`), Task 4 (`mergeNodes removes zero-length and duplicate walls`).
2. **Corrupt or old-format localStorage**: the app loads the sample house instead of a blank screen. Test: Task 3 (`loadPlan falls back to sample on garbage`).
3. **Topology edits that change chain structure** (deleting a partition turns a T node into a degree-2 node): the next full solve is valid and the next incremental drag still equals a full rebuild. Test: Task 10 (`incremental after delete equals full`).
4. **Drawing a wall across an existing wall mid-span**: a `crossing` flag appears; nothing throws. Test: Task 9 (`crossing walls are flagged`).
5. **Section plane coincident with a face or missing the house entirely** (round offsets make coincidence likely): no NaN, no zero-area cap, solid kept whole or dropped whole. Tests: Task 2 (`plane coincident with a face`, `plane misses solid`).

---

## File Structure

```
package.json, tsconfig.json, vite.config.ts, index.html, .gitignore
src/
  geom2d/vec.ts          Vec2 ops
  geom2d/line.ts         Line, intersectLines
  geom2d/halfplane.ts    HalfPlane, construction, clipConvex, complement
  geom2d/polygon.ts      area, isConvex, convexIntersection, aabb, segment intersection
  geom3d/solid.ts        Vec3, Plane, ConvexSolid, prism, volume
  geom3d/clip.ts         clipByPlane
  geom3d/triangulate.ts  toTriangles
  model/types.ts         LayerFn, ZONES, Layer, BuildUp, Node, Wall, Plan, MaterialId
  model/buildups.ts      MATERIALS, BUILDUPS, getBuildUp, validateBuildUp, isExternal, isSymmetric
  model/zones.ts         zoneThicknesses, zoneOffsets
  model/plan.ts          createPlan, incidentWalls, otherNode, nodePos, serialize/deserialize, save/load
  model/sample.ts        sampleHouse
  model/edit.ts          editing operations
  solver/types.ts        Cut, ZoneCuts, Flag, WallSolution, Solution, SolveOptions
  solver/frame.ts        WallFrame, wallFrame, boundaryLine, outgoing, extRightOfOutgoing, sidesAgree
  solver/cuts.ts         freeEndCut, bisectorCut, mitreCut, buttCuts
  solver/join.ts         JoinEnd, joinPair (degree-2 rule, reused by T and collapse)
  solver/junction.ts     solveJunction (dispatch by degree, through pair, stems)
  solver/pieces.ts       bandPolygon, wallPieces
  solver/chains.ts       findChains, resolveChain (collapse)
  solver/flags.ts        detectOverlaps, detectCrossings
  solver/solve.ts        solveAll, solveWalls
  solver/incremental.ts  dirtyWalls, solveIncremental
  render3d/convert.ts    toThree, zoneVisible, explodeOffset, sectionPlane, planCentre
  render3d/scene.ts      createScene
  render3d/hatch.ts      createHatchMaterial, setHatchPlane
  render3d/layers.ts     LayerMeshes
  plan/view.ts           PlanView
  plan/hit.ts            hitTest
  plan/snap.ts           snapPoint
  plan/draw.ts           drawPlan
  plan/controller.ts     PlanController
  ui/app.ts              App (state, wiring, persistence, rAF loop)
  ui/toolbar.ts          toolbar + bottom panel DOM
  main.ts
tests/  (mirrors src/)   + tests/helpers/plans.ts, tests/helpers/invariants.ts, tests/helpers/rng.ts
```

---

### Task 1: Scaffold and 2D geometry primitives

**Files:**
- Create: `package.json`, `tsconfig.json`, `vite.config.ts`, `index.html`, `.gitignore`, `src/main.ts` (placeholder), `src/geom2d/{vec,line,halfplane,polygon}.ts`
- Test: `tests/geom2d/geom2d.test.ts`

**Interfaces:**
- Produces:
  - `type Vec2 = { x: number; y: number }`; `v(x,y)`, `add`, `sub`, `scale`, `dot`, `cross` (z of 2D cross), `len`, `norm`, `perpLeft(a) = (-a.y, a.x)`, `perpRight(a) = (a.y, -a.x)`, `dist`, `lerp`.
  - `interface Line { p: Vec2; d: Vec2 }` (d unit). `intersectLines(a: Line, b: Line): Vec2 | null` (null when `|cross(a.d,b.d)| < 1e-9`). `lineThrough(p: Vec2, q: Vec2): Line`.
  - `interface HalfPlane { n: Vec2; c: number }` — keeps points with `dot(n,p) <= c`. `halfPlaneFacing(l: Line, inward: Vec2): HalfPlane` — keeps the side `inward` points towards from the line. `complement(h): HalfPlane` (`{n:-n, c:-c}`). `clipConvex(poly: Vec2[], h: HalfPlane): Vec2[]` (Sutherland–Hodgman, drops consecutive duplicates within `LEN_EPS`, returns `[]` if fewer than 3 points).
  - `area(poly): number` (signed, CCW positive). `isConvex(poly, eps=1e-6): boolean`. `convexIntersection(a, b): Vec2[]` (clip `a` by each edge half-plane of CCW `b`). `aabb(poly): {minX,minY,maxX,maxY}`. `segmentsIntersect(p1,p2,q1,q2): Vec2 | null` (proper intersection only, excluding shared endpoints within 1e-6). `ensureCcw(poly)`.
  - Constants exported from `polygon.ts`: `AREA_EPS = 0.01`, `LEN_EPS = 1e-6`.

- [ ] **Step 1: Scaffold.** `git init`; `npm init -y`; `npm i three`; `npm i -D typescript vite vitest @types/three`. `package.json` scripts: `"dev": "vite"`, `"build": "tsc --noEmit && vite build"`, `"test": "vitest run"`. `tsconfig.json`: `strict: true`, `target: ES2022`, `module: ESNext`, `moduleResolution: bundler`, `include: ["src","tests"]`. `.gitignore`: `node_modules`, `dist`. `index.html` with `<div id="app">` and `<script type="module" src="/src/main.ts">`.

- [ ] **Step 2: Write failing tests**

```ts
test('intersectLines: perpendicular and parallel', () => {
  expect(intersectLines({p:v(0,0),d:v(1,0)}, {p:v(5,-3),d:v(0,1)})).toEqual(v(5,0));
  expect(intersectLines({p:v(0,0),d:v(1,0)}, {p:v(0,1),d:v(1,0)})).toBeNull();
});
test('halfPlaneFacing keeps the inward side', () => {
  const h = halfPlaneFacing({p:v(0,0),d:v(0,1)}, v(1,0));
  expect(dot(h.n, v(5,0)) <= h.c).toBe(true);
  expect(dot(h.n, v(-5,0)) <= h.c).toBe(false);
});
test('clipConvex: square cut in half, and fully removed', () => {
  const sq = [v(0,0),v(10,0),v(10,10),v(0,10)];
  const h = halfPlaneFacing({p:v(5,0),d:v(0,1)}, v(-1,0));
  expect(area(clipConvex(sq, h))).toBeCloseTo(50);
  const far = halfPlaneFacing({p:v(20,0),d:v(0,1)}, v(1,0));
  expect(clipConvex(sq, far)).toEqual([]);
});
test('convexIntersection area of overlapping squares', () => {
  const a = [v(0,0),v(10,0),v(10,10),v(0,10)], b = [v(5,5),v(15,5),v(15,15),v(5,15)];
  expect(area(convexIntersection(a,b))).toBeCloseTo(25);
});
test('touching squares have zero intersection area', () => {
  const a = [v(0,0),v(10,0),v(10,10),v(0,10)], b = [v(10,0),v(20,0),v(20,10),v(10,10)];
  expect(Math.abs(area(convexIntersection(a,b)))).toBeLessThan(AREA_EPS);
});
test('isConvex rejects a dart', () => {
  expect(isConvex([v(0,0),v(10,0),v(10,10),v(0,10)])).toBe(true);
  expect(isConvex([v(0,0),v(10,5),v(0,10),v(3,5)])).toBe(false);
});
test('segmentsIntersect ignores shared endpoints', () => {
  expect(segmentsIntersect(v(0,0),v(10,10),v(0,10),v(10,0))).toEqual(v(5,5));
  expect(segmentsIntersect(v(0,0),v(10,0),v(10,0),v(10,10))).toBeNull();
});
```

- [ ] **Step 3: Run** `npx vitest run tests/geom2d` — expect FAIL (modules missing).
- [ ] **Step 4: Implement** the four `src/geom2d/*.ts` files with the signatures above.
- [ ] **Step 5: Run** `npx vitest run tests/geom2d` — expect PASS. Run `npx tsc --noEmit` — expect no errors.
- [ ] **Step 6: Commit** `git add -A && git commit -m "chore: scaffold; feat: 2D geometry primitives"`

---

### Task 2: 3D convex solids and plane clipping

**Files:**
- Create: `src/geom3d/solid.ts`, `src/geom3d/clip.ts`, `src/geom3d/triangulate.ts`, `tests/helpers/geom3.ts`
- Test: `tests/geom3d/geom3d.test.ts`

**Interfaces:**
- Consumes: `Vec2`, `ensureCcw` (Task 1).
- Produces:
  - `type Vec3 = { x: number; y: number; z: number }` with `add3, sub3, scale3, dot3, cross3, norm3`.
  - `interface Plane { n: Vec3; d: number }` — the kept side is `dot3(n,p) <= d`; `n` unit.
  - `interface ConvexSolid { faces: Vec3[][] }` — each face a convex polygon, CCW seen from outside.
  - `prism(poly: Vec2[], z0: number, z1: number): ConvexSolid` (poly made CCW first; bottom, top and one side face per edge).
  - `volume(s: ConvexSolid): number` (divergence theorem).
  - `clipByPlane(s: ConvexSolid, p: Plane): { kept: ConvexSolid | null; cap: Vec3[] | null }`. Vertices within `1e-6` of the plane count as on it. If every vertex is on the kept side (≤ +eps): `kept = s`, `cap = null`. If none: `kept = null`, `cap = null`. Otherwise clip each face, gather on-plane points, dedupe within 1e-6, order them by angle around their centroid in the plane basis, and orient the cap so its normal is `+p.n`. A cap with fewer than 3 points or area < `AREA_EPS` → `cap = null`.
  - `planeBasis(n: Vec3): { e1: Vec3; e2: Vec3 }` (orthonormal, deterministic: e1 = norm(cross(n, Z)) unless n ∥ Z, then e1 = X).
  - `toTriangles(faces: Vec3[][]): { positions: Float32Array; normals: Float32Array }` — fan per face, flat normals, plan coordinates (no axis swap).
  - Test helpers in `tests/helpers/geom3.ts` (also used in Task 12): `polyArea3(poly: Vec3[]): number` and `faceNormal(poly: Vec3[]): Vec3`.

- [ ] **Step 1: Write failing tests**

```ts
const cube = prism([v(0,0),v(1000,0),v(1000,1000),v(0,1000)], 0, 1000);
test('prism volume', () => expect(volume(cube)).toBeCloseTo(1e9, 0));
test('diagonal cut halves the cube; cap is the square diagonal rectangle', () => {
  const n = norm3({x:1,y:1,z:0});
  const r = clipByPlane(cube, { n, d: dot3(n, {x:500,y:500,z:0}) });
  expect(volume(r.kept!)).toBeCloseTo(5e8, -2);
  expect(polyArea3(r.cap!)).toBeCloseTo(Math.SQRT2 * 1e6, -1); // helper in test: |sum cross|/2
  expect(dot3(faceNormal(r.cap!), n)).toBeGreaterThan(0.99);
});
test('plane misses solid', () => {
  const up = {x:0,y:0,z:1};
  expect(clipByPlane(cube, { n: up, d: 5000 })).toEqual({ kept: cube, cap: null });
  expect(clipByPlane(cube, { n: up, d: -5000 })).toEqual({ kept: null, cap: null });
});
test('plane coincident with a face: whole solid kept, no degenerate cap, no NaN', () => {
  const r = clipByPlane(cube, { n: {x:0,y:0,z:1}, d: 1000 });
  expect(r.kept).toBe(cube); expect(r.cap).toBeNull();
  const r2 = clipByPlane(cube, { n: {x:0,y:0,z:-1}, d: 0 }); // keeps z >= 0: everything
  expect(r2.kept).toBe(cube);
});
test('toTriangles: 6 faces x 2 triangles', () => {
  expect(toTriangles(cube.faces).positions.length).toBe(6 * 2 * 3 * 3);
});
```

- [ ] **Step 2: Run** `npx vitest run tests/geom3d` — expect FAIL.
- [ ] **Step 3: Implement** `solid.ts`, `clip.ts`, `triangulate.ts` as specified.
- [ ] **Step 4: Run** — expect PASS.
- [ ] **Step 5: Commit** `feat: convex solids, plane clipping, triangulation`

---

### Task 3: Model — types, build-ups, zone offsets, plan, persistence, sample house

**Files:**
- Create: `src/model/{types,buildups,zones,plan,sample}.ts`
- Test: `tests/model/model.test.ts`

**Interfaces:**
- Produces:
  - `types.ts`: `type LayerFn` (8 literals, §6.3); `const ZONES: readonly LayerFn[]` in zone order; `type MaterialId = 'larch'|'render'|'battens'|'membrane-breather'|'osb'|'woodfibre'|'mineral-wool-stud'|'membrane-airtight'|'plasterboard'`; `type HatchKind = 'diagonal'|'diagonal-steep'|'cross'|'zigzag'|'dots'|'stipple'|'solid'`; `interface Layer { fn: LayerFn; thickness: number; material: MaterialId; name: string }`; `interface BuildUp { id: string; name: string; layers: Layer[]; reference: 'structure-outer'|'structure-centre' }`; `type NodeId = number; type WallId = number`; `interface Node { id: NodeId; x: number; y: number }`; `interface Wall { id: WallId; a: NodeId; b: NodeId; buildUp: string; flip: boolean }`; `interface Plan { nodes: Map<NodeId, Node>; walls: Map<WallId, Wall>; primaryOverride: Map<NodeId, WallId>; wallHeight: number; nextId: number }`.
  - `buildups.ts`: `MATERIALS: Record<MaterialId, { name: string; color: number; hatch: HatchKind }>` (colours are the builder's call; hatch per §6.7: mineral-wool-stud `zigzag`, battens `diagonal`, larch `diagonal-steep`, osb/woodfibre `cross`, plasterboard `dots`, render `stipple`, both membranes `solid`). `BUILDUPS: BuildUp[]` with ids `'tf140-larch'`, `'tf200-larch'`, `'tf140-render'`, `'partition-89'`, values exactly as §6.4 (membranes 2 mm, with a code comment saying this is a display compromise). `getBuildUp(id): BuildUp` (throws on unknown). `validateBuildUp(b): string[]` (errors: fn not strictly increasing, thickness ≤ 0). `isExternal(b)`: has a `weather` or `sheathing` layer. `isSymmetric(b)`: `reference === 'structure-centre'`, only `ext-finish`, `structure`, `int-finish` layers, and both finishes have the same material and thickness.
  - `zones.ts`: `zoneThicknesses(b): number[]` (length 8, 0 for missing). `zoneOffsets(b): number[]` (length 9, boundary offsets, decreasing; `structure-outer` puts boundary 4 at 0; `structure-centre` puts the midpoint of boundaries 4 and 5 at 0).
  - `plan.ts`: `createPlan(wallHeight = 2700): Plan`; `newId(plan): number`; `nodePos(plan, id): Vec2`; `incidentWalls(plan, nodeId): Wall[]` (sorted by id); `otherNode(wall, nodeId): NodeId`; `serializePlan(plan): string` (JSON with arrays) / `deserializePlan(s): Plan` (throws on invalid shape, unknown build-up id or a wall referencing a missing node); `savePlan(plan, storage = localStorage)`; `loadPlan(storage = localStorage): Plan` (key `'build-up:plan:v1'`; returns `sampleHouse()` when missing or when deserialize throws).
  - `sample.ts`: `sampleHouse(): Plan` — the plan below.

**Sample house** (CCW loop, so `flip: false` puts the exterior outside; node coordinates in mm):

| Walls (in order, CCW) | Build-up |
|---|---|
| (0,0)→(3500,0) | tf140-larch |
| (3500,0)→(4100,−600)→(5900,−600)→(6500,0) — bay, 3 walls | tf140-larch |
| (6500,0)→(7500,0)→(10000,0) — 2 walls | tf140-larch |
| (10000,0)→(10000,7000) | tf200-larch |
| (10000,7000)→(7500,7000)→(0,7000) — 2 walls | tf140-render |
| (0,7000)→(0,3500)→(0,0) — 2 walls | tf140-larch |
| partitions (7500,0)→(7500,3500)→(7500,7000) and (0,3500)→(7500,3500) | partition-89 |

This has a bay, corners between different build-ups (tf140-larch/tf200-larch, tf200-larch/tf140-render, tf140-render/tf140-larch), external T-junctions with partition stems, and a partition-on-partition T.

- [ ] **Step 1: Write failing tests**

```ts
test('zone offsets: TF-140 larch, structure-outer reference', () => {
  expect(zoneOffsets(getBuildUp('tf140-larch'))).toEqual([56, 36, 11, 9, 0, -140, -142, -167, -179.5]);
});
test('zone offsets: TF-140 render has zero-thick cavity and weather zones at the sheathing face', () => {
  expect(zoneOffsets(getBuildUp('tf140-render'))).toEqual([70, 60, 60, 60, 0, -140, -142, -167, -179.5]);
});
test('zone offsets: partition is centred on its structure', () => {
  expect(zoneOffsets(getBuildUp('partition-89'))).toEqual([57, 44.5, 44.5, 44.5, 44.5, -44.5, -44.5, -44.5, -57]);
});
test('all presets are valid; external/symmetric classification', () => {
  for (const b of BUILDUPS) expect(validateBuildUp(b)).toEqual([]);
  expect(isExternal(getBuildUp('tf140-render'))).toBe(true);
  expect(isExternal(getBuildUp('partition-89'))).toBe(false);
  expect(isSymmetric(getBuildUp('partition-89'))).toBe(true);
  expect(isSymmetric(getBuildUp('tf140-larch'))).toBe(false);
});
test('validateBuildUp rejects out-of-order functions', () => {
  const bad = { ...getBuildUp('tf140-larch'), layers: [...getBuildUp('tf140-larch').layers].reverse() };
  expect(validateBuildUp(bad).length).toBeGreaterThan(0);
});
test('sample house: 14 walls, every node degree 2 or 3, round-trips through JSON', () => {
  const p = sampleHouse();
  expect(p.walls.size).toBe(14);
  for (const n of p.nodes.values()) expect([2, 3]).toContain(incidentWalls(p, n.id).length);
  expect(serializePlan(deserializePlan(serializePlan(p)))).toBe(serializePlan(p));
});
test('loadPlan falls back to sample on garbage', () => {
  const store = new Map([['build-up:plan:v1', '{"nodes": 42']]);
  const storage = { getItem: (k: string) => store.get(k) ?? null, setItem() {} } as unknown as Storage;
  expect(loadPlan(storage).walls.size).toBe(14);
});
```

- [ ] **Step 2: Run** `npx vitest run tests/model/model.test.ts` — expect FAIL.
- [ ] **Step 3: Implement** the five model files.
- [ ] **Step 4: Run** — expect PASS.
- [ ] **Step 5: Commit** `feat: model types, build-up presets, zone offsets, sample house`

---

### Task 4: Editing operations

**Files:**
- Create: `src/model/edit.ts`
- Test: `tests/model/edit.test.ts`

**Interfaces:**
- Consumes: `Plan`, `newId`, `incidentWalls`, `otherNode`, `nodePos` (Task 3); `extRightOfOutgoing` is defined here and re-exported by `solver/frame.ts` (Task 5), because drawing needs it before the solver exists.
- Produces (all mutate `plan` in place):
  - `addNode(plan, p: Vec2): NodeId`
  - `addWall(plan, a: NodeId, b: NodeId, buildUp: string, flip: boolean): WallId` (throws if `a === b`)
  - `moveNode(plan, id, p: Vec2): void`
  - `translateWall(plan, wallId, delta: Vec2): NodeId[]` (moves both nodes; returns their ids)
  - `deleteWall(plan, wallId): void` (removes nodes left with no walls, and any `primaryOverride` that names the wall)
  - `splitWall(plan, wallId, p: Vec2): NodeId` (new node at the projection of `p` onto the wall; both halves keep `buildUp` and `flip`; the original id stays on the a-side half)
  - `mergeNodes(plan, keep: NodeId, drop: NodeId): void` (rewires walls; then deletes walls with `a === b` and duplicate walls joining the same node pair, keeping the lowest id)
  - `setBuildUp(plan, wallId, id)`, `toggleFlip(plan, wallId)`
  - `swapPrimary(plan, nodeId, currentPrimary: WallId): void` — degree-2 nodes only. Sets `primaryOverride` for the node to the other incident wall.
  - `extRightOfOutgoing(wall: Wall, nodeId: NodeId): boolean` = `(nodeId === wall.a) !== wall.flip`. Travelling out of `nodeId` along the wall, is the exterior on the right?
  - `flipToMatch(plan, nodeId, continuesFrom: WallId | null): boolean` — the `flip` value for a new wall whose `a` is `nodeId`, so that the sides agree with `continuesFrom` (returns `false` if null). Rule: sides agree iff `extRightOfOutgoing(A,n) !== extRightOfOutgoing(B,n)`; for the new wall `extRightOfOutgoing = !flip`, so `flip = extRightOfOutgoing(continuesFrom, n)`.

- [ ] **Step 1: Write failing tests**

```ts
test('splitWall keeps build-up and flip, projects the point onto the wall', () => {
  const p = createPlan(); const a = addNode(p, v(0,0)), b = addNode(p, v(1000,0));
  const w = addWall(p, a, b, 'tf140-larch', true);
  const n = splitWall(p, w, v(400, 250));
  expect(nodePos(p, n)).toEqual(v(400, 0));
  expect([...p.walls.values()].every(x => x.flip && x.buildUp === 'tf140-larch')).toBe(true);
  expect(p.walls.size).toBe(2);
});
test('mergeNodes removes zero-length and duplicate walls', () => {
  const p = createPlan(); const a = addNode(p, v(0,0)), b = addNode(p, v(1000,0)), c = addNode(p, v(1000,10));
  addWall(p, a, b, 'tf140-larch', false); addWall(p, b, c, 'tf140-larch', false); addWall(p, a, c, 'tf140-larch', false);
  mergeNodes(p, b, c);  // b-c becomes zero length; a-c duplicates a-b
  expect(p.walls.size).toBe(1);
  expect(p.nodes.has(c)).toBe(false);
});
test('deleteWall removes orphan nodes and stale primary overrides', () => {
  const p = createPlan(); const a = addNode(p, v(0,0)), b = addNode(p, v(1000,0));
  const w = addWall(p, a, b, 'tf140-larch', false); p.primaryOverride.set(a, w);
  deleteWall(p, w);
  expect(p.nodes.size).toBe(0); expect(p.primaryOverride.size).toBe(0);
});
test('flipToMatch: a wall drawn on from a CCW wall keeps the exterior on the same side', () => {
  // Wall 1 runs east with exterior south (flip=false). Continuing north from its end node:
  // the exterior must be east, which is right of travel → flip=false.
  const p = createPlan(); const a = addNode(p, v(0,0)), b = addNode(p, v(1000,0));
  const w = addWall(p, a, b, 'tf140-larch', false);
  expect(flipToMatch(p, b, w)).toBe(false);
  // Continuing from its START node (drawing westward out of a), exterior must stay south = left of travel → flip=true.
  expect(flipToMatch(p, a, w)).toBe(true);
});
```

- [ ] **Step 2: Run** `npx vitest run tests/model/edit.test.ts` — expect FAIL.
- [ ] **Step 3: Implement** `src/model/edit.ts`.
- [ ] **Step 4: Run** — expect PASS.
- [ ] **Step 5: Commit** `feat: plan editing operations`

---

### Task 5: Solver I — frames, pieces, free ends, near-straight and mitred corners

**Files:**
- Create: `src/solver/{types,frame,cuts,join,junction,pieces,solve}.ts`
- Create: `tests/helpers/plans.ts`, `tests/helpers/invariants.ts`
- Test: `tests/solver/corners.test.ts`

**Interfaces:**
- Consumes: geom2d (Task 1), model (Tasks 3–4).
- Produces:
  - `types.ts`:
    ```ts
    type Cut = HalfPlane[][];          // OR of convex regions; each region = AND of half-planes. [[]] = no constraint
    type ZoneCuts = Cut[];             // length 8, indexed by zone
    type FlagKind = 'sides-disagree'|'fold-back'|'degree-4'|'crossing'|'overlap'|'airtight-step'|'collapse-unresolved';
    interface Flag { kind: FlagKind; severity: 'error'|'info'; at: Vec2; nodeId?: NodeId; wallIds: WallId[]; message: string }
    interface WallSolution { wallId: WallId; zones: Vec2[][][] }   // zones[k] = convex pieces (CCW), possibly []
    interface NodeJunction { nodeId: NodeId; cuts: Map<WallId, ZoneCuts>; primary?: WallId; flags: Flag[] }
    interface Solution { walls: Map<WallId, WallSolution>; junctions: Map<NodeId, NodeJunction>; flags: Flag[] }
    interface SolveOptions { structureJoint?: 'butt'|'mitre' }   // default 'butt'; 'mitre' exists for invariant-3 tests
    ```
  - `frame.ts`: `interface WallFrame { wall: Wall; a: Vec2; b: Vec2; u: Vec2; nExt: Vec2; len: number; offsets: number[]; buildUp: BuildUp }` (`u` = unit a→b; `nExt` = `perpRight(u)` if `!flip`, else `perpLeft(u)`). `wallFrame(plan, wallId): WallFrame | null` (null if `len < 1`). `boundaryLine(f, k, mirrored = false): Line` (point `a + nExt·offsets[k]`, direction `u`; when mirrored, point `a − nExt·offsets[8−k]`). `outgoing(f, nodeId): Vec2` (`u` if `nodeId === wall.a`, else `−u`). `sidesAgree(wA, wB, nodeId): boolean`. Re-exports `extRightOfOutgoing`.
  - `cuts.ts` (all return `HalfPlane`):
    - `freeEndCut(node: Vec2, uOut: Vec2)` — line through node, direction `perpLeft(uOut)`, inward `uOut`.
    - `bisectorCut(node, uA: Vec2, uB: Vec2, uSelf: Vec2)` — direction `norm(uA + uB)`, or `perpLeft(uA)` if `|uA + uB| < 1e-6`; inward `uSelf`.
    - `mitreCut(pOut: Vec2, pIn: Vec2, uSelf: Vec2)` — `lineThrough(pOut, pIn)`, inward `uSelf`.
  - `join.ts`: `interface JoinEnd { frame: WallFrame; uOut: Vec2; mirrored: boolean }`. `joinPair(A: JoinEnd, B: JoinEnd, node: Vec2, opts: SolveOptions, primary: WallId | null): { a: ZoneCuts; b: ZoneCuts; flags: Flag[] }`. In this task: classify by the angle θ between `A.uOut` and `B.uOut`:
    - If `θ < 1°` → fold-back: both get `freeEndCut` for every zone, plus an error flag `fold-back`.
    - If `180° − θ` is within the near-straight threshold (`1°` when both walls use the same build-up id, else `15°`) → `bisectorCut` for every zone. If the build-ups differ and the airtight boundary offsets (boundaries 5 and 6) differ by more than 0.5 mm, raise an info flag `airtight-step`.
    - Otherwise, a corner: for k in 0..8, `P[k] = intersectLines(lineA(k), lineB(k))`. For each zone z with thickness > 0 in either wall, both get `mitreCut(P[z], P[z+1], uSelf)`. (Butt is added in Task 6.)
    - In both walls a zone with zero thickness gets `[[]]`; `wallPieces` skips zero-thickness zones anyway.
  - `junction.ts`: `solveJunction(plan, nodeId, frames: Map<WallId, WallFrame>, opts): NodeJunction`. In this task: degree 1 → `freeEndCut`; degree 2 → `joinPair` (mirroring is added in Task 6). Walls whose frame is `null` (collapsed) are ignored by the junction. Degree ≥ 3 is added in Task 7; until then it throws `'unsupported'`.
  - `pieces.ts`: `bandPolygon(f, z, mirrored=false): Vec2[]` — CCW quad between boundary lines z and z+1, extended `EXT = f.len + 100000` beyond both ends. `wallPieces(f, cutsAtA: ZoneCuts, cutsAtB: ZoneCuts): Vec2[][][]` — for each zone with thickness > 0, for each region of the a-cut × each region of the b-cut, clip the band by every half-plane, then keep results with area ≥ `AREA_EPS`.
  - `solve.ts`: `solveAll(plan, opts = {}): Solution` — frames for all walls → `solveJunction` at every node → `wallPieces` per wall → flags = junction flags (overlap, crossing and collapse come in later tasks).
  - `tests/helpers/plans.ts`: `makePlan(nodes: [number, number][], walls: [number, number, string, boolean?][]): Plan` (node ids = index+1, wall ids = index+1). `rect(w, h, buildUp)` (a CCW rectangle from (0,0)). `corner(angleDeg, buA, buB)`: node 1 = (−5000,0), node 2 = (0,0), node 3 = 5000·(cos φ, sin φ) with φ = 180° − angleDeg. Wall 1 = 1→2 (buA), wall 2 = 2→3 (buB), both `flip: false`. So 90 = a convex L (left turn, exterior outside), −90 = reflex, 135 = an obtuse convex corner, 170 = a 10° bend.
  - `tests/helpers/invariants.ts`: `allPieces(sol): { wallId, zone, poly }[]`; `assertConvex(sol)` (every piece `isConvex` and area ≥ AREA_EPS); `overlappingPairs(sol): [PieceRef, PieceRef][]` (area of `convexIntersection` > 1 mm²); `assertNoUnflaggedOverlap(sol)` (every overlapping pair must have both wall ids inside one flag's `wallIds`); `zoneArea(sol, wallIds, zone)`; `sharesEdge(p: Vec2[], q: Vec2[], minLen = 0.5): boolean` (some edge of p and some edge of q are collinear within 1e-6 and overlap by ≥ minLen); `errorFlags(sol)`.

- [ ] **Step 1: Write failing tests**

```ts
// Invariant 1 + 2 + 3 with an analytic answer: a closed rectangle loop with identical build-ups
// has, for each zone, total area = 2·(W + H + 4c)·t, where c = zone centre offset and t = zone thickness.
// Any gap or overlap at a corner changes this number.
test('closed rectangle: per-zone area matches the analytic value (no gaps, no overlaps)', () => {
  const sol = solveAll(rect(6000, 4000, 'tf140-larch'), { structureJoint: 'mitre' });
  const o = zoneOffsets(getBuildUp('tf140-larch'));
  for (let z = 0; z < 8; z++) {
    const t = o[z] - o[z+1]; if (t === 0) continue;
    const c = (o[z] + o[z+1]) / 2;
    expect(zoneArea(sol, [1,2,3,4], z)).toBeCloseTo(2 * (6000 + 4000 + 4 * c) * t, 0);
  }
  assertConvex(sol); expect(overlappingPairs(sol)).toEqual([]); expect(sol.flags).toEqual([]);
});
// Invariant 4 — the reason layers are matched by function. TF-140 and TF-200 put their airtight
// layers at different offsets (−140 and −200). A single plain mitre line would leave the two airtight
// pieces meeting along the same line but at different places, sharing no edge. The test fails in that case.
test.each([[90], [135], [-90], [45]])('membrane continuity at a %s° corner between TF-140 and TF-200', (ang) => {
  const sol = solveAll(corner(ang, 'tf140-larch', 'tf200-larch'), { structureJoint: 'mitre' });
  const [a] = sol.walls.get(1)!.zones[5], [b] = sol.walls.get(2)!.zones[5];
  expect(sharesEdge(a, b)).toBe(true);
  assertConvex(sol); expect(overlappingPairs(sol)).toEqual([]);
});
test('membrane continuity between larch and render (different outer zones)', () => {
  const sol = solveAll(corner(90, 'tf140-larch', 'tf140-render'), { structureJoint: 'mitre' });
  expect(sharesEdge(sol.walls.get(1)!.zones[5][0], sol.walls.get(2)!.zones[5][0])).toBe(true);
  expect(sol.walls.get(2)!.zones[1]).toEqual([]);          // render has no cavity
  expect(sol.walls.get(1)!.zones[1].length).toBe(1);       // larch cavity tapers out but still exists
});
test('straight joint between TF-140 and TF-200: clean step + airtight-step info flag', () => {
  const sol = solveAll(makePlan([[0,0],[5000,0],[10000,0]], [[1,2,'tf140-larch'],[2,3,'tf200-larch']]));
  expect(sol.flags.map(f => [f.kind, f.severity])).toEqual([['airtight-step', 'info']]);
  expect(overlappingPairs(sol)).toEqual([]);
});
test('a 10° bend between different build-ups is treated as straight (within 15°)', () => {
  const sol = solveAll(corner(170, 'tf140-larch', 'tf200-larch'));
  expect(sol.flags.some(f => f.kind === 'airtight-step')).toBe(true);
});
test('free ends are square; fold-back is flagged', () => {
  const sol = solveAll(makePlan([[0,0],[3000,0]], [[1,2,'tf140-larch']]));
  expect(zoneArea(sol, [1], 4)).toBeCloseTo(3000 * 140, 0);
  const fold = solveAll(makePlan([[0,0],[3000,0],[0,10]], [[1,2,'tf140-larch'],[2,3,'tf140-larch']]));
  expect(fold.flags.some(f => f.kind === 'fold-back' && f.severity === 'error')).toBe(true);
});
test('determinism: identical plans give identical output', () => {
  expect(JSON.stringify([...solveAll(rect(6000,4000,'tf140-larch')).walls]))
    .toBe(JSON.stringify([...solveAll(rect(6000,4000,'tf140-larch')).walls]));
});
```

- [ ] **Step 2: Run** `npx vitest run tests/solver/corners.test.ts` — expect FAIL.
- [ ] **Step 3: Implement** the solver files and test helpers listed above.
- [ ] **Step 4: Run** — expect PASS.
- [ ] **Step 5: Commit** `feat(solver): zone bands, free ends, near-straight and mitred corners`

---

### Task 6: Solver II — structure butt, primary selection, exterior-side consistency

**Files:**
- Modify: `src/solver/cuts.ts`, `src/solver/join.ts`, `src/solver/junction.ts`
- Test: `tests/solver/butt-sides.test.ts`

**Interfaces:**
- Produces:
  - `buttCuts(P: JoinEnd, S: JoinEnd, z: number): { primary: HalfPlane; secondary: HalfPlane }`. Primary: take the zone-z mid-line of P (offset = mean of its two boundaries). Intersect it with S's boundary lines z and z+1. Choose the one with the larger parameter along `−P.uOut` (towards the node), and cut with that line, inward `P.uOut`. Secondary: likewise with S's mid-line against P's boundary lines, choosing the **smaller** parameter along `−S.uOut`, inward `S.uOut`.
  - `joinPair` corner branch: zone 4 (structure) uses `buttCuts` when `opts.structureJoint !== 'mitre'` and `primary` is not null. All other zones keep mitre.
  - `choosePrimary(plan, nodeId, A: WallFrame, B: WallFrame): WallId` — `primaryOverride` if it names A or B; else the wall with the larger structure thickness; else the lower id. `NodeJunction.primary` is set for degree-2 corners.
  - In `solveJunction`, degree 2: if `!sidesAgree`, and exactly one of the walls is `isSymmetric`, give that wall `mirrored = true` and store its cuts for zone k under zone `7 − k`. If neither is symmetric → both get `freeEndCut` for all zones, and an error flag `sides-disagree` with message `"exterior sides disagree, flip one"`. If both are symmetric, mirror B.

- [ ] **Step 1: Write failing tests**

```ts
// Invariant 3: a butt only moves the split line inside the corner region a mitre would fill,
// so per-zone totals must be identical between the two joint types.
test.each([[90], [-90], [135], [60]])('butt fills the same region as mitre at %s°', (ang) => {
  const plan = corner(ang, 'tf140-larch', 'tf200-larch');
  const butt = solveAll(plan), mitre = solveAll(plan, { structureJoint: 'mitre' });
  for (let z = 0; z < 8; z++) expect(zoneArea(butt, [1,2], z)).toBeCloseTo(zoneArea(mitre, [1,2], z), 0);
  expect(overlappingPairs(butt)).toEqual([]); assertConvex(butt);
});
test('the thicker structure runs through by default; override swaps it', () => {
  const plan = corner(90, 'tf140-larch', 'tf200-larch');
  expect(solveAll(plan).junctions.get(2)!.primary).toBe(2);   // tf200 wall
  plan.primaryOverride.set(2, 1);
  expect(solveAll(plan).junctions.get(2)!.primary).toBe(1);
});
test('the primary structure piece is longer along its wall than with a mitre', () => {
  const plan = corner(90, 'tf140-larch', 'tf200-larch');
  const lenAlong = (s: Solution) => Math.abs(area(s.walls.get(2)!.zones[4][0])) / 200;
  expect(lenAlong(solveAll(plan))).toBeGreaterThan(lenAlong(solveAll(plan, { structureJoint: 'mitre' })));
});
test('flipped external wall at a corner: flagged, no unflagged overlap', () => {
  const plan = corner(90, 'tf140-larch', 'tf140-larch'); plan.walls.get(2)!.flip = true;
  const sol = solveAll(plan);
  expect(sol.flags.some(f => f.kind === 'sides-disagree')).toBe(true);
  assertNoUnflaggedOverlap(sol);
});
test('partitions drawn in opposite directions are mirrored silently', () => {
  const plan = makePlan([[0,0],[3000,0],[3000,3000]], [[1,2,'partition-89'],[3,2,'partition-89']]);
  const sol = solveAll(plan);
  // Wall 2 is drawn 3→2, so its sides disagree with wall 1's at node 2 unless the solver mirrors it.
  expect(sol.flags).toEqual([]); expect(overlappingPairs(sol)).toEqual([]);
  expect(sharesEdge(sol.walls.get(1)!.zones[4][0], sol.walls.get(2)!.zones[4][0])).toBe(true);
});
```

- [ ] **Step 2: Run** — expect FAIL.
- [ ] **Step 3: Implement** the changes above.
- [ ] **Step 4: Run** `npx vitest run tests/solver` — expect PASS. All Task 5 tests still pass.
- [ ] **Step 5: Commit** `feat(solver): structure butt joints, primary selection, side consistency`

---

### Task 7: Solver III — T, Y and higher-degree junctions

**Files:**
- Modify: `src/solver/junction.ts`
- Test: `tests/solver/tjunction.test.ts`

**Interfaces:**
- Produces: `solveJunction` handles degree ≥ 3:
  - `chooseThroughPair(frames: WallFrame[], nodeId): [WallFrame, WallFrame]`. Rule 1: if exactly two are `isExternal`, use those. Otherwise use the pair whose outgoing directions are closest to opposite. Pairs within 0.5° of the best are tie-broken by the lowest sum of wall ids.
  - The through pair gets `joinPair` cuts (including mirroring and primary, as in Task 6).
  - Each stem gets, for every zone, the cut `stemCut(T1, T2, stem, node): Cut`:
    ```
    for i in {1,2}: face_i = Ti boundary 0 if stem lies on Ti's exterior side else boundary 8
                    (stem side of Ti: sign of cross(Ti.uOut, stem.uOut) vs extRightOfOutgoing)
                    H_i = halfPlaneFacing(face_i, normal of Ti pointing to the stem side)
    back = freeEndCut(node, stem.uOut)     // stops the band leaking out through the far side
    stemSideAngle = angle from T1.uOut to T2.uOut measured through the stem's side
    if stemSideAngle <= 180° + 1e-9:  Cut = [[H1, H2, back]]                       // concave: intersection
    else:                             Cut = [[H1, back], [H2, complement(H1), back]] // convex: disjoint union
    ```
  - Degree ≥ 4: the same through pair (rule 2 only, since an envelope with 4 external walls at one node is out of scope) and every other wall is a stem, plus an error flag `degree-4` naming all incident walls.

- [ ] **Step 1: Write failing tests**

```ts
// South external wall in two halves (CCW, exterior south) with a partition going north at x=5000.
const tPlan = () => makePlan([[0,0],[5000,0],[10000,0],[5000,3000]],
  [[1,2,'tf140-larch'],[2,3,'tf140-larch'],[2,4,'partition-89']]);
test('T: the external wall runs through; its airtight layer is continuous across the node', () => {
  const sol = solveAll(tPlan());
  expect(sharesEdge(sol.walls.get(1)!.zones[5][0], sol.walls.get(2)!.zones[5][0])).toBe(true);
  expect(overlappingPairs(sol)).toEqual([]); expect(sol.flags).toEqual([]);
});
test('T: every stem layer stops at the through wall\'s interior face (y = 179.5)', () => {
  const sol = solveAll(tPlan());
  for (const zone of sol.walls.get(3)!.zones) for (const poly of zone)
    for (const p of poly) expect(p.y).toBeGreaterThanOrEqual(179.5 - 1e-6);
});
test('L-house re-entrant corner: external walls stay the through pair even when a partition is collinear', () => {
  // node (5000,5000): external wall 1 runs north into it, wall 2 leaves east (a right turn, so a reflex
  // corner, exterior to the south-east); a partition continues wall 1's line north into the interior.
  const plan = makePlan([[5000,0],[5000,5000],[9000,5000],[5000,9000]],
    [[1,2,'tf140-larch'],[2,3,'tf140-larch'],[2,4,'partition-89']]);
  const sol = solveAll(plan);
  expect(sharesEdge(sol.walls.get(1)!.zones[5][0], sol.walls.get(2)!.zones[5][0])).toBe(true);
  expect(overlappingPairs(sol)).toEqual([]);
});
test('Y with the stem on the convex side: pieces stay convex and disjoint', () => {
  const plan = makePlan([[0,0],[-5000,500],[5000,500],[0,-4000]],
    [[2,1,'partition-89'],[1,3,'partition-89'],[1,4,'partition-89']]);
  const sol = solveAll(plan);
  assertConvex(sol); expect(overlappingPairs(sol)).toEqual([]);
  expect(sol.walls.get(3)!.zones[4].length).toBeGreaterThan(0);
});
test('degree 4 is flagged and never produces an unflagged overlap', () => {
  const plan = makePlan([[0,0],[3000,0],[-3000,0],[0,3000],[0,-3000]],
    [[1,2,'partition-89'],[1,3,'partition-89'],[1,4,'partition-89'],[1,5,'partition-89']]);
  const sol = solveAll(plan);
  expect(sol.flags.some(f => f.kind === 'degree-4')).toBe(true);
  assertNoUnflaggedOverlap(sol);
});
```

- [ ] **Step 2: Run** — expect FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `npx vitest run tests/solver` — expect PASS.
- [ ] **Step 5: Commit** `feat(solver): T, Y and degree-4 junctions`

---

### Task 8: Solver IV — collapse along degree-2 chains (vanishing short walls)

**Files:**
- Create: `src/solver/chains.ts`
- Modify: `src/solver/solve.ts`
- Test: `tests/solver/collapse.test.ts`

**Interfaces:**
- Produces:
  - `interface Chain { walls: WallId[]; closed: boolean }`. Walls are ordered; consecutive walls share a degree-2 node. A chain ends at nodes of degree ≠ 2. A closed loop with every node of degree 2 is one chain with `closed: true`, starting at its lowest wall id.
  - `findChains(plan): Chain[]` (deterministic order).
  - `resolveChain(plan, chain, frames, junctions, opts): { pieces: Map<WallId, Vec2[][][]>; flags: Flag[] }`. The algorithm (not determined by the tests, so spelled out):
    ```
    for each zone z:
      alive = chain.walls (minus walls whose frame is null — collapsed by length < 1 mm)
      loop at most alive.length times:
        for each consecutive pair (W_i, W_j) in alive (wrapping if closed):
          if adjacent in the chain → use the real junction's zone-z cuts
          else → virtual joinPair(W_i end, W_j end) for zone z only, with
                 node = intersectLines(location lines) ?? midpoint of the gap,
                 primary = choosePrimary over the two walls
        compute zone-z pieces of alive walls (wallPieces restricted to zone z;
        chain ends keep their real junction cuts)
        candidates = alive walls whose zone-z thickness > 0 and whose piece is empty,
                     or whose prev and next alive neighbours' zone-z pieces overlap (> 1 mm²)
        if none: break
        remove from alive the candidate with the smallest length (ties → lowest id)
      walls not in alive get zones[z] = []
      if the loop hit its limit with candidates still present → error flag 'collapse-unresolved'
    ```
  - `solveAll` now: frames → junctions → for walls in a chain use `resolveChain` pieces; other walls (degree ≠ 2 at both ends with no chain) use `wallPieces` directly. A wall with a `null` frame gets all-empty zones and no error flag.

- [ ] **Step 1: Write failing tests**

```ts
// bayPlan(front) from tests/helpers/plans.ts (Step 2): bay as in the sample house, front = wall 3.
test('the reviewer\'s case: 45° bay with a 100 mm front has no overlaps', () => {
  const sol = solveAll(bayPlan(100));
  expect(overlappingPairs(sol)).toEqual([]); expect(errorFlags(sol)).toEqual([]);
});
// Invariant 6: shortening the front to zero never produces invalid geometry, and layers
// drop out one by one: once a zone of the front wall vanishes it never comes back.
test('bay front shrinking to zero: always valid, zones vanish monotonically', () => {
  let alive = 8;
  for (let front = 1800; front >= 0; front -= 10) {
    const sol = solveAll(bayPlan(front));
    assertConvex(sol); expect(overlappingPairs(sol)).toEqual([]); expect(errorFlags(sol)).toEqual([]);
    const n = sol.walls.get(3)!.zones.filter(z => z.length > 0).length;
    expect(n).toBeLessThanOrEqual(alive); alive = n;
  }
  expect(alive).toBe(0);
});
test('two structure-primary neighbours of a short zig-zag wall never both run across', () => {
  const plan = makePlan([[0,0],[3000,0],[3000,-150],[6000,-150],[6000,4000],[0,4000]],
    [[1,2,'tf200-larch'],[2,3,'tf140-larch'],[3,4,'tf200-larch'],[4,5,'tf140-larch'],[5,6,'tf140-larch'],[6,1,'tf140-larch']]);
  expect(overlappingPairs(solveAll(plan))).toEqual([]);
});
test('zero-length wall mid-drag: no NaN, no throw, wall fully collapsed', () => {
  const plan = bayPlan(0.5);
  const sol = solveAll(plan);
  expect(sol.walls.get(3)!.zones.every(z => z.length === 0)).toBe(true);
  expect(JSON.stringify([...sol.walls])).not.toContain('null');
  expect(overlappingPairs(sol)).toEqual([]);
});
test('findChains: the sample house splits into chains at its T nodes', () => {
  const chains = findChains(sampleHouse());
  expect(chains.flatMap(c => c.walls).sort((a,b)=>a-b)).toEqual([...sampleHouse().walls.keys()].sort((a,b)=>a-b));
  expect(chains.every(c => !c.closed)).toBe(true);
});
```

- [ ] **Step 2: Add `bayPlan(front)` to `tests/helpers/plans.ts`:**

```ts
export const bayPlan = (front: number) => {
  const x0 = 3500, d = 600, x1 = x0 + d, x2 = x1 + front, x3 = x2 + d, xe = x3 + 3500;
  return makePlan([[0,0],[x0,0],[x1,-d],[x2,-d],[x3,0],[xe,0],[xe,7000],[0,7000]], [
    [1,2,'tf140-larch'],[2,3,'tf140-larch'],[3,4,'tf140-larch'],[4,5,'tf140-larch'],
    [5,6,'tf140-larch'],[6,7,'tf200-larch'],[7,8,'tf140-render'],[8,1,'tf140-larch']]);
};  // bayPlan(1800) has the same bay as the sample house; wall 3 is the front
```
- [ ] **Step 3: Run** — expect FAIL.
- [ ] **Step 4: Implement** `chains.ts` and wire it into `solveAll`.
- [ ] **Step 5: Run** `npx vitest run tests/solver` — expect PASS.
- [ ] **Step 6: Commit** `feat(solver): collapse short walls along chains`

---

### Task 9: Solver V — global overlap and crossing flags; sample house and fuzz

**Files:**
- Create: `src/solver/flags.ts`, `tests/helpers/rng.ts`
- Modify: `src/solver/solve.ts`
- Test: `tests/solver/sample-fuzz.test.ts`

**Interfaces:**
- Produces:
  - `detectCrossings(plan, frames): Flag[]` — location segments that `segmentsIntersect` without sharing a node → error flag `crossing`, `at` = the intersection point.
  - `detectOverlaps(sol): Flag[]` — every piece pair from **any** two pieces (including different zones of the same wall), first an AABB test, then `convexIntersection` area > 1 mm² → error flag `overlap` naming both walls, `at` = the centroid of the intersection. Pairs whose walls are all already named together in an existing error flag are not re-flagged.
  - `solveAll` appends crossings, then overlaps, to `flags`.
  - `tests/helpers/rng.ts`: `mulberry32(seed): () => number`.

- [ ] **Step 1: Write failing tests**

```ts
test('sample house solves with no flags at all (invariant 2 on the supported case)', () => {
  const sol = solveAll(sampleHouse());
  expect(sol.flags).toEqual([]); assertConvex(sol);
});
test('crossing walls are flagged', () => {
  const plan = sampleHouse();
  const a = addNode(plan, v(2000, -1000)), b = addNode(plan, v(2000, 2000));
  addWall(plan, a, b, 'partition-89', false);
  expect(solveAll(plan).flags.some(f => f.kind === 'crossing')).toBe(true);
});
test('a partition dragged into a parallel wall is flagged as overlap, not drawn silently', () => {
  const plan = sampleHouse();
  const n = [...plan.nodes.values()].find(n => n.x === 7500 && n.y === 3500)!;
  moveNode(plan, n.id, v(9950, 3500));
  assertNoUnflaggedOverlap(solveAll(plan));
});
test('fuzz: 300 random small moves keep invariants 1, 2 and 7', () => {
  const rnd = mulberry32(42), plan = sampleHouse(), ids = [...plan.nodes.keys()];
  for (let i = 0; i < 300; i++) {
    const id = ids[Math.floor(rnd() * ids.length)], p = nodePos(plan, id);
    moveNode(plan, id, v(p.x + (rnd() - 0.5) * 400, p.y + (rnd() - 0.5) * 400));
    const sol = solveAll(plan);
    assertConvex(sol); assertNoUnflaggedOverlap(sol);
    expect(JSON.stringify([...solveAll(plan).walls])).toBe(JSON.stringify([...sol.walls]));
  }
});
```

- [ ] **Step 2: Run** — expect FAIL.
- [ ] **Step 3: Implement.** If the sample-house test shows flags, fix the solver (not the test). A flag on the sample house is a solver bug per spec §6.8.
- [ ] **Step 4: Run** `npx vitest run` — expect PASS.
- [ ] **Step 5: Commit** `feat(solver): global overlap and crossing flags; sample and fuzz tests`

---

### Task 10: Incremental rebuild

**Files:**
- Create: `src/solver/incremental.ts`
- Modify: `src/solver/solve.ts` (export `solveWalls`)
- Test: `tests/solver/incremental.test.ts`

**Interfaces:**
- Produces:
  - `dirtyWalls(plan, movedNodes: NodeId[]): Set<WallId>`:
    ```
    C  = walls incident to movedNodes                  (their direction or length changed)
    N  = endpoints of C
    D0 = walls incident to N
    D  = D0 ∪ every wall in any chain (findChains) containing a wall of D0
    ```
  - `solveWalls(plan, walls: Set<WallId>, prev: Solution, opts): Solution` — recompute junctions at every endpoint of `walls`, then chains and pieces for `walls`. Copy every other wall's solution and junction from `prev`, then rerun the crossing and overlap detection globally (cheap at this scale).
  - `solveIncremental(plan, prev, movedNodes, opts = {}): { solution: Solution; changed: Set<WallId> }` — `changed` = the dirty set.

- [ ] **Step 1: Write failing tests**

```ts
const canon = (s: Solution) => JSON.stringify([[...s.walls].sort((a,b)=>a[0]-b[0]), s.flags]);
// The real guarantee that the dirty set is big enough (spec §6.9).
test('fuzz: incremental after every move equals a full rebuild', () => {
  const rnd = mulberry32(7), plan = sampleHouse(), ids = [...plan.nodes.keys()];
  let sol = solveAll(plan);
  for (let i = 0; i < 300; i++) {
    const id = ids[Math.floor(rnd() * ids.length)], p = nodePos(plan, id);
    moveNode(plan, id, v(p.x + (rnd() - 0.5) * 400, p.y + (rnd() - 0.5) * 400));
    sol = solveIncremental(plan, sol, [id]).solution;
    expect(canon(sol)).toBe(canon(solveAll(plan)));
  }
});
test('incremental after delete equals full', () => {
  const plan = sampleHouse();
  const partition = [...plan.walls.values()].find(w => w.buildUp === 'partition-89')!;
  deleteWall(plan, partition.id);
  let sol = solveAll(plan);
  const n = [...plan.nodes.keys()][0];
  moveNode(plan, n, v(nodePos(plan, n).x - 200, nodePos(plan, n).y));
  sol = solveIncremental(plan, sol, [n]).solution;
  expect(canon(sol)).toBe(canon(solveAll(plan)));
});
test('moving one corner does not touch walls on the far side of the house', () => {
  const plan = sampleHouse();
  const corner = [...plan.nodes.values()].find(n => n.x === 10000 && n.y === 0)!;
  const { changed } = solveIncremental(plan, solveAll(plan), [corner.id]);
  expect(changed.size).toBeLessThan(plan.walls.size);
});
```

- [ ] **Step 2: Run** — expect FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `npx vitest run` — expect PASS.
- [ ] **Step 5: Commit** `feat(solver): incremental rebuild with dirty sets`

**Checkpoint:** the geometry core is complete. Summarize for the user: tests passing, the dirty-set size on the sample house, and any flags seen in the fuzz runs.

---

### Task 11: 3D scene, layer meshes, peel, explode, legend visibility

**Files:**
- Create: `src/render3d/{convert,scene,layers}.ts`
- Test: `tests/render3d/convert.test.ts`

**Interfaces:**
- Consumes: `Solution`, `WallFrame`/`wallFrame`, `prism`, `toTriangles`, `MATERIALS`, `zoneThicknesses`.
- Produces:
  - `convert.ts`: `toThree(p: Vec3): [number, number, number]` = `[x/1000, z/1000, −y/1000]`. `zoneVisible(zone, extPeel, intPeel): boolean` = `zone >= extPeel && zone <= 7 − intPeel`. `explodeOffset(f: WallFrame, zone, explode): Vec2` = `scale(f.nExt, explode · (4 − zone))`. `planCentre(plan): Vec2` (the bounding-box centre of the nodes). `sectionPlane(s: SectionParams, centre: Vec2): Plane`, with `interface SectionParams { offset: number; azimuthDeg: number; tiltDeg: number }`: `n = (cos az·cos t, sin az·cos t, sin t)` and `d = dot(n, (centre.x, centre.y, 0)) + offset`. Kept side `dot ≤ d`.
  - `interface ViewState { extPeel: number; intPeel: number; explode: number; hiddenMaterials: Set<MaterialId>; section: SectionParams | null }`.
  - `scene.ts`: `createScene(container: HTMLElement): { renderer; scene; camera; controls; root: THREE.Group; resize(): void; render(): void }` (PerspectiveCamera, OrbitControls, a hemisphere and a directional light, a neutral background, a ground grid).
  - `layers.ts`: `class LayerMeshes { constructor(root: THREE.Group); update(plan: Plan, sol: Solution, changed: Set<WallId> | 'all', view: ViewState): void; applyView(plan: Plan, view: ViewState): void; dispose(): void }`. One `THREE.Mesh` per `(wallId, zone)` key, created on first sight and reused afterwards. Geometry is updated by writing into the existing `BufferAttribute`s when the size fits, or by assigning new attributes on the same `BufferGeometry` when it grows. Meshes for deleted walls are disposed only on topology change (`changed === 'all'`). A key with no pieces → `visible = false`. `applyView` sets visibility (peel, hidden materials) and position (explode, via `mesh.position` from `explodeOffset` through `toThree`) without touching geometry. Section clipping is added in Task 12.

- [ ] **Step 1: Write failing tests**

```ts
test('peel: exterior peel 2 hides cladding and cavity, keeps the membrane', () => {
  expect([0,1,2].map(z => zoneVisible(z, 2, 0))).toEqual([false, false, true]);
  expect(zoneVisible(7, 0, 1)).toBe(false);
});
test('explode: structure stays, outer layers move out, inner layers move in', () => {
  const f = wallFrame(rect(6000,4000,'tf140-larch'), 1)!;   // wall 1 runs east; exterior is south
  expect(len(explodeOffset(f, 4, 100))).toBeCloseTo(0);
  expect(explodeOffset(f, 0, 100).y).toBeCloseTo(-400);
  expect(explodeOffset(f, 7, 100).y).toBeCloseTo(300);
});
test('plan-cut preset keeps everything below 1200 mm', () => {
  const p = sectionPlane({ offset: 1200, azimuthDeg: 0, tiltDeg: 90 }, v(5000, 3500));
  expect(p.n.z).toBeCloseTo(1); expect(p.d).toBeCloseTo(1200);
});
test('toThree maps plan Z-up to Three Y-up, in metres', () => {
  expect(toThree({ x: 1000, y: 2000, z: 3000 })).toEqual([1, 3, -2]);
});
```

- [ ] **Step 2: Run** — expect FAIL.
- [ ] **Step 3: Implement** `convert.ts`, `scene.ts`, `layers.ts`.
- [ ] **Step 4: Run** `npx vitest run tests/render3d` — expect PASS; `npx tsc --noEmit` clean.
- [ ] **Step 5: Temporary visual check.** Make `src/main.ts` render `sampleHouse()` through `LayerMeshes`, then run `npm run dev` and look in the browser: every layer is visible, the corners are closed, and the bay is present.
- [ ] **Step 6: Commit** `feat(render3d): scene and per-layer meshes with peel and explode`

---

### Task 12: Section plane with hatched caps

**Files:**
- Create: `src/render3d/hatch.ts`
- Modify: `src/render3d/layers.ts`
- Test: `tests/render3d/section.test.ts`

**Interfaces:**
- Produces:
  - `hatch.ts`: `createHatchMaterial(color: number, hatch: HatchKind): THREE.ShaderMaterial` with uniforms `uColor`, `uE1`, `uE2` (plane basis, in Three coordinates), `uScale` (pattern period; ≈ 0.02 m) and `uKind` (int). The fragment shader computes `uv = (dot(worldPos, uE1), dot(worldPos, uE2)) / uScale` and draws the pattern for `uKind`, so hatching is continuous across solids that share a material. `setHatchPlane(mat, plane: Plane)` sets `uE1`/`uE2` from `planeBasis(plane.n)` converted with `toThree`. The pattern look is the builder's call.
  - `LayerMeshes` gains, per key, a second cap mesh with one shared hatch material per `MaterialId`. When `view.section` is non-null, the body geometry = `toTriangles` of the `clipByPlane(...).kept` faces for each piece's prism, and the cap geometry = the fan of each `cap`. When the section is null, the body is the unclipped prism and the cap mesh is hidden. The section is recomputed on `update` for changed walls, and for all walls by a new method `LayerMeshes.setSection(plan: Plan, sol: Solution, view: ViewState): void`, which the app calls when the section parameters change.
  - Pure helper `sectionPieces(solids: ConvexSolid[], plane: Plane | null): { bodyFaces: Vec3[][]; caps: Vec3[][] }` in `layers.ts` (exported for the test).
  - A faint translucent plane quad is drawn in 3D at the section position.

- [ ] **Step 1: Write failing tests**

```ts
test('a vertical section across a wall gives one cap per non-empty layer', () => {
  const plan = rect(6000, 4000, 'tf140-larch'), sol = solveAll(plan);
  const plane = sectionPlane({ offset: 0, azimuthDeg: 0, tiltDeg: 0 }, planCentre(plan)); // cuts walls 1 and 3 across
  const pieces = sol.walls.get(1)!.zones.flat().map(poly => prism(poly, 0, 2700));
  const { caps } = sectionPieces(pieces, plane);
  expect(caps.length).toBe(8);
});
test('the section cap area of a structure layer = thickness × wall height', () => {
  const plan = rect(6000, 4000, 'tf140-larch'), sol = solveAll(plan);
  const plane = sectionPlane({ offset: 0, azimuthDeg: 0, tiltDeg: 0 }, planCentre(plan));
  const { caps } = sectionPieces(sol.walls.get(1)!.zones[4].map(p => prism(p, 0, 2700)), plane);
  expect(polyArea3(caps[0])).toBeCloseTo(140 * 2700, 0);
});
test('no section → no caps, faces untouched', () => {
  const s = prism([v(0,0),v(10,0),v(10,10),v(0,10)], 0, 10);
  expect(sectionPieces([s], null)).toEqual({ bodyFaces: s.faces, caps: [] });
});
```

- [ ] **Step 2: Run** — expect FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `npx vitest run tests/render3d` — expect PASS.
- [ ] **Step 5: Visual check** in `npm run dev`: turn the section on with a temporary hard-coded `SectionParams`. Every material has a distinct hatch, and the hatching runs continuously across neighbouring walls of the same material.
- [ ] **Step 6: Commit** `feat(render3d): section plane with hatched caps`

---

### Task 13: Plan view — view transform, hit-testing, snapping, drawing

**Files:**
- Create: `src/plan/{view,hit,snap,draw}.ts`
- Test: `tests/plan/plan.test.ts`

**Interfaces:**
- Produces:
  - `class PlanView { scale: number /* px per mm */; panX: number; panY: number; toScreen(p: Vec2): Vec2; toWorld(s: Vec2): Vec2; zoomAt(screen: Vec2, factor: number): void; fit(plan: Plan, w: number, h: number): void }`. Screen Y points down, world Y points up.
  - `hitTest(plan, p: Vec2, tolMm: number): { kind: 'node'; id: NodeId } | { kind: 'wall'; id: WallId; t: number } | null` — nodes take priority over walls; a wall hit uses the distance to its location segment.
  - `interface SnapOpts { grid: number | null; tolMm: number; from?: Vec2; excludeNodes?: Set<NodeId>; excludeWalls?: Set<WallId> }`. `type SnapResult = { p: Vec2; kind: 'node'|'wall'|'angle'|'grid'|'none'; nodeId?: NodeId; wallId?: WallId }`. `snapPoint(plan, p, opts): SnapResult`. Priority: node > wall span (projection) > angle (15° steps from `from`, keeping the length, then rounded to the grid along the ray) > grid > none.
  - `drawPlan(ctx: CanvasRenderingContext2D, plan, sol: Solution, view: PlanView, ui: { selection: { kind: 'wall'|'node'; id: number } | null; hover: SnapResult | null; drawFrom: Vec2 | null; cursor: Vec2 | null; sectionLine: [Vec2, Vec2] | null }): void` — fills each piece with its material colour, draws thin location lines, nodes, selection highlight, red circles for error flags and amber for info flags, the draw preview, and the section line.

- [ ] **Step 1: Write failing tests**

```ts
test('PlanView round-trips and flips Y', () => {
  const view = new PlanView(); view.scale = 0.1; view.panX = 50; view.panY = 400;
  const s = view.toScreen(v(1000, 2000)); expect(s.y).toBeLessThan(400);
  expect(view.toWorld(s).x).toBeCloseTo(1000); expect(view.toWorld(s).y).toBeCloseTo(2000);
});
test('hitTest prefers nodes over walls', () => {
  const plan = sampleHouse();
  expect(hitTest(plan, v(10, 5), 100)?.kind).toBe('node');
  expect(hitTest(plan, v(2000, 20), 100)?.kind).toBe('wall');
  expect(hitTest(plan, v(2000, 2000), 100)).toBeNull();
});
test('snap priority: node beats wall beats grid', () => {
  const plan = sampleHouse();
  expect(snapPoint(plan, v(30, -20), { grid: 50, tolMm: 100 }).kind).toBe('node');
  expect(snapPoint(plan, v(2010, 40), { grid: 50, tolMm: 100 })).toMatchObject({ kind: 'wall', p: v(2010, 0) });
  expect(snapPoint(plan, v(2012, 2038), { grid: 50, tolMm: 10 })).toMatchObject({ kind: 'grid', p: v(2000, 2050) });
});
test('angle snap holds 15° steps from the draw origin', () => {
  const r = snapPoint(createPlan(), v(1000, 30), { grid: null, tolMm: 10, from: v(0, 0) });
  expect(r.kind).toBe('angle'); expect(r.p.y).toBeCloseTo(0);
});
```

- [ ] **Step 2: Run** — expect FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `npx vitest run tests/plan` — expect PASS.
- [ ] **Step 5: Commit** `feat(plan): view transform, hit-testing, snapping, drawing`

---

### Task 14: Plan controller — select, drag, draw, delete

**Files:**
- Create: `src/plan/controller.ts`
- Test: `tests/plan/controller.test.ts`

**Interfaces:**
- Consumes: `hitTest`, `snapPoint`, edit ops (Task 4), `flipToMatch`.
- Produces:
  - `type ChangeEvent = { kind: 'drag'; movedNodes: NodeId[] } | { kind: 'topology' } | { kind: 'selection' }`.
  - `class PlanController { tool: 'select' | 'draw'; selection: { kind: 'wall'|'node'; id: number } | null; hover: SnapResult | null; drawFrom: NodeId | null; gridOn: boolean; currentBuildUp: string; constructor(plan: Plan, onChange: (e: ChangeEvent) => void); setPlan(plan: Plan): void; pointerDown(p: Vec2, tolMm: number): void; pointerMove(p: Vec2, tolMm: number): void; pointerUp(p: Vec2, tolMm: number): void; keyDown(key: string): void }` — world coordinates only, with no DOM, so it is testable.
  - Behaviour:
    - **Select tool.** Pressing on a node starts a node drag, and pressing on a wall starts a wall translate. While dragging, a node snaps (excluding itself) and the controller emits `drag`. On release over another node it calls `mergeNodes` and emits `topology`. On release over a wall span it splits that wall, merges, and emits `topology`.
    - **Draw tool.** The first click creates or uses a snapped node (splitting a wall if needed). Each following click adds a wall with `flipToMatch` from the previous wall (or the wall it started on) and `currentBuildUp`, then continues from the new node. `Escape` ends the chain.
    - **Keys.** `Delete`/`Backspace` with a wall selected → `deleteWall`, then emits `topology`.

- [ ] **Step 1: Write failing tests**

```ts
test('dragging a node emits drag events, then merges on drop onto another node', () => {
  const plan = makePlan([[0,0],[1000,0],[1000,1000]], [[1,2,'tf140-larch'],[2,3,'tf140-larch']]);
  const events: ChangeEvent[] = []; const c = new PlanController(plan, e => events.push(e));
  c.pointerDown(v(1000, 1000), 50); c.pointerMove(v(500, 500), 50); c.pointerUp(v(0, 5), 50);
  expect(events[0]).toEqual({ kind: 'drag', movedNodes: [3] });
  expect(events.at(-1)).toEqual({ kind: 'topology' });
  expect(plan.nodes.has(3)).toBe(false);
});
test('drawing a chain keeps exterior sides consistent', () => {
  const plan = createPlan(); const c = new PlanController(plan, () => {});
  c.tool = 'draw'; c.currentBuildUp = 'tf140-larch';
  c.pointerDown(v(0,0), 50); c.pointerUp(v(0,0), 50);
  c.pointerDown(v(3000,0), 50); c.pointerUp(v(3000,0), 50);
  c.pointerDown(v(3000,3000), 50); c.pointerUp(v(3000,3000), 50);
  c.keyDown('Escape');
  const [w1, w2] = [...plan.walls.values()];
  expect(sidesAgree(w1, w2, w1.b)).toBe(true);
});
test('drawing onto a wall span splits it (so walls only meet at nodes)', () => {
  const plan = makePlan([[0,0],[4000,0]], [[1,2,'tf140-larch']]);
  const c = new PlanController(plan, () => {}); c.tool = 'draw'; c.currentBuildUp = 'partition-89';
  c.pointerDown(v(2000, 10), 50); c.pointerUp(v(2000, 10), 50);
  c.pointerDown(v(2000, 3000), 50); c.pointerUp(v(2000, 3000), 50);
  expect(plan.walls.size).toBe(3);
});
test('Delete removes the selected wall', () => {
  const plan = makePlan([[0,0],[4000,0]], [[1,2,'tf140-larch']]);
  const c = new PlanController(plan, () => {});
  c.pointerDown(v(2000, 0), 50); c.pointerUp(v(2000, 0), 50); c.keyDown('Delete');
  expect(plan.walls.size).toBe(0);
});
```

- [ ] **Step 2: Run** — expect FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `npx vitest run tests/plan` — expect PASS.
- [ ] **Step 5: Commit** `feat(plan): interaction controller`

---

### Task 15: App shell — layout, toolbar, panels, persistence, frame loop

**Files:**
- Create: `src/ui/app.ts`, `src/ui/toolbar.ts`, `src/style.css`
- Modify: `src/main.ts`, `index.html`

**Interfaces:**
- Consumes: everything above.
- Produces: `class App { constructor(root: HTMLElement) }`. Responsibilities:
  - **Layout** per spec §6.11: toolbar on top, plan canvas on the left, 3D on the right, bottom panel. The canvases resize with the window (DPR-aware plan canvas).
  - **State:** `plan` (from `loadPlan()`), `solution`, `view: ViewState`, `controller`.
  - **Drag:** the controller's `drag` event only records `pendingMoved`. A single `requestAnimationFrame` loop processes the latest state once per frame: `solveIncremental` → `layers.update(plan, sol, changed, view)` → redraw plan → render 3D. `topology` → `solveAll` → `layers.update(..., 'all', ...)`. Save with `savePlan` on pointerup and topology changes, not on every move.
  - **Toolbar:** Select/Draw; Grid checkbox; Peel ext (0–8) and Peel int (0–8) sliders; Explode (0–300 mm); Section checkbox with offset (−8000…8000 mm), azimuth (0–360°) and tilt (0–90°) sliders; presets "Vertical through selected wall" (azimuth = the wall direction, tilt 0, offset through the wall midpoint) and "Plan cut at 1200" (azimuth 0, tilt 90, offset 1200); "Reset sample" (replaces the plan with `sampleHouse()` and saves).
  - **Bottom panel:**
    - Selected wall: build-up `<select>`, Flip button, length in metres.
    - Selected degree-2 corner node: "Swap which wall runs through" (calls `swapPrimary` with `junction.primary`).
    - Legend of materials with visibility checkboxes (`hiddenMaterials`).
    - Flags list (message + severity; clicking one centres the plan on `at`).
  - **Plan input:** wheel zoom at the cursor; middle-drag pans; pointer events → `controller` in world coordinates with `tolMm = 8 / view.scale`.
  - On first load: `view.fit(plan, …)` and frame the 3D camera on the house.

- [ ] **Step 1: Implement** `app.ts`, `toolbar.ts` and `style.css`; `main.ts` = `new App(document.getElementById('app')!)`.
- [ ] **Step 2: Run** `npx tsc --noEmit && npx vitest run` — expect a clean compile and all tests passing.
- [ ] **Step 3: Run** `npm run dev` and check in the browser (use the run skill or Claude in Chrome):
  1. The sample house loads with no flags in the list.
  2. Dragging a bay corner updates plan and 3D live, with no visible gaps or flicker.
  3. Dragging the bay front back until it vanishes: layers drop out, and no flags appear.
  4. Changing a wall's build-up at a corner: the airtight layer stays continuous in a plan cut at 1200.
  5. Peel, explode, section and legend toggles each work.
  6. Reload keeps the edit; "Reset sample" restores the sample.
  Record a GIF of steps 2–3 if using Claude in Chrome.
- [ ] **Step 4: Commit** `feat(ui): app shell, toolbar, panels, persistence`

---

### Task 16: Verification pass

**Files:** none new, unless fixes are needed.

- [ ] **Step 1:** `npx vitest run` — all pass. Record the count, and the count of any skipped tests (should be 0).
- [ ] **Step 2:** `npm run build` — succeeds.
- [ ] **Step 3: Performance.** In the browser, drag a sample-house corner continuously for about 5 s with the DevTools performance panel or a temporary FPS counter. The target is 60 fps (spec §6.9). Record the measured value and report it honestly if it is lower.
- [ ] **Step 4: Library audit.** `grep -rE "ExtrudeGeometry|ShapeGeometry|earcut|clipper|csg" src` returns nothing; `package.json` runtime deps = `three` only.
- [ ] **Step 5: Size.** `find src tests -name '*.ts' | xargs wc -l | tail -1` — report the total (target 5–10k).
- [ ] **Step 6:** Commit any fixes: `chore: verification fixes`. Report to the user what passed, what was measured, and anything that falls short.
